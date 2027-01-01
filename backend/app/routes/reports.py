from datetime import datetime
from typing import Any, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from ..auth import CurrentUser, get_current_user
from ..db import get_connection
from ..services import reports as report_service
from ..services.common import PeriodPreset

router = APIRouter(prefix="/reports", tags=["reports"])


@router.get("/dashboard")
def dashboard(
    business_id: UUID,
    period: PeriodPreset | None = Query(default=None),
    start: datetime | None = Query(default=None),
    end: datetime | None = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as connection:
        return report_service.get_dashboard(connection, business_id, user.id, period=period, start=start, end=end)


@router.get("/history")
def history(
    business_id: UUID,
    period: PeriodPreset | None = Query(default=None),
    start: datetime | None = Query(default=None),
    end: datetime | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
    include_cancelled: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as connection:
        return report_service.get_history(
            connection,
            business_id,
            user.id,
            period=period,
            start=start,
            end=end,
            limit=limit,
            offset=offset,
            include_cancelled=include_cancelled,
        )


@router.get("/sales/{sale_id}")
def sale_detail(
    sale_id: UUID,
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as connection:
        return report_service.get_sale_detail(connection, sale_id, user.id)


@router.get("/top-products")
def top_products(
    business_id: UUID,
    period: PeriodPreset | None = Query(default="month"),
    start: datetime | None = Query(default=None),
    end: datetime | None = Query(default=None),
    limit: int = Query(default=10, ge=1, le=50),
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as connection:
        return report_service.get_top_products(
            connection, business_id, user.id, period=period, start=start, end=end, limit=limit
        )


@router.get("/daily-series")
def daily_series(
    business_id: UUID,
    period: PeriodPreset | None = Query(default="month"),
    start: datetime | None = Query(default=None),
    end: datetime | None = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as connection:
        return report_service.get_daily_series(
            connection, business_id, user.id, period=period, start=start, end=end
        )


@router.get("/price-changes")
def price_changes(
    business_id: UUID,
    price_type: Literal["purchase", "sale"] = Query(default="purchase"),
    period: PeriodPreset | None = Query(default="month"),
    start: datetime | None = Query(default=None),
    end: datetime | None = Query(default=None),
    limit: int = Query(default=50, ge=1, le=200),
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as connection:
        return report_service.get_price_changes(
            connection,
            business_id,
            user.id,
            price_type=price_type,
            period=period,
            start=start,
            end=end,
            limit=limit,
        )


@router.get("/low-stock")
def low_stock(
    business_id: UUID,
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as connection:
        products = report_service.get_low_stock_products(connection, business_id, user.id)
    return {"low_stock_count": len(products), "products": products}
