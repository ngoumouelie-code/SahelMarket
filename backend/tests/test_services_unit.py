from datetime import datetime, timezone
from decimal import Decimal

import pytest
from fastapi import HTTPException

from backend.app.services.common import (
    compute_margin_warning,
    compute_weighted_average_cost,
    resolve_date_range,
)
from backend.app.services.reports import rows_to_csv


def test_weighted_average_cost_rounding() -> None:
    # 10 sacs at 18 000 + 10 sacs at 20 000 = CMP 19 000
    assert compute_weighted_average_cost(Decimal("10"), Decimal("18000"), Decimal("10"), 20000) == 19000
    # When current stock is 0, new cost replaces old cost
    assert compute_weighted_average_cost(Decimal("0"), Decimal("18000"), Decimal("5"), 21000) == 21000
    # Weighted rounding: (10*18000 + 5*20000)/15 = 18666.67 -> 18667
    assert compute_weighted_average_cost(Decimal("10"), Decimal("18000"), Decimal("5"), 20000) == 18667


def test_margin_warning_thresholds() -> None:
    assert compute_margin_warning(18000, 22000) is None
    assert "vente à perte" in (compute_margin_warning(23000, 22000) or "")
    assert "Marge brute faible" in (compute_margin_warning(21000, 22000) or "")


def test_resolve_date_range_uses_business_timezone() -> None:
    start_utc, end_utc, period = resolve_date_range(tz_name="Africa/Douala", period="today")
    assert period == "today"
    assert start_utc.tzinfo == timezone.utc
    assert (end_utc - start_utc).total_seconds() == 86400
    # Midnight Africa/Douala (UTC+1) is 23:00 UTC the previous day
    assert start_utc.hour == 23

    with pytest.raises(HTTPException) as exc_info:
        resolve_date_range(
            tz_name="Africa/Douala",
            start=datetime(2026, 12, 10, tzinfo=timezone.utc),
            end=datetime(2026, 12, 9, tzinfo=timezone.utc),
        )
    assert exc_info.value.status_code == 400


def test_rows_to_csv_output() -> None:
    csv_text = rows_to_csv(
        ["name", "price_xaf"],
        [{"name": "Riz parfumé", "price_xaf": 22000}, {"name": "Huile", "price_xaf": 12000}],
    )
    lines = [line.strip() for line in csv_text.splitlines() if line.strip()]
    assert lines[0] == "name,price_xaf"
    assert lines[1] == "Riz parfumé,22000"
    assert lines[2] == "Huile,12000"
