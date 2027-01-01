from decimal import Decimal
from uuid import uuid4

from backend.app.ai.local_parser import parse_local_message
from backend.app.ai.matching import match_product
from backend.app.ai.service import _build_validated_proposal


def _sample_catalog() -> list[dict]:
    return [
        {
            "id": uuid4(),
            "name": "Riz parfumé",
            "unit": "sac",
            "allow_decimal_quantity": False,
            "quantity": Decimal("15"),
            "purchase_price": 18000,
            "sale_price": 22000,
        },
        {
            "id": uuid4(),
            "name": "Huile végétale",
            "unit": "carton",
            "allow_decimal_quantity": False,
            "quantity": Decimal("8"),
            "purchase_price": 10000,
            "sale_price": 12000,
        },
        {
            "id": uuid4(),
            "name": "Huile de palme",
            "unit": "bidon",
            "allow_decimal_quantity": False,
            "quantity": Decimal("4"),
            "purchase_price": 9000,
            "sale_price": 11500,
        },
        {
            "id": uuid4(),
            "name": "Sucre en poudre",
            "unit": "kg",
            "allow_decimal_quantity": True,
            "quantity": Decimal("25.5"),
            "purchase_price": 650,
            "sale_price": 800,
        },
    ]


def test_fuzzy_matching_accent_insensitive_and_plural() -> None:
    catalog = _sample_catalog()
    result = match_product(catalog, product_name="sacs de riz parfume")
    assert result.status == "matched"
    assert result.product["name"] == "Riz parfumé"


def test_fuzzy_matching_returns_ambiguous_candidates() -> None:
    catalog = _sample_catalog()
    result = match_product(catalog, product_name="huile")
    assert result.status == "ambiguous"
    names = {c["name"] for c in result.candidates}
    assert names == {"Huile végétale", "Huile de palme"}


def test_fuzzy_matching_not_found() -> None:
    catalog = _sample_catalog()
    result = match_product(catalog, product_name="télévision samsung")
    assert result.status == "not_found"


def test_local_parser_multi_item_sale() -> None:
    parsed = parse_local_message("J'ai vendu 2 sacs de riz et 1 carton d'huile végétale")
    assert parsed is not None
    assert parsed["type"] == "sale"
    assert len(parsed["items"]) == 2
    assert parsed["items"][0]["quantity"] == Decimal("2")
    assert parsed["items"][1]["quantity"] == Decimal("1")


def test_local_parser_decimal_weight_sale() -> None:
    parsed = parse_local_message("J'ai vendu 1,5 kg de sucre à 800 francs")
    assert parsed is not None
    assert parsed["type"] == "sale"
    assert parsed["items"][0]["quantity"] == Decimal("1.5")
    assert parsed["items"][0]["unit_price"] == 800


def test_local_parser_stock_status_query() -> None:
    parsed = parse_local_message("Quel est l'état du stock ?")
    assert parsed == {"type": "query", "query_type": "stock_status", "period": "today"}


def test_proposal_flags_price_difference_and_insufficient_stock() -> None:
    catalog = _sample_catalog()
    proposal = _build_validated_proposal(
        {
            "type": "sale",
            "items": [{"product_name": "riz", "quantity": 20, "unit_price": 21000}],
        },
        catalog,
    )
    assert proposal.type == "sale"
    assert proposal.requires_confirmation is True
    assert proposal.items[0].catalog_unit_price == 22000
    assert proposal.items[0].mentioned_unit_price == 21000
    assert proposal.estimated_total == 20 * 22000
    assert any("Stock insuffisant" in w for w in proposal.warnings)
    assert any("différent du prix catalogue" in w for w in proposal.warnings)
    assert proposal.items[0].stock_warning is not None


def test_proposal_rejects_decimal_for_discrete_product() -> None:
    catalog = _sample_catalog()
    proposal = _build_validated_proposal(
        {
            "type": "sale",
            "items": [{"product_name": "riz parfumé", "quantity": 2.5}],
        },
        catalog,
    )
    assert any("entier" in w for w in proposal.warnings)
