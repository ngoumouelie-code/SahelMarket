"""Accent-insensitive normalization and fuzzy catalog matching."""

from dataclasses import dataclass
from difflib import SequenceMatcher
import re
import unicodedata
from typing import Any

from ..services.units import ALL_UNIT_ALIASES

_STOP_WORDS = {
    "de", "du", "des", "d", "le", "la", "les", "l", "un", "une",
    "mon", "ma", "mes", "ce", "cette", "ces", "au", "aux", "en", "a",
}


def fold_text(text: str) -> str:
    decomposed = unicodedata.normalize("NFKD", text.strip().casefold())
    ascii_like = "".join(ch for ch in decomposed if not unicodedata.combining(ch))
    ascii_like = ascii_like.replace("œ", "oe").replace("æ", "ae").replace("’", "'")
    ascii_like = re.sub(r"[^a-z0-9\s]", " ", ascii_like)
    return re.sub(r"\s+", " ", ascii_like).strip()


def _singularize_token(token: str) -> str:
    if len(token) > 3 and token.endswith("x") and token not in {"prix", "choix", "noix"}:
        return token[:-1]
    if len(token) > 3 and token.endswith("s"):
        return token[:-1]
    return token


def clean_product_phrase(raw_name: str) -> str:
    tokens = fold_text(raw_name).split()
    kept: list[str] = []
    for token in tokens:
        if token in _STOP_WORDS:
            continue
        if token in ALL_UNIT_ALIASES and len(tokens) > 1:
            continue
        kept.append(_singularize_token(token))
    if not kept:
        return fold_text(raw_name)
    return " ".join(kept)


def _score_product(query: str, product_name: str) -> float:
    q_fold = fold_text(query)
    p_fold = fold_text(product_name)
    if not q_fold or not p_fold:
        return 0.0
    if q_fold == p_fold:
        return 1.0

    q_clean = clean_product_phrase(query)
    p_clean = clean_product_phrase(product_name)
    if q_clean and p_clean and q_clean == p_clean:
        return 0.97

    q_tokens = set(q_clean.split())
    p_tokens = set(p_clean.split())
    if q_tokens and p_tokens:
        if q_tokens == p_tokens:
            return 0.96
        if q_tokens.issubset(p_tokens):
            coverage = len(q_tokens) / len(p_tokens)
            return 0.80 + 0.14 * coverage
        if p_tokens.issubset(q_tokens):
            coverage = len(p_tokens) / len(q_tokens)
            return 0.78 + 0.12 * coverage
        overlap = len(q_tokens & p_tokens) / len(q_tokens | p_tokens)
    else:
        overlap = 0.0

    if q_clean and p_clean and (q_clean in p_clean or p_clean in q_clean):
        return max(0.76, overlap)

    seq_full = SequenceMatcher(None, q_fold, p_fold).ratio()
    seq_clean = SequenceMatcher(None, q_clean, p_clean).ratio() if (q_clean and p_clean) else 0.0
    return max(seq_full, seq_clean, overlap)


@dataclass(frozen=True)
class MatchResult:
    status: str  # "matched" | "ambiguous" | "not_found"
    product: dict[str, Any] | None
    candidates: list[dict[str, Any]]
    score: float


def _candidate_dict(product: dict[str, Any], score: float) -> dict[str, Any]:
    return {
        "id": str(product["id"]),
        "name": product["name"],
        "unit": product["unit"],
        "sale_price": int(round(float(product["sale_price"]))) if product.get("sale_price") is not None else None,
        "available_stock": str(product["quantity"]) if product.get("quantity") is not None else None,
        "score": round(score, 3),
    }


def match_product(
    products: list[dict[str, Any]],
    *,
    product_id: str | None = None,
    product_name: str | None = None,
) -> MatchResult:
    if product_id:
        for product in products:
            if str(product["id"]) == str(product_id):
                return MatchResult(status="matched", product=product, candidates=[], score=1.0)
        return MatchResult(status="not_found", product=None, candidates=[], score=0.0)

    if not product_name or not product_name.strip():
        return MatchResult(status="not_found", product=None, candidates=[], score=0.0)

    scored = [(_score_product(product_name, p["name"]), p) for p in products]
    scored.sort(key=lambda pair: (-pair[0], pair[1]["name"].casefold()))

    if not scored or scored[0][0] < 0.55:
        return MatchResult(status="not_found", product=None, candidates=[], score=0.0)

    best_score, best_product = scored[0]
    if best_score >= 0.95:
        # Check if two distinct products share the exact same top score
        ties = [p for s, p in scored if s >= 0.95]
        if len(ties) == 1:
            return MatchResult(status="matched", product=best_product, candidates=[], score=best_score)
        return MatchResult(
            status="ambiguous",
            product=None,
            candidates=[_candidate_dict(p, s) for s, p in scored[:5] if s >= 0.70],
            score=best_score,
        )

    second_score = scored[1][0] if len(scored) > 1 else 0.0
    if best_score >= 0.75 and (best_score - second_score) >= 0.12:
        return MatchResult(status="matched", product=best_product, candidates=[], score=best_score)

    candidates = [_candidate_dict(p, s) for s, p in scored[:5] if s >= 0.55]
    return MatchResult(status="ambiguous", product=None, candidates=candidates, score=best_score)
