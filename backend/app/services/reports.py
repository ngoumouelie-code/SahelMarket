"""Reporting, analytics, price-change tracking, and CSV/JSON export services."""

import csv
import io
from datetime import datetime
from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from fastapi import HTTPException

from .common import (
    EXPENSE_CATEGORY_LABELS,
    PeriodPreset,
    ensure_business,
    resolve_date_range,
    to_xaf_int,
)

ExportDataset = Literal["products", "sales", "expenses", "stock_movements", "price_history"]


def get_low_stock_products(connection, business_id: UUID, user_id: str) -> list[dict[str, Any]]:
    ensure_business(connection, business_id, user_id)
    rows = connection.execute(
        """
        select id, name, category, unit, quantity, low_stock_threshold, purchase_price, sale_price
        from public.products
        where business_id = %s and is_active = true and quantity <= low_stock_threshold
        order by (quantity - low_stock_threshold) asc, name asc
        """,
        (business_id,),
    ).fetchall()
    return [
        {
            "id": row["id"],
            "name": row["name"],
            "category": row["category"],
            "unit": row["unit"],
            "quantity": Decimal(str(row["quantity"])),
            "low_stock_threshold": Decimal(str(row["low_stock_threshold"])),
            "purchase_price": to_xaf_int(row["purchase_price"]) or 0,
            "sale_price": to_xaf_int(row["sale_price"]) or 0,
        }
        for row in rows
    ]


def get_dashboard(
    connection,
    business_id: UUID,
    user_id: str,
    *,
    period: PeriodPreset | None = None,
    start: datetime | None = None,
    end: datetime | None = None,
) -> dict[str, Any]:
    business = ensure_business(connection, business_id, user_id)
    range_start, range_end, resolved_period = resolve_date_range(
        tz_name=business["timezone"], period=period, start=start, end=end
    )

    sales = connection.execute(
        """
        select coalesce(sum(total_amount), 0) as revenue,
               coalesce(sum(total_cost), 0) as cost,
               count(*) as sales_count
        from public.sales
        where business_id = %s and status = 'completed'
          and sold_at >= %s and sold_at < %s
        """,
        (business_id, range_start, range_end),
    ).fetchone()

    expense_rows = connection.execute(
        """
        select category, coalesce(sum(amount), 0) as total
        from public.expenses
        where business_id = %s and occurred_at >= %s and occurred_at < %s
        group by category
        order by total desc
        """,
        (business_id, range_start, range_end),
    ).fetchall()

    product_counts = connection.execute(
        """
        select count(*) as total_products,
               count(*) filter (where quantity <= low_stock_threshold) as low_stock_count
        from public.products
        where business_id = %s and is_active = true
        """,
        (business_id,),
    ).fetchone()

    low_stock_rows = connection.execute(
        """
        select id, name, unit, quantity, low_stock_threshold
        from public.products
        where business_id = %s and is_active = true and quantity <= low_stock_threshold
        order by (quantity - low_stock_threshold) asc, name asc
        limit 10
        """,
        (business_id,),
    ).fetchall()

    revenue = to_xaf_int(sales["revenue"]) or 0
    cost = to_xaf_int(sales["cost"]) or 0
    gross_margin = revenue - cost
    expenses_by_category = [
        {
            "category": row["category"],
            "label": EXPENSE_CATEGORY_LABELS.get(row["category"], row["category"]),
            "total": to_xaf_int(row["total"]) or 0,
        }
        for row in expense_rows
    ]
    total_expenses = sum(item["total"] for item in expenses_by_category)

    return {
        "currency": business["currency"],
        "timezone": business["timezone"],
        "period": resolved_period,
        "range_start": range_start,
        "range_end": range_end,
        "revenue": revenue,
        "cost_of_goods_sold": cost,
        "margin": gross_margin,
        "expenses": total_expenses,
        "net_estimated_result": gross_margin - total_expenses,
        "sales_count": int(sales["sales_count"]),
        "products_count": int(product_counts["total_products"]),
        "low_stock_count": int(product_counts["low_stock_count"]),
        "low_stock_products": [
            {
                "id": row["id"],
                "name": row["name"],
                "unit": row["unit"],
                "quantity": Decimal(str(row["quantity"])),
                "low_stock_threshold": Decimal(str(row["low_stock_threshold"])),
            }
            for row in low_stock_rows
        ],
        "expenses_by_category": expenses_by_category,
    }


def get_history(
    connection,
    business_id: UUID,
    user_id: str,
    *,
    period: PeriodPreset | None = None,
    start: datetime | None = None,
    end: datetime | None = None,
    limit: int = 50,
    offset: int = 0,
    include_cancelled: bool = False,
) -> dict[str, Any]:
    business = ensure_business(connection, business_id, user_id)
    range_start, range_end, resolved_period = resolve_date_range(
        tz_name=business["timezone"], period=period, start=start, end=end
    )

    status_clause = "" if include_cancelled else "and status = 'completed'"
    sales = connection.execute(
        f"""
        select id, total_amount, total_cost, status, sold_at
        from public.sales
        where business_id = %s {status_clause}
          and sold_at >= %s and sold_at < %s
        order by sold_at desc
        limit %s offset %s
        """,
        (business_id, range_start, range_end, limit, offset),
    ).fetchall()

    expenses = connection.execute(
        """
        select id, category, amount, description, occurred_at
        from public.expenses
        where business_id = %s and occurred_at >= %s and occurred_at < %s
        order by occurred_at desc
        limit %s offset %s
        """,
        (business_id, range_start, range_end, limit, offset),
    ).fetchall()

    movements = connection.execute(
        """
        select sm.id, sm.movement_type, sm.quantity_delta, sm.unit_cost, sm.note,
               sm.created_at, sm.product_id, p.name as product_name, p.unit as product_unit
        from public.stock_movements sm
        join public.products p on p.id = sm.product_id
        where sm.business_id = %s and sm.created_at >= %s and sm.created_at < %s
        order by sm.created_at desc
        limit %s offset %s
        """,
        (business_id, range_start, range_end, limit, offset),
    ).fetchall()

    return {
        "period": resolved_period,
        "range_start": range_start,
        "range_end": range_end,
        "limit": limit,
        "offset": offset,
        "sales": [
            {
                "id": row["id"],
                "total_amount": to_xaf_int(row["total_amount"]) or 0,
                "total_cost": to_xaf_int(row["total_cost"]) or 0,
                "gross_margin": (to_xaf_int(row["total_amount"]) or 0) - (to_xaf_int(row["total_cost"]) or 0),
                "status": row["status"],
                "sold_at": row["sold_at"],
            }
            for row in sales
        ],
        "expenses": [
            {
                "id": row["id"],
                "category": row["category"],
                "label": EXPENSE_CATEGORY_LABELS.get(row["category"], row["category"]),
                "amount": to_xaf_int(row["amount"]) or 0,
                "description": row["description"],
                "occurred_at": row["occurred_at"],
            }
            for row in expenses
        ],
        "movements": [
            {
                "id": row["id"],
                "product_id": row["product_id"],
                "product_name": row["product_name"],
                "product_unit": row["product_unit"],
                "movement_type": row["movement_type"],
                "quantity_delta": Decimal(str(row["quantity_delta"])),
                "unit_cost": to_xaf_int(row["unit_cost"]),
                "note": row["note"],
                "created_at": row["created_at"],
            }
            for row in movements
        ],
    }


def get_sale_detail(connection, sale_id: UUID, user_id: str) -> dict[str, Any]:
    sale = connection.execute(
        """
        select s.id, s.business_id, s.total_amount, s.total_cost, s.status,
               s.sold_at, s.cancelled_at, s.cancel_reason
        from public.sales s
        join public.businesses b on b.id = s.business_id
        where s.id = %s and b.owner_id = %s
        """,
        (sale_id, user_id),
    ).fetchone()
    if not sale:
        raise HTTPException(status_code=404, detail="Vente introuvable")

    items = connection.execute(
        """
        select si.id, si.product_id, p.name as product_name, p.unit,
               si.quantity, si.unit_sale_price, si.unit_cost_price,
               si.line_total, si.line_cost
        from public.sale_items si
        join public.products p on p.id = si.product_id
        where si.sale_id = %s
        order by p.name
        """,
        (sale_id,),
    ).fetchall()

    total_i = to_xaf_int(sale["total_amount"]) or 0
    cost_i = to_xaf_int(sale["total_cost"]) or 0
    return {
        "id": sale["id"],
        "business_id": sale["business_id"],
        "status": sale["status"],
        "sold_at": sale["sold_at"],
        "cancelled_at": sale["cancelled_at"],
        "cancel_reason": sale["cancel_reason"],
        "total_amount": total_i,
        "total_cost": cost_i,
        "gross_margin": total_i - cost_i,
        "items": [
            {
                "id": row["id"],
                "product_id": row["product_id"],
                "product_name": row["product_name"],
                "unit": row["unit"],
                "quantity": Decimal(str(row["quantity"])),
                "unit_sale_price": to_xaf_int(row["unit_sale_price"]) or 0,
                "unit_cost_price": to_xaf_int(row["unit_cost_price"]) or 0,
                "line_total": to_xaf_int(row["line_total"]) or 0,
                "line_margin": (to_xaf_int(row["line_total"]) or 0) - (to_xaf_int(row["line_cost"]) or 0),
            }
            for row in items
        ],
    }


def get_top_products(
    connection,
    business_id: UUID,
    user_id: str,
    *,
    period: PeriodPreset | None = "month",
    start: datetime | None = None,
    end: datetime | None = None,
    limit: int = 10,
) -> dict[str, Any]:
    business = ensure_business(connection, business_id, user_id)
    range_start, range_end, resolved_period = resolve_date_range(
        tz_name=business["timezone"], period=period, start=start, end=end
    )
    rows = connection.execute(
        """
        select p.id as product_id, p.name as product_name, p.unit,
               sum(si.quantity) as total_quantity,
               sum(si.line_total) as total_revenue,
               sum(si.line_cost) as total_cost
        from public.sale_items si
        join public.sales s on s.id = si.sale_id
        join public.products p on p.id = si.product_id
        where s.business_id = %s and s.status = 'completed'
          and s.sold_at >= %s and s.sold_at < %s
        group by p.id, p.name, p.unit
        order by total_revenue desc, total_quantity desc
        limit %s
        """,
        (business_id, range_start, range_end, limit),
    ).fetchall()
    return {
        "period": resolved_period,
        "range_start": range_start,
        "range_end": range_end,
        "products": [
            {
                "product_id": row["product_id"],
                "product_name": row["product_name"],
                "unit": row["unit"],
                "total_quantity": Decimal(str(row["total_quantity"])),
                "total_revenue": to_xaf_int(row["total_revenue"]) or 0,
                "total_cost": to_xaf_int(row["total_cost"]) or 0,
                "gross_margin": (to_xaf_int(row["total_revenue"]) or 0) - (to_xaf_int(row["total_cost"]) or 0),
            }
            for row in rows
        ],
    }


def get_daily_series(
    connection,
    business_id: UUID,
    user_id: str,
    *,
    period: PeriodPreset | None = "month",
    start: datetime | None = None,
    end: datetime | None = None,
) -> dict[str, Any]:
    business = ensure_business(connection, business_id, user_id)
    tz_name = business["timezone"]
    range_start, range_end, resolved_period = resolve_date_range(
        tz_name=tz_name, period=period, start=start, end=end
    )
    sales_rows = connection.execute(
        """
        select (sold_at at time zone %s)::date as day,
               coalesce(sum(total_amount), 0) as revenue,
               coalesce(sum(total_cost), 0) as cost,
               count(*) as sales_count
        from public.sales
        where business_id = %s and status = 'completed'
          and sold_at >= %s and sold_at < %s
        group by day
        order by day asc
        """,
        (tz_name, business_id, range_start, range_end),
    ).fetchall()
    exp_rows = connection.execute(
        """
        select (occurred_at at time zone %s)::date as day,
               coalesce(sum(amount), 0) as expenses
        from public.expenses
        where business_id = %s and occurred_at >= %s and occurred_at < %s
        group by day
        order by day asc
        """,
        (tz_name, business_id, range_start, range_end),
    ).fetchall()

    merged: dict[str, dict[str, Any]] = {}
    for row in sales_rows:
        key = row["day"].isoformat()
        rev = to_xaf_int(row["revenue"]) or 0
        cost = to_xaf_int(row["cost"]) or 0
        merged[key] = {
            "date": key,
            "revenue": rev,
            "cost": cost,
            "margin": rev - cost,
            "expenses": 0,
            "net_estimated_result": rev - cost,
            "sales_count": int(row["sales_count"]),
        }
    for row in exp_rows:
        key = row["day"].isoformat()
        exp = to_xaf_int(row["expenses"]) or 0
        bucket = merged.setdefault(
            key,
            {
                "date": key,
                "revenue": 0,
                "cost": 0,
                "margin": 0,
                "expenses": 0,
                "net_estimated_result": 0,
                "sales_count": 0,
            },
        )
        bucket["expenses"] = exp
        bucket["net_estimated_result"] = bucket["margin"] - exp

    return {
        "timezone": tz_name,
        "period": resolved_period,
        "range_start": range_start,
        "range_end": range_end,
        "series": [merged[key] for key in sorted(merged.keys())],
    }


def get_price_changes(
    connection,
    business_id: UUID,
    user_id: str,
    *,
    price_type: Literal["purchase", "sale"] = "purchase",
    period: PeriodPreset | None = "month",
    start: datetime | None = None,
    end: datetime | None = None,
    limit: int = 50,
) -> dict[str, Any]:
    business = ensure_business(connection, business_id, user_id)
    range_start, range_end, resolved_period = resolve_date_range(
        tz_name=business["timezone"], period=period, start=start, end=end
    )
    rows = connection.execute(
        """
        select h.id, h.product_id, p.name as product_name, p.unit,
               h.price_type, h.old_price, h.new_price, h.effective_unit_cost,
               h.reason, h.note, h.created_at
        from public.product_price_history h
        join public.products p on p.id = h.product_id
        where h.business_id = %s and h.price_type = %s
          and h.old_price is not null
          and h.created_at >= %s and h.created_at < %s
        order by h.created_at desc
        limit %s
        """,
        (business_id, price_type, range_start, range_end, limit),
    ).fetchall()

    changes = []
    for row in rows:
        old_p = to_xaf_int(row["old_price"]) or 0
        new_p = to_xaf_int(row["new_price"]) or 0
        eff = to_xaf_int(row["effective_unit_cost"])
        delta = new_p - old_p
        pct = round((delta / old_p) * 100, 2) if old_p > 0 else None
        changes.append(
            {
                "id": row["id"],
                "product_id": row["product_id"],
                "product_name": row["product_name"],
                "unit": row["unit"],
                "price_type": row["price_type"],
                "old_price": old_p,
                "new_price": new_p,
                "effective_unit_cost": eff,
                "delta": delta,
                "delta_percent": pct,
                "direction": "up" if delta > 0 else ("down" if delta < 0 else "stable"),
                "reason": row["reason"],
                "note": row["note"],
                "created_at": row["created_at"],
            }
        )

    return {
        "price_type": price_type,
        "period": resolved_period,
        "range_start": range_start,
        "range_end": range_end,
        "changes": changes,
    }


def export_dataset_rows(
    connection,
    business_id: UUID,
    user_id: str,
    dataset: ExportDataset,
    *,
    period: PeriodPreset | None = None,
    start: datetime | None = None,
    end: datetime | None = None,
) -> tuple[list[str], list[dict[str, Any]]]:
    business = ensure_business(connection, business_id, user_id)

    if dataset == "products":
        rows = connection.execute(
            """
            select id, name, category, unit, allow_decimal_quantity,
                   purchase_price, sale_price, quantity, low_stock_threshold, is_active, created_at
            from public.products
            where business_id = %s
            order by name
            """,
            (business_id,),
        ).fetchall()
        headers = [
            "id", "name", "category", "unit", "allow_decimal_quantity",
            "purchase_price_xaf", "sale_price_xaf", "quantity", "low_stock_threshold",
            "is_active", "created_at",
        ]
        data = [
            {
                "id": str(r["id"]),
                "name": r["name"],
                "category": r["category"] or "",
                "unit": r["unit"],
                "allow_decimal_quantity": bool(r["allow_decimal_quantity"]),
                "purchase_price_xaf": to_xaf_int(r["purchase_price"]) or 0,
                "sale_price_xaf": to_xaf_int(r["sale_price"]) or 0,
                "quantity": str(r["quantity"]),
                "low_stock_threshold": str(r["low_stock_threshold"]),
                "is_active": bool(r["is_active"]),
                "created_at": r["created_at"].isoformat(),
            }
            for r in rows
        ]
        return headers, data

    range_start, range_end, _ = resolve_date_range(
        tz_name=business["timezone"], period=period or "month", start=start, end=end
    )

    if dataset == "sales":
        rows = connection.execute(
            """
            select id, sold_at, status, total_amount, total_cost, cancel_reason
            from public.sales
            where business_id = %s and sold_at >= %s and sold_at < %s
            order by sold_at desc
            """,
            (business_id, range_start, range_end),
        ).fetchall()
        headers = ["id", "sold_at", "status", "total_amount_xaf", "total_cost_xaf", "gross_margin_xaf", "cancel_reason"]
        data = [
            {
                "id": str(r["id"]),
                "sold_at": r["sold_at"].isoformat(),
                "status": r["status"],
                "total_amount_xaf": to_xaf_int(r["total_amount"]) or 0,
                "total_cost_xaf": to_xaf_int(r["total_cost"]) or 0,
                "gross_margin_xaf": (to_xaf_int(r["total_amount"]) or 0) - (to_xaf_int(r["total_cost"]) or 0),
                "cancel_reason": r["cancel_reason"] or "",
            }
            for r in rows
        ]
        return headers, data

    if dataset == "expenses":
        rows = connection.execute(
            """
            select id, occurred_at, category, amount, description
            from public.expenses
            where business_id = %s and occurred_at >= %s and occurred_at < %s
            order by occurred_at desc
            """,
            (business_id, range_start, range_end),
        ).fetchall()
        headers = ["id", "occurred_at", "category", "amount_xaf", "description"]
        data = [
            {
                "id": str(r["id"]),
                "occurred_at": r["occurred_at"].isoformat(),
                "category": r["category"],
                "amount_xaf": to_xaf_int(r["amount"]) or 0,
                "description": r["description"] or "",
            }
            for r in rows
        ]
        return headers, data

    if dataset == "stock_movements":
        rows = connection.execute(
            """
            select sm.id, sm.created_at, p.name as product_name, p.unit,
                   sm.movement_type, sm.quantity_delta, sm.unit_cost, sm.note
            from public.stock_movements sm
            join public.products p on p.id = sm.product_id
            where sm.business_id = %s and sm.created_at >= %s and sm.created_at < %s
            order by sm.created_at desc
            """,
            (business_id, range_start, range_end),
        ).fetchall()
        headers = ["id", "created_at", "product_name", "unit", "movement_type", "quantity_delta", "unit_cost_xaf", "note"]
        data = [
            {
                "id": str(r["id"]),
                "created_at": r["created_at"].isoformat(),
                "product_name": r["product_name"],
                "unit": r["unit"],
                "movement_type": r["movement_type"],
                "quantity_delta": str(r["quantity_delta"]),
                "unit_cost_xaf": to_xaf_int(r["unit_cost"]) if r["unit_cost"] is not None else "",
                "note": r["note"] or "",
            }
            for r in rows
        ]
        return headers, data

    # price_history
    rows = connection.execute(
        """
        select h.id, h.created_at, p.name as product_name, p.unit,
               h.price_type, h.old_price, h.new_price, h.effective_unit_cost, h.reason, h.note
        from public.product_price_history h
        join public.products p on p.id = h.product_id
        where h.business_id = %s and h.created_at >= %s and h.created_at < %s
        order by h.created_at desc
        """,
        (business_id, range_start, range_end),
    ).fetchall()
    headers = [
        "id", "created_at", "product_name", "unit", "price_type",
        "old_price_xaf", "new_price_xaf", "effective_unit_cost_xaf", "reason", "note",
    ]
    data = [
        {
            "id": str(r["id"]),
            "created_at": r["created_at"].isoformat(),
            "product_name": r["product_name"],
            "unit": r["unit"],
            "price_type": r["price_type"],
            "old_price_xaf": to_xaf_int(r["old_price"]) if r["old_price"] is not None else "",
            "new_price_xaf": to_xaf_int(r["new_price"]) or 0,
            "effective_unit_cost_xaf": to_xaf_int(r["effective_unit_cost"]) if r["effective_unit_cost"] is not None else "",
            "reason": r["reason"],
            "note": r["note"] or "",
        }
        for r in rows
    ]
    return headers, data


def rows_to_csv(headers: list[str], data: list[dict[str, Any]]) -> str:
    buffer = io.StringIO()
    writer = csv.DictWriter(buffer, fieldnames=headers)
    writer.writeheader()
    writer.writerows(data)
    return buffer.getvalue()
