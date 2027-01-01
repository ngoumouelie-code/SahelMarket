from decimal import Decimal
from uuid import uuid4

import pytest
from pydantic import ValidationError

from backend.app.schemas import ExpenseCreate, ProductCreate, ProductUpdate, SaleCreate, SaleItemCreate
from backend.app.services.units import (
    is_decimal_unit,
    normalize_unit,
    resolve_unit_and_precision,
    validate_quantity_for_unit,
)


def test_unit_normalization_and_decimal_detection() -> None:
    assert normalize_unit("sacs") == "sac"
    assert normalize_unit("Cartons") == "carton"
    assert normalize_unit("kilos") == "kg"
    assert normalize_unit("Litres") == "litre"

    assert is_decimal_unit("sac") is False
    assert is_decimal_unit("carton") is False
    assert is_decimal_unit("pièce") is False
    assert is_decimal_unit("kg") is True
    assert is_decimal_unit("litre") is True
    assert is_decimal_unit("ml") is True


def test_resolve_unit_allows_explicit_override() -> None:
    assert resolve_unit_and_precision("sac") == ("sac", False)
    assert resolve_unit_and_precision("kg") == ("kg", True)
    assert resolve_unit_and_precision("bol", True) == ("bol", True)
    assert resolve_unit_and_precision("kg", False) == ("kg", False)


def test_discrete_quantity_rejects_decimals() -> None:
    assert validate_quantity_for_unit(Decimal("3"), "sac", False) == Decimal("3")
    assert validate_quantity_for_unit(Decimal("3.0"), "sac", False) == Decimal("3")
    with pytest.raises(ValueError, match="entier"):
        validate_quantity_for_unit(Decimal("2.5"), "sac", False)


def test_weight_volume_quantity_allows_up_to_three_decimals() -> None:
    assert validate_quantity_for_unit(Decimal("1.5"), "kg", True) == Decimal("1.5")
    assert validate_quantity_for_unit(Decimal("0.25"), "litre", True) == Decimal("0.25")
    with pytest.raises(ValueError, match="3 décimales"):
        validate_quantity_for_unit(Decimal("1.2345"), "kg", True)


def test_xaf_prices_must_be_integers() -> None:
    biz = uuid4()
    product = ProductCreate(
        business_id=biz,
        name="Riz parfumé",
        unit="sac",
        purchase_price=18000,
        sale_price=22000,
        quantity=Decimal("10"),
        low_stock_threshold=Decimal("3"),
    )
    assert product.purchase_price == 18000
    assert product.sale_price == 22000

    with pytest.raises(ValidationError):
        ProductCreate(
            business_id=biz,
            name="Riz parfumé",
            unit="sac",
            purchase_price=18000.5,  # type: ignore[arg-type]
            sale_price=22000,
        )

    with pytest.raises(ValidationError):
        ExpenseCreate(business_id=biz, category="transport", amount=5000.25)  # type: ignore[arg-type]


def test_product_update_rejects_whitespace_only_name() -> None:
    with pytest.raises(ValidationError):
        ProductUpdate(name="   ")


def test_sale_item_accepts_optional_integer_price() -> None:
    item = SaleItemCreate(product_id=uuid4(), quantity=Decimal("2"), unit_sale_price=21500)
    sale = SaleCreate(business_id=uuid4(), items=[item])
    assert sale.items[0].unit_sale_price == 21500
