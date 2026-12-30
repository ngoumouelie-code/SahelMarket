from datetime import datetime
from decimal import Decimal
from uuid import UUID

from pydantic import BaseModel, Field


class BusinessCreate(BaseModel):
    name: str = Field(min_length=1, max_length=160)


class BusinessOut(BaseModel):
    id: UUID
    name: str
    currency: str
    timezone: str


class ProductCreate(BaseModel):
    business_id: UUID
    name: str = Field(min_length=1, max_length=160)
    category: str | None = Field(default=None, max_length=120)
    unit: str = Field(default="unité", min_length=1, max_length=40)
    purchase_price: Decimal = Field(ge=0)
    sale_price: Decimal = Field(ge=0)
    quantity: Decimal = Field(default=Decimal("0"), ge=0)
    low_stock_threshold: Decimal = Field(default=Decimal("0"), ge=0)


class ProductUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=160)
    category: str | None = Field(default=None, max_length=120)
    unit: str | None = Field(default=None, min_length=1, max_length=40)
    purchase_price: Decimal | None = Field(default=None, ge=0)
    sale_price: Decimal | None = Field(default=None, ge=0)
    low_stock_threshold: Decimal | None = Field(default=None, ge=0)


class ProductOut(ProductCreate):
    id: UUID
    quantity: Decimal
    is_active: bool
    created_at: datetime


class StockEntryCreate(BaseModel):
    business_id: UUID
    product_id: UUID
    quantity: Decimal = Field(gt=0)
    unit_cost: Decimal | None = Field(default=None, ge=0)
    note: str | None = Field(default=None, max_length=500)


class SaleItemCreate(BaseModel):
    product_id: UUID
    quantity: Decimal = Field(gt=0)


class SaleCreate(BaseModel):
    business_id: UUID
    items: list[SaleItemCreate] = Field(min_length=1)
    sold_at: datetime | None = None


class ExpenseCreate(BaseModel):
    business_id: UUID
    category: str = Field(pattern="^(transport|rent|electricity|labor|other)$")
    amount: Decimal = Field(gt=0)
    description: str | None = Field(default=None, max_length=500)
    occurred_at: datetime | None = None

