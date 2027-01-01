"""Annotated French evaluation dataset for the local deterministic AI parser.

Target from README.md: >= 90% accuracy on common test expressions.
"""

from decimal import Decimal

from backend.app.ai.local_parser import parse_local_message

DATASET: list[tuple[str, dict]] = [
    # Sales
    ("J'ai vendu 3 sacs de riz à 22 000 francs chacun.", {"type": "sale", "qty": Decimal("3"), "unit_price": 22000}),
    ("J'ai vendu 4 cartons d'huile à 12000 francs chacun.", {"type": "sale", "qty": Decimal("4"), "unit_price": 12000}),
    ("vendu 1,5 kg de sucre à 800 fcfa", {"type": "sale", "qty": Decimal("1.5"), "unit_price": 800}),
    ("vente de 2 bouteilles d'huile", {"type": "sale", "qty": Decimal("2"), "unit_price": None}),
    ("On a vendu 5 paquets de pâtes à 500", {"type": "sale", "qty": Decimal("5"), "unit_price": 500}),
    ("J'ai vendu 2 sacs de riz et 1 carton d'huile", {"type": "sale", "qty": Decimal("2"), "unit_price": None}),
    # Expenses
    ("J'ai dépensé 5 000 francs pour le transport.", {"type": "expense", "amount": 5000, "category": "transport"}),
    ("Payé 25000 pour le loyer de la boutique", {"type": "expense", "amount": 25000, "category": "rent"}),
    ("Dépense 8 500 XAF électricité eneo", {"type": "expense", "amount": 8500, "category": "electricity"}),
    ("J'ai payé 15 000 FCFA pour la main-d'œuvre", {"type": "expense", "amount": 15000, "category": "labor"}),
    ("Dépensé 2000 francs divers", {"type": "expense", "amount": 2000, "category": "other"}),
    # Stock entries
    ("J'ai reçu 10 cartons d'huile à 10 000.", {"type": "stock_entry", "qty": Decimal("10"), "unit_price": 10000}),
    ("Approvisionné 20 sacs de riz parfumé à 18500", {"type": "stock_entry", "qty": Decimal("20"), "unit_price": 18500}),
    ("Entrée de stock 15 bidons d'huile", {"type": "stock_entry", "qty": Decimal("15"), "unit_price": None}),
    # Stock adjustments
    ("J'ai perdu 2 sacs de riz", {"type": "stock_adjustment", "movement_type": "loss", "qty": Decimal("2")}),
    ("Cassé 3 bouteilles d'huile", {"type": "stock_adjustment", "movement_type": "loss", "qty": Decimal("3")}),
    ("Un client a retourné 1 carton d'huile", {"type": "stock_adjustment", "movement_type": "return", "qty": Decimal("1")}),
    # Queries
    ("Combien ai-je vendu aujourd'hui ?", {"type": "query", "query_type": "sales_summary", "period": "today"}),
    ("Quel est mon chiffre d'affaires de la semaine ?", {"type": "query", "query_type": "sales_summary", "period": "week"}),
    ("Combien ai-je dépensé cette semaine ?", {"type": "query", "query_type": "expenses_summary", "period": "week"}),
    ("Quel produit ai-je le plus vendu ?", {"type": "query", "query_type": "top_products", "period": "month"}),
    ("Quels produits sont presque épuisés ?", {"type": "query", "query_type": "low_stock", "period": "today"}),
    ("Comment a évolué le prix d'achat du riz ?", {"type": "query", "query_type": "price_history", "period": "month"}),
    ("Quels produits ont augmenté ce mois ?", {"type": "query", "query_type": "price_changes", "period": "month"}),
]


def test_local_parser_evaluation_accuracy() -> None:
    passed = 0
    failures: list[str] = []

    for message, expected in DATASET:
        actual = parse_local_message(message)
        if not actual or actual.get("type") != expected["type"]:
            failures.append(f"{message!r} -> type mismatch: {actual}")
            continue
        ok = True
        for key, exp_val in expected.items():
            if key == "qty":
                if actual.get("quantity") != exp_val:
                    ok = False
            elif actual.get(key) != exp_val:
                ok = False
        if ok:
            passed += 1
        else:
            failures.append(f"{message!r} -> expected {expected}, got {actual}")

    accuracy = passed / len(DATASET)
    assert accuracy >= 0.90, f"Précision insuffisante ({accuracy:.1%}). Échecs : {failures}"
