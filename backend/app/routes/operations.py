from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Header

from ..auth import CurrentUser, get_current_user
from ..db import get_connection
from ..schemas import (
    ExpenseCreate,
    SaleCancelRequest,
    SaleCreate,
    StockAdjustmentCreate,
    StockEntryCreate,
)
from ..services import operations as op_service

router = APIRouter(prefix="/operations", tags=["operations"])


@router.post("/stock", status_code=201)
def add_stock(
    payload: StockEntryCreate,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    if idempotency_key and not payload.client_request_id:
        payload = payload.model_copy(update={"client_request_id": idempotency_key.strip()})
    with get_connection() as connection:
        return op_service.add_stock(connection, user.id, payload)


@router.post("/stock/adjust", status_code=201)
def adjust_stock(
    payload: StockAdjustmentCreate,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    if idempotency_key and not payload.client_request_id:
        payload = payload.model_copy(update={"client_request_id": idempotency_key.strip()})
    with get_connection() as connection:
        return op_service.adjust_stock(connection, user.id, payload)


@router.post("/sales", status_code=201)
def record_sale(
    payload: SaleCreate,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    if idempotency_key and not payload.client_request_id:
        payload = payload.model_copy(update={"client_request_id": idempotency_key.strip()})
    with get_connection() as connection:
        return op_service.record_sale(connection, user.id, payload)


@router.post("/sales/{sale_id}/cancel")
def cancel_sale(
    sale_id: UUID,
    payload: SaleCancelRequest,
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as connection:
        return op_service.cancel_sale(connection, sale_id, user.id, payload)


@router.post("/expenses", status_code=201)
def create_expense(
    payload: ExpenseCreate,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    if idempotency_key and not payload.client_request_id:
        payload = payload.model_copy(update={"client_request_id": idempotency_key.strip()})
    with get_connection() as connection:
        return op_service.create_expense(connection, user.id, payload)
