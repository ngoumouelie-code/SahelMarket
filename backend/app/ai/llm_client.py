"""OpenAI-compatible free-tier LLM client (Gemini Flash, Groq, OpenRouter, Ollama).

Sends only minimal anonymized catalog fields (no email, phone, or financial history).
Supports an optional fallback provider when the primary hits rate limits or fails.
"""

from dataclasses import dataclass
import json
import time
from typing import Any

try:
    import httpx2 as httpx
except ImportError:  # pragma: no cover - classic httpx fallback
    import httpx  # type: ignore[no-redef]

from ..config import Settings

_SYSTEM_PROMPT = """Tu es un assistant de gestion commerciale pour petits commerçants au Cameroun (devise : XAF/FCFA).
Retourne UNIQUEMENT un objet JSON valide, sans texte autour.
Les prix/montants sont des nombres entiers XAF sans virgule.
Les quantités sont entières sauf pour les produits avec allow_decimal_quantity=true.
N'invente JAMAIS un chiffre financier ni un produit absent du catalogue.

Types possibles :
1) "sale" (vente simple ou multi-produits)
2) "expense" (dépense opérationnelle : transport, rent, electricity, labor, other)
3) "stock_entry" (réapprovisionnement / entrée de stock)
4) "stock_adjustment" (loss = perte, return = retour client, adjustment = correction)
5) "query" (question sur l'activité : sales_summary, expenses_summary, top_products, stock_status, low_stock, price_history, price_changes)

Format JSON strict :
{
  "type": "sale|expense|stock_entry|stock_adjustment|query|unknown",
  "items": [{"product_id": "uuid ou null", "product_name": "string", "quantity": number, "unit_price": int ou null}],
  "amount": int ou null,
  "category": "transport|rent|electricity|labor|other ou null",
  "movement_type": "loss|return|adjustment ou null",
  "direction": "increase|decrease ou null",
  "query_type": "sales_summary|expenses_summary|top_products|stock_status|low_stock|price_history|price_changes ou null",
  "product_name": "string ou null",
  "period": "today|week|month ou null",
  "currency": "XAF",
  "requires_confirmation": true
}
Pour "query" ou "unknown", mets "requires_confirmation": false."""


@dataclass(frozen=True)
class LLMCallResult:
    payload: dict[str, Any]
    provider: str
    model: str
    latency_ms: int


def _extract_json(raw_content: str) -> dict[str, Any]:
    cleaned = raw_content.strip()
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`").strip()
        if cleaned.lower().startswith("json"):
            cleaned = cleaned[4:].strip()
    return json.loads(cleaned)


def _call_single_provider(
    *,
    api_url: str,
    api_key: str,
    model: str,
    provider_label: str,
    message: str,
    minimal_catalog: list[dict[str, Any]],
    timeout_seconds: float,
) -> LLMCallResult:
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    body: dict[str, Any] = {
        "model": model,
        "temperature": 0,
        "response_format": {"type": "json_object"},
        "messages": [
            {"role": "system", "content": _SYSTEM_PROMPT},
            {
                "role": "user",
                "content": f"Catalogue: {json.dumps(minimal_catalog, ensure_ascii=False)}\nMessage: {message}",
            },
        ],
    }

    started = time.perf_counter()
    with httpx.Client(timeout=timeout_seconds) as client:
        response = client.post(api_url, headers=headers, json=body)
        # Some free OpenAI-compatible models reject response_format; retry once without it
        if response.status_code == 400 and "response_format" in response.text.lower():
            body.pop("response_format", None)
            response = client.post(api_url, headers=headers, json=body)
        response.raise_for_status()
        data = response.json()

    latency_ms = int((time.perf_counter() - started) * 1000)
    content = data["choices"][0]["message"]["content"]
    parsed = _extract_json(content)
    if not isinstance(parsed, dict):
        raise ValueError("Réponse JSON IA invalide (objet attendu).")
    return LLMCallResult(payload=parsed, provider=provider_label, model=model, latency_ms=latency_ms)


def call_configured_llm(settings: Settings, message: str, products: list[dict[str, Any]]) -> LLMCallResult:
    # Strict privacy minimization: never send owner info, emails, phones, or sales history
    minimal_catalog = [
        {
            "id": str(p["id"]),
            "name": p["name"],
            "unit": p["unit"],
            "allow_decimal_quantity": bool(p.get("allow_decimal_quantity", False)),
        }
        for p in products
    ]

    providers: list[tuple[str, str, str, str]] = []
    if settings.ai_api_key.strip() or "localhost" in settings.ai_api_url:
        providers.append(("primary_llm", settings.ai_api_url, settings.ai_api_key.strip(), settings.ai_model))
    if settings.ai_fallback_api_key.strip() or "localhost" in settings.ai_fallback_api_url:
        providers.append(
            ("fallback_llm", settings.ai_fallback_api_url, settings.ai_fallback_api_key.strip(), settings.ai_fallback_model)
        )

    if not providers:
        raise RuntimeError("Aucun fournisseur IA configuré (AI_API_KEY / AI_FALLBACK_API_KEY).")

    last_error: Exception | None = None
    for label, url, key, model in providers:
        try:
            return _call_single_provider(
                api_url=url,
                api_key=key,
                model=model,
                provider_label=label,
                message=message,
                minimal_catalog=minimal_catalog,
                timeout_seconds=settings.ai_timeout_seconds,
            )
        except Exception as exc:  # noqa: BLE001 - fall back to secondary provider
            last_error = exc
            continue

    raise RuntimeError(f"Service IA temporairement indisponible : {last_error}") from last_error
