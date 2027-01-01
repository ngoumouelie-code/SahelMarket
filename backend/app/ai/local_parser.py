"""Deterministic French local parser (0 XAF cost, offline-safe).

Handles common commercial sentences and analytical queries without calling any external LLM.
Returns None when the message is ambiguous or outside simple deterministic patterns so the
configured free LLM can take over.
"""

from decimal import Decimal
import re
import unicodedata
from typing import Any


def _fold_preserving_decimals(text: str) -> str:
    """Fold accents/punctuation like fold_text, but preserve decimal separators inside numbers."""
    decomposed = unicodedata.normalize("NFKD", text.strip().casefold())
    ascii_like = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    ascii_like = ascii_like.replace("œ", "oe").replace("æ", "ae").replace("’", "'")
    # Convert decimal comma between digits to a dot before removing punctuation
    ascii_like = re.sub(r"(?<=\d),(?=\d)", ".", ascii_like)
    # Keep dots only when strictly between digits
    ascii_like = re.sub(r"(?<!\d)\.|\.(?!\d)", " ", ascii_like)
    ascii_like = re.sub(r"[^a-z0-9.\s]", " ", ascii_like)
    return re.sub(r"\s+", " ", ascii_like).strip()

_UNIT_WORDS = (
    r"sacs?|cartons?|pieces?|unites?|bouteilles?|bidons?|casiers?|paquets?|"
    r"boites?|sachets?|lots?|tas|bols?|seaux?|pots?|paires?|rouleaux?|tetes?|"
    r"kg|kilos?|kilogrammes?|gr?|grammes?|tonnes?|t|litres?|l|cl|ml"
)

_AMOUNT_PATTERN = r"(\d+(?:[\s\u00a0]\d{3})*(?:[.,]\d+)?)\s*(?:fcfa|xaf|francs?|f\s*cfa|f)?\b"


def _parse_decimal(raw: str) -> Decimal:
    cleaned = raw.replace("\u00a0", "").replace(" ", "").replace(",", ".")
    return Decimal(cleaned)


def _parse_int_amount(raw: str) -> int | None:
    dec = _parse_decimal(raw)
    if dec <= 0:
        return None
    if dec != dec.to_integral_value():
        return None
    return int(dec)


def _extract_period(folded: str) -> str:
    if any(k in folded for k in ("aujourd", "ce jour", "du jour", "journee")):
        return "today"
    if any(k in folded for k in ("semaine", "7 derniers jours", "7 jours")):
        return "week"
    if any(k in folded for k in ("mois", "30 derniers jours", "30 jours")):
        return "month"
    return "today"


def _detect_expense_category(folded: str) -> str:
    if any(k in folded for k in ("transport", "taxi", "moto", "carburant", "essence", "livraison", "voyage", "billet")):
        return "transport"
    if any(k in folded for k in ("loyer", "location", "boutique", "magasin", "bail")):
        return "rent"
    if any(k in folded for k in ("electricite", "eneo", "courant", "facture elec", "lumiere", "energie")):
        return "electricity"
    if any(k in folded for k in ("main d oeuvre", "salaire", "ouvrier", "employe", "manoeuvre", "aide", "journali")):
        return "labor"
    return "other"


def _parse_query(folded: str) -> dict[str, Any] | None:
    # Price evolution / history queries
    if (
        any(k in folded for k in ("evolution", "evolue", "historique", "augmente", "baisse", "variation", "plus cher", "moins cher", "hausse"))
        and ("prix" in folded or any(k in folded for k in ("augmente", "baisse", "hausse", "plus cher", "moins cher")))
    ):
        period = _extract_period(folded) if any(k in folded for k in ("aujourd", "semaine", "mois")) else "month"
        m = re.search(
            r"prix(?:\s+d\s*achat|\s+de\s+vente)?\s+(?:de\s+la|de\s+l|du|des|de|d)\s+([a-z0-9\s']+?)(?:\s+(?:ce|cette|aujourd|du|des|sur|depuis).*)?$",
            folded,
        )
        if m:
            candidate = m.group(1).strip(" ?.!")
            if candidate and candidate not in {"produits", "produit", "articles", "article"}:
                return {
                    "type": "query",
                    "query_type": "price_history",
                    "product_name": candidate,
                    "period": period,
                }
        return {"type": "query", "query_type": "price_changes", "period": period}

    # Stock status / low stock queries
    if any(k in folded for k in ("etat du stock", "situation du stock", "stock actuel", "niveau du stock", "ou en est le stock")):
        return {"type": "query", "query_type": "stock_status", "period": "today"}

    if any(k in folded for k in ("presque epuise", "rupture", "stock faible", "stocks faibles", "manque", "reapprovisionner", "bientot fini")):
        return {"type": "query", "query_type": "low_stock", "period": "today"}

    # Top products queries
    if any(k in folded for k in ("plus vendu", "meilleur produit", "meilleures ventes", "top produit", "se vend le plus")):
        return {"type": "query", "query_type": "top_products", "period": _extract_period(folded) if any(k in folded for k in ("aujourd", "semaine", "mois")) else "month"}

    # Expenses summary
    if any(k in folded for k in ("combien", "total", "quel montant")) and any(k in folded for k in ("depense", "depenses", "depensee", "depensees")):
        return {"type": "query", "query_type": "expenses_summary", "period": _extract_period(folded)}

    # Sales summary
    if any(k in folded for k in ("combien", "total", "chiffre d affaire", "recette", "marge")) and any(k in folded for k in ("vendu", "vente", "ventes", "chiffre d affaire", "recette", "marge")):
        return {"type": "query", "query_type": "sales_summary", "period": _extract_period(folded)}

    return None


_ITEM_SEGMENT_RE = re.compile(
    rf"^\s*(?:j\s*ai\s+|on\s+a\s+|nous\s+avons\s+)?(?:vendu|recu|achete|entree?|ajoute|perdu|casse|abime|jeter|jete|retourne|rendu)?\s*"
    rf"(?P<qty>\d+(?:[.,]\d+)?)\s+"
    rf"(?:(?P<unit>{_UNIT_WORDS})\s+(?:de\s+|d\s+)?)?"
    rf"(?P<name>[a-z0-9][a-z0-9\s\-']*?)"
    rf"(?:\s+(?:a|au\s+prix\s+de|pour)\s+(?P<price>\d+(?:[\s\u00a0]\d{{3}})*)\s*(?:fcfa|xaf|francs?|f\s*cfa|f)?(?:\s+(?:chacun|l\s*unite|piece|chaque|le\s+sac|le\s+carton|le\s+kg|le\s+litre))?)?"
    rf"\s*$",
    re.IGNORECASE,
)


def _parse_items_list(body: str) -> list[dict[str, Any]] | None:
    # Split on " et " or "," when not between thousands digits
    raw_segments = re.split(r"\s+\bet\b\s+|(?<!\d)\s*,\s*(?!\d)", body.strip(" .!?"))
    items: list[dict[str, Any]] = []
    for segment in raw_segments:
        seg = segment.strip()
        if not seg:
            continue
        match = _ITEM_SEGMENT_RE.match(seg)
        if not match:
            return None
        qty = _parse_decimal(match.group("qty"))
        if qty <= 0:
            return None
        raw_name = match.group("name").strip()
        # Drop trailing connectors like "le client", "aujourd'hui"
        raw_name = re.sub(r"\s+(?:aujourd\s*hui|hier|ce\s+matin|ce\s+soir|au\s+client|un\s+client)$", "", raw_name).strip()
        if not raw_name or raw_name in {"franc", "francs", "fcfa", "xaf"}:
            return None
        price_raw = match.group("price")
        unit_price = _parse_int_amount(price_raw) if price_raw else None
        items.append(
            {
                "product_name": raw_name,
                "unit": match.group("unit"),
                "quantity": qty,
                "unit_price": unit_price,
            }
        )
    return items or None


def parse_local_message(message: str) -> dict[str, Any] | None:
    """Try to parse a French commercial message deterministically."""
    if not message or not message.strip():
        return None
    folded = _fold_preserving_decimals(message)

    # 1. Analytical questions first (never trigger writes)
    if "?" in message or re.search(r"^(combien|quel|quels|quelle|quelles|comment|montre|affiche|donne)\b", folded):
        query_result = _parse_query(folded)
        if query_result:
            return query_result
        return None

    # 2. Expenses ("j'ai dépensé 5 000 francs pour le transport")
    if re.search(r"\b(depense|depenses|paye|payer|regle)\b", folded):
        amt_match = re.search(_AMOUNT_PATTERN, folded)
        if amt_match:
            amount = _parse_int_amount(amt_match.group(1))
            if amount is not None:
                category = _detect_expense_category(folded)
                return {
                    "type": "expense",
                    "amount": amount,
                    "category": category,
                    "note": message.strip()[:300],
                    "currency": "XAF",
                    "requires_confirmation": True,
                }
        return None

    # 3. Stock entry / purchase ("j'ai reçu 10 cartons d'huile à 12 000")
    entry_match = re.search(r"\b(recu|reapprovisionne|approvisionne|entree? de stock|ajoute au stock|achete)\b(.*)$", folded)
    if entry_match:
        items = _parse_items_list(entry_match.group(2))
        if items:
            first = items[0]
            return {
                "type": "stock_entry",
                "product_name": first["product_name"],
                "quantity": first["quantity"],
                "unit_price": first["unit_price"],
                "items": items,
                "note": message.strip()[:300],
                "currency": "XAF",
                "requires_confirmation": True,
            }
        return None

    # 4. Stock loss / return ("j'ai perdu 2 sacs de riz", "retourné 1 carton d'huile")
    loss_match = re.search(r"\b(perdu|perte|casse|abime|gate|avarie|vole|jete)\b(.*)$", folded)
    if loss_match:
        items = _parse_items_list(loss_match.group(2))
        if items:
            first = items[0]
            return {
                "type": "stock_adjustment",
                "movement_type": "loss",
                "direction": "decrease",
                "product_name": first["product_name"],
                "quantity": first["quantity"],
                "items": items,
                "note": message.strip()[:300],
                "currency": "XAF",
                "requires_confirmation": True,
            }
        return None

    return_match = re.search(r"\b(retourne|retour|rendu)\b(.*)$", folded)
    if return_match:
        items = _parse_items_list(return_match.group(2))
        if items:
            first = items[0]
            return {
                "type": "stock_adjustment",
                "movement_type": "return",
                "direction": "increase",
                "product_name": first["product_name"],
                "quantity": first["quantity"],
                "items": items,
                "note": message.strip()[:300],
                "currency": "XAF",
                "requires_confirmation": True,
            }
        return None

    # 5. Sales ("j'ai vendu 3 sacs de riz à 22 000 francs chacun", multi-item supported)
    sale_match = re.search(r"\b(vendu|vente de|vente)\b(.*)$", folded)
    if sale_match:
        items = _parse_items_list(sale_match.group(2))
        if items:
            first = items[0]
            return {
                "type": "sale",
                "product_name": first["product_name"],
                "quantity": first["quantity"],
                "unit_price": first["unit_price"],
                "items": items,
                "note": message.strip()[:300],
                "currency": "XAF",
                "requires_confirmation": True,
            }
        return None

    # Implicit shorthand: "3 sacs de riz" -> let LLM disambiguate or skip
    return None
