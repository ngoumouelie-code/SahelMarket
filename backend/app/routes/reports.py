from datetime import datetime, timezone
from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query

from ..auth import CurrentUser, get_current_user
from ..db import get_connection
from .products import ensure_business

router = APIRouter(prefix="/reports", tags=["reports"])


def resolve_range(start: datetime | None, end: datetime | None) -> tuple[datetime, datetime]:
    if start is None or end is None:
        now = datetime.now(timezone.utc)
        return now.replace(hour=0, minute=0, second=0, microsecond=0), now.replace(hour=23, minute=59, second=59, microsecond=999999)
    if start >= end:
        raise HTTPException(status_code=400, detail="La date de début doit précéder la date de fin")
    return start, end


@router.get("/dashboard")
def dashboard(
    business_id: UUID,
    start: datetime | None = Query(default=None),
    end: datetime | None = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, int | Decimal]:
    range_start, range_end = resolve_range(start, end)
    with get_connection() as connection:
        ensure_business(connection, business_id, user.id)
        sales = connection.execute("select coalesce(sum(total_amount), 0) as revenue, coalesce(sum(total_cost), 0) as cost, count(*) as sales_count from public.sales where business_id = %s and sold_at >= %s and sold_at < %s", (business_id, range_start, range_end)).fetchone()
        expenses = connection.execute("select coalesce(sum(amount), 0) as expenses from public.expenses where business_id = %s and occurred_at >= %s and occurred_at < %s", (business_id, range_start, range_end)).fetchone()
    return {"revenue": sales["revenue"], "expenses": expenses["expenses"], "margin": sales["revenue"] - sales["cost"], "sales_count": sales["sales_count"]}


@router.get("/history")
def history(
    business_id: UUID,
    start: datetime | None = Query(default=None),
    end: datetime | None = Query(default=None),
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, list[dict]]:
    range_start, range_end = resolve_range(start, end)
    with get_connection() as connection:
        ensure_business(connection, business_id, user.id)
        sales = connection.execute("select id, total_amount, total_cost, sold_at from public.sales where business_id = %s and sold_at >= %s and sold_at < %s order by sold_at desc", (business_id, range_start, range_end)).fetchall()
        expenses = connection.execute("select id, category, amount, description, occurred_at from public.expenses where business_id = %s and occurred_at >= %s and occurred_at < %s order by occurred_at desc", (business_id, range_start, range_end)).fetchall()
        movements = connection.execute("select sm.id, sm.movement_type, sm.quantity_delta, sm.unit_cost, sm.created_at, p.name as product_name from public.stock_movements sm join public.products p on p.id = sm.product_id where sm.business_id = %s and sm.created_at >= %s and sm.created_at < %s order by sm.created_at desc", (business_id, range_start, range_end)).fetchall()
    return {"sales": list(sales), "expenses": list(expenses), "movements": list(movements)}

