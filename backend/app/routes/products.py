from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from ..auth import CurrentUser, get_current_user
from ..db import get_connection
from ..schemas import ProductBulkCreate, ProductCreate, ProductOut, ProductUpdate
from ..services import products as prod_service

router = APIRouter(prefix="/products", tags=["products"])


@router.get("", response_model=list[ProductOut])
def list_products(
    business_id: UUID,
    q: str | None = Query(default=None, max_length=120),
    category: str | None = Query(default=None, max_length=120),
    low_stock: bool = Query(default=False),
    include_inactive: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
) -> list[ProductOut]:
    with get_connection() as connection:
        return prod_service.list_products(
            connection,
            business_id,
            user.id,
            search=q,
            category=category,
            low_stock_only=low_stock,
            include_inactive=include_inactive,
        )


@router.get("/meta")
def product_meta(
    business_id: UUID,
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as connection:
        return prod_service.get_product_meta(connection, business_id, user.id)


@router.post("", response_model=ProductOut, status_code=201)
def create_product(payload: ProductCreate, user: CurrentUser = Depends(get_current_user)) -> ProductOut:
    with get_connection() as connection:
        return prod_service.create_product(connection, user.id, payload)


@router.post("/bulk", status_code=201)
def bulk_create_products(
    payload: ProductBulkCreate,
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as connection:
        return prod_service.bulk_create_products(connection, user.id, payload)


@router.patch("/{product_id}", response_model=ProductOut)
def update_product(
    product_id: UUID,
    payload: ProductUpdate,
    user: CurrentUser = Depends(get_current_user),
) -> ProductOut:
    with get_connection() as connection:
        return prod_service.update_product(connection, product_id, user.id, payload)


@router.post("/{product_id}/deactivate", status_code=204)
def deactivate_product(product_id: UUID, user: CurrentUser = Depends(get_current_user)) -> None:
    with get_connection() as connection:
        prod_service.set_product_active_state(connection, product_id, user.id, active=False)


@router.post("/{product_id}/activate", status_code=204)
def activate_product(product_id: UUID, user: CurrentUser = Depends(get_current_user)) -> None:
    with get_connection() as connection:
        prod_service.set_product_active_state(connection, product_id, user.id, active=True)


@router.get("/{product_id}/price-history")
def product_price_history(
    product_id: UUID,
    price_type: Literal["purchase", "sale"] = Query(default="purchase"),
    start: datetime | None = Query(default=None),
    end: datetime | None = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as connection:
        return prod_service.get_product_price_history(
            connection,
            product_id,
            user.id,
            price_type=price_type,
            start=start,
            end=end,
        )
