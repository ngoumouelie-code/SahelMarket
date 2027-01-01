"""Shared database, timezone, rounding, and domain helpers."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException

from ..config import get_settings

PeriodPreset = Literal["today", "week", "month", "custom"]

EXPENSE_CATEGORIES: tuple[str, ...] = ("transport", "rent", "electricity", "labor", "other")
EXPENSE_CATEGORY_LABELS: dict[str, str] = {
    "transport": "Transport",
    "rent": "Loyer",
    "electricity": "Électricité",
    "labor": "Main-d'œuvre",
    "other": "Autre",
}


def to_xaf_int(value: Decimal | int | float | None) -> int | None:
    if value is None:
        return None
    dec = value if isinstance(value, Decimal) else Decimal(str(value))
    return int(dec.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def compute_weighted_average_cost(
    current_qty: Decimal,
    current_cost: Decimal,
    added_qty: Decimal,
    added_unit_cost: int,
) -> int:
    """Compute rounded integer weighted average cost (CMP) in XAF."""
    if current_qty <= 0:
        return int(added_unit_cost)
    total_qty = current_qty + added_qty
    if total_qty <= 0:
        return int(added_unit_cost)
    weighted = (current_qty * current_cost + added_qty * Decimal(added_unit_cost)) / total_qty
    return int(weighted.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def get_zoneinfo(tz_name: str | None) -> ZoneInfo:
    name = tz_name or get_settings().default_timezone or "Africa/Douala"
    try:
        return ZoneInfo(name)
    except ZoneInfoNotFoundError:
        return ZoneInfo("UTC")


def ensure_business(connection, business_id: UUID, user_id: str) -> dict:
    """Verify the user owns the business and return basic metadata (including timezone)."""
    row = connection.execute(
        "select id, name, currency, timezone from public.businesses where id = %s and owner_id = %s",
        (business_id, user_id),
    ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Commerce introuvable")
    return row


def resolve_date_range(
    *,
    tz_name: str | None = None,
    period: PeriodPreset | None = None,
    start: datetime | None = None,
    end: datetime | None = None,
) -> tuple[datetime, datetime, str]:
    """Resolve a timezone-aware [start, end) range in UTC for SQL queries."""
    tz = get_zoneinfo(tz_name)

    if start is not None and end is not None:
        start_aware = start if start.tzinfo else start.replace(tzinfo=tz)
        end_aware = end if end.tzinfo else end.replace(tzinfo=tz)
        if start_aware >= end_aware:
            raise HTTPException(status_code=400, detail="La date de début doit précéder la date de fin")
        return start_aware.astimezone(timezone.utc), end_aware.astimezone(timezone.utc), "custom"

    if (start is None) != (end is None):
        raise HTTPException(status_code=400, detail="Les dates de début et de fin doivent être fournies ensemble")

    selected = period or "today"
    if selected == "custom":
        raise HTTPException(status_code=400, detail="Précisez start et end pour une période personnalisée")

    now_local = datetime.now(tz)
    day_start = now_local.replace(hour=0, minute=0, second=0, microsecond=0)

    if selected == "today":
        range_start = day_start
        range_end = day_start + timedelta(days=1)
    elif selected == "week":
        range_start = day_start - timedelta(days=day_start.weekday())
        range_end = range_start + timedelta(days=7)
    else:  # month
        range_start = day_start.replace(day=1)
        if range_start.month == 12:
            range_end = range_start.replace(year=range_start.year + 1, month=1)
        else:
            range_end = range_start.replace(month=range_start.month + 1)

    return range_start.astimezone(timezone.utc), range_end.astimezone(timezone.utc), selected


def compute_margin_warning(purchase_price: int, sale_price: int) -> str | None:
    if sale_price <= 0:
        return "Le prix de vente est nul."
    if purchase_price > sale_price:
        return f"Attention : prix d'achat ({purchase_price} XAF) supérieur au prix de vente ({sale_price} XAF) — vente à perte."
    margin_pct = ((sale_price - purchase_price) / sale_price) * 100
    threshold = get_settings().low_margin_warning_percent
    if margin_pct < threshold:
        return f"Marge brute faible ({margin_pct:.1f} %, seuil d'alerte : {threshold} %)."
    return None
