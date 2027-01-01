from datetime import datetime
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def _strip_non_empty(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    if not cleaned:
        raise ValueError("Ce champ ne peut pas être vide.")
    return cleaned


def _strip_optional(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned or None


def _validate_xaf_int(value: Any, *, allow_zero: bool = True) -> int | None:
    if value is None:
        return None
    if isinstance(value, bool):
        raise ValueError("Le montant doit être un entier en FCFA (XAF).")
    try:
        dec = Decimal(str(value))
    except Exception as exc:
        raise ValueError("Le montant doit être un entier en FCFA (XAF).") from exc
    if not dec.is_finite() or dec != dec.to_integral_value():
        raise ValueError("Les prix et montants en FCFA (XAF) doivent être des nombres entiers sans virgule.")
    integer = int(dec)
    if allow_zero and integer < 0:
        raise ValueError("Le montant ne peut pas être négatif.")
    if not allow_zero and integer <= 0:
        raise ValueError("Le montant doit être supérieur à zéro.")
    return integer


# --- Profile & Businesses ---

class ProfileUpdate(BaseModel):
    full_name: str | None = Field(default=None, max_length=160)
    phone: str | None = Field(default=None, max_length=40)

    _clean_full_name = field_validator("full_name", mode="before")(_strip_optional)
    _clean_phone = field_validator("phone", mode="before")(_strip_optional)


class ProfileOut(BaseModel):
    id: UUID
    full_name: str | None = None
    phone: str | None = None
    email: str | None = None


class BusinessCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    timezone: str = Field(default="Africa/Douala", min_length=1, max_length=64)

    _clean_name = field_validator("name", mode="before")(_strip_non_empty)


class BusinessUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    timezone: str | None = Field(default=None, min_length=1, max_length=64)

    _clean_name = field_validator("name", mode="before")(_strip_non_empty)
    _clean_tz = field_validator("timezone", mode="before")(_strip_non_empty)


class BusinessOut(BaseModel):
    id: UUID
    name: str
    currency: str
    timezone: str


# --- Products & Price History ---

class ProductBaseInput(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    category: str | None = Field(default=None, max_length=120)
    unit: str = Field(default="unité", min_length=1, max_length=40)
    allow_decimal_quantity: bool | None = None
    purchase_price: int = Field(ge=0)
    sale_price: int = Field(ge=0)
    quantity: Decimal = Field(default=Decimal("0"), ge=0)
    low_stock_threshold: Decimal = Field(default=Decimal("0"), ge=0)

    _clean_name = field_validator("name", mode="before")(_strip_non_empty)
    _clean_category = field_validator("category", mode="before")(_strip_optional)
    _clean_unit = field_validator("unit", mode="before")(_strip_non_empty)
    _clean_purchase = field_validator("purchase_price", mode="before")(lambda v: _validate_xaf_int(v, allow_zero=True))
    _clean_sale = field_validator("sale_price", mode="before")(lambda v: _validate_xaf_int(v, allow_zero=True))


class ProductCreate(ProductBaseInput):
    business_id: UUID


class ProductBulkItem(ProductBaseInput):
    pass


class ProductBulkCreate(BaseModel):
    business_id: UUID
    items: list[ProductBulkItem] = Field(min_length=1, max_length=200)
    skip_duplicates: bool = True


class ProductUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    category: str | None = Field(default=None, max_length=120)
    unit: str | None = Field(default=None, min_length=1, max_length=40)
    allow_decimal_quantity: bool | None = None
    purchase_price: int | None = Field(default=None, ge=0)
    sale_price: int | None = Field(default=None, ge=0)
    low_stock_threshold: Decimal | None = Field(default=None, ge=0)
    price_change_note: str | None = Field(default=None, max_length=300)

    _clean_name = field_validator("name", mode="before")(_strip_non_empty)
    _clean_category = field_validator("category", mode="before")(_strip_optional)
    _clean_unit = field_validator("unit", mode="before")(_strip_non_empty)
    _clean_purchase = field_validator("purchase_price", mode="before")(lambda v: _validate_xaf_int(v, allow_zero=True))
    _clean_sale = field_validator("sale_price", mode="before")(lambda v: _validate_xaf_int(v, allow_zero=True))
    _clean_note = field_validator("price_change_note", mode="before")(_strip_optional)


class ProductOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    business_id: UUID
    name: str
    category: str | None = None
    unit: str
    allow_decimal_quantity: bool = False
    purchase_price: int
    sale_price: int
    quantity: Decimal
    low_stock_threshold: Decimal
    is_low_stock: bool = False
    unit_margin: int = 0
    margin_warning: str | None = None
    is_active: bool
    created_at: datetime


class PriceHistoryEntry(BaseModel):
    id: UUID
    product_id: UUID
    price_type: Literal["purchase", "sale"]
    old_price: int | None = None
    new_price: int
    effective_unit_cost: int | None = None
    delta: int | None = None
    delta_percent: float | None = None
    reason: str
    stock_movement_id: UUID | None = None
    note: str | None = None
    created_at: datetime


# --- Operations ---

class StockEntryCreate(BaseModel):
    business_id: UUID
    product_id: UUID
    quantity: Decimal = Field(gt=0)
    unit_cost: int | None = Field(default=None, ge=0)
    note: str | None = Field(default=None, max_length=500)
    client_request_id: str | None = Field(default=None, max_length=120)

    _clean_cost = field_validator("unit_cost", mode="before")(lambda v: _validate_xaf_int(v, allow_zero=True))
    _clean_note = field_validator("note", mode="before")(_strip_optional)
    _clean_req_id = field_validator("client_request_id", mode="before")(_strip_optional)


class StockAdjustmentCreate(BaseModel):
    business_id: UUID
    product_id: UUID
    movement_type: Literal["loss", "return", "adjustment"]
    quantity: Decimal = Field(gt=0)
    direction: Literal["increase", "decrease"] | None = None
    note: str | None = Field(default=None, max_length=500)
    client_request_id: str | None = Field(default=None, max_length=120)

    _clean_note = field_validator("note", mode="before")(_strip_optional)
    _clean_req_id = field_validator("client_request_id", mode="before")(_strip_optional)


class SaleItemCreate(BaseModel):
    product_id: UUID
    quantity: Decimal = Field(gt=0)
    unit_sale_price: int | None = Field(default=None, ge=0)

    _clean_price = field_validator("unit_sale_price", mode="before")(lambda v: _validate_xaf_int(v, allow_zero=True))


class SaleCreate(BaseModel):
    business_id: UUID
    items: list[SaleItemCreate] = Field(min_length=1, max_length=100)
    sold_at: datetime | None = None
    client_request_id: str | None = Field(default=None, max_length=120)

    _clean_req_id = field_validator("client_request_id", mode="before")(_strip_optional)


class SaleCancelRequest(BaseModel):
    business_id: UUID
    reason: str | None = Field(default=None, max_length=300)

    _clean_reason = field_validator("reason", mode="before")(_strip_optional)


class ExpenseCreate(BaseModel):
    business_id: UUID
    category: Literal["transport", "rent", "electricity", "labor", "other"]
    amount: int = Field(gt=0)
    description: str | None = Field(default=None, max_length=500)
    occurred_at: datetime | None = None
    client_request_id: str | None = Field(default=None, max_length=120)

    _clean_amount = field_validator("amount", mode="before")(lambda v: _validate_xaf_int(v, allow_zero=False))
    _clean_desc = field_validator("description", mode="before")(_strip_optional)
    _clean_req_id = field_validator("client_request_id", mode="before")(_strip_optional)


# --- AI Assistant ---

AIIntentType = Literal["sale", "expense", "stock_entry", "stock_adjustment", "query", "unknown"]
AIQueryType = Literal[
    "sales_summary",
    "expenses_summary",
    "top_products",
    "stock_status",
    "low_stock",
    "price_history",
    "price_changes",
]


class AIInterpretRequest(BaseModel):
    business_id: UUID
    message: str = Field(min_length=2, max_length=1000)

    _clean_message = field_validator("message", mode="before")(_strip_non_empty)


class AIProposalItem(BaseModel):
    product_id: UUID | None = None
    product_name: str | None = None
    unit: str | None = None
    allow_decimal_quantity: bool | None = None
    quantity: Decimal | None = Field(default=None, gt=0)
    mentioned_unit_price: int | None = Field(default=None, ge=0)
    catalog_unit_price: int | None = Field(default=None, ge=0)
    unit_cost: int | None = Field(default=None, ge=0)
    available_stock: Decimal | None = None
    estimated_total: int | None = None
    stock_warning: str | None = None
    match_status: Literal["matched", "ambiguous", "not_found"] = "matched"
    candidates: list[dict[str, Any]] = Field(default_factory=list)


class AIProposal(BaseModel):
    type: AIIntentType
    # Single-item convenience fields kept for backward compatibility
    product_id: UUID | None = None
    product_name: str | None = None
    quantity: Decimal | None = Field(default=None, gt=0)
    unit_price: int | None = Field(default=None, ge=0)
    amount: int | None = Field(default=None, ge=0)
    category: Literal["transport", "rent", "electricity", "labor", "other"] | None = None
    movement_type: Literal["loss", "return", "adjustment"] | None = None
    direction: Literal["increase", "decrease"] | None = None
    note: str | None = None
    items: list[AIProposalItem] = Field(default_factory=list)
    estimated_total: int | None = None
    warnings: list[str] = Field(default_factory=list)
    # Query metadata (when type == 'query')
    query_type: AIQueryType | None = None
    period: Literal["today", "week", "month"] | None = None
    currency: Literal["XAF"] = "XAF"
    requires_confirmation: bool = True

    @model_validator(mode="after")
    def ensure_confirmation_for_writes(self) -> "AIProposal":
        if self.type in ("sale", "expense", "stock_entry", "stock_adjustment"):
            self.requires_confirmation = True
        else:
            self.requires_confirmation = False
        return self


class AIConfirmItemOverride(BaseModel):
    product_id: UUID
    quantity: Decimal = Field(gt=0)
    unit_sale_price: int | None = Field(default=None, ge=0)
    unit_cost: int | None = Field(default=None, ge=0)

    _clean_sale_price = field_validator("unit_sale_price", mode="before")(lambda v: _validate_xaf_int(v, allow_zero=True))
    _clean_cost = field_validator("unit_cost", mode="before")(lambda v: _validate_xaf_int(v, allow_zero=True))


class AIConfirmRequest(BaseModel):
    interaction_id: UUID
    use_mentioned_price: bool = False
    note: str | None = Field(default=None, max_length=300)
    category_override: Literal["transport", "rent", "electricity", "labor", "other"] | None = None
    amount_override: int | None = Field(default=None, gt=0)
    items_override: list[AIConfirmItemOverride] | None = None

    _clean_amount = field_validator("amount_override", mode="before")(lambda v: _validate_xaf_int(v, allow_zero=False))
    _clean_note = field_validator("note", mode="before")(_strip_optional)
