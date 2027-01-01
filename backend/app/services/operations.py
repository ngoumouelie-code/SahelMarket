"""Atomic commercial operations: stock entries (with CMP & price history), adjustments, sales, cancellations, expenses."""

from decimal import Decimal, ROUND_HALF_UP
from typing import Any
from uuid import UUID

from fastapi import HTTPException

from ..schemas import (
    ExpenseCreate,
    SaleCancelRequest,
    SaleCreate,
    StockAdjustmentCreate,
    StockEntryCreate,
)
from .common import (
    compute_margin_warning,
    compute_weighted_average_cost,
    ensure_business,
    to_xaf_int,
)
from .products import record_price_history
from .units import validate_quantity_for_unit


def add_stock(
    connection,
    user_id: str,
    payload: StockEntryCreate,
    *,
    reason: str = "restock",
    default_note: str | None = None,
) -> dict[str, Any]:
    ensure_business(connection, payload.business_id, user_id)

    if payload.client_request_id:
        existing = connection.execute(
            """
            select id, product_id, quantity_delta, unit_cost
            from public.stock_movements
            where business_id = %s and client_request_id = %s
            """,
            (payload.business_id, payload.client_request_id),
        ).fetchone()
        if existing:
            return {
                "id": existing["id"],
                "status": "duplicate_ignored",
                "product_id": existing["product_id"],
                "quantity_added": existing["quantity_delta"],
                "unit_cost": to_xaf_int(existing["unit_cost"]),
            }

    product = connection.execute(
        """
        select id, name, unit, allow_decimal_quantity, quantity, purchase_price, sale_price
        from public.products
        where id = %s and business_id = %s and is_active = true
        for update
        """,
        (payload.product_id, payload.business_id),
    ).fetchone()
    if not product:
        raise HTTPException(status_code=404, detail="Produit introuvable ou inactif")

    try:
        qty = validate_quantity_for_unit(
            payload.quantity,
            product["unit"],
            bool(product.get("allow_decimal_quantity", False)),
            field_label="La quantité entrée",
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    current_qty = Decimal(str(product["quantity"]))
    old_purchase = to_xaf_int(product["purchase_price"]) or 0
    sale_price = to_xaf_int(product["sale_price"]) or 0
    new_purchase = old_purchase
    effective_cost = payload.unit_cost
    price_changed = False

    if effective_cost is not None:
        new_purchase = compute_weighted_average_cost(current_qty, Decimal(old_purchase), qty, effective_cost)
        price_changed = (new_purchase != old_purchase) or (effective_cost != old_purchase)

    new_qty = current_qty + qty
    connection.execute(
        """
        update public.products
        set quantity = %s, purchase_price = %s, updated_at = now()
        where id = %s
        """,
        (new_qty, new_purchase, payload.product_id),
    )

    note = payload.note or default_note
    movement = connection.execute(
        """
        insert into public.stock_movements (
          business_id, product_id, movement_type, quantity_delta,
          unit_cost, note, created_by, client_request_id
        )
        values (%s, %s, 'purchase', %s, %s, %s, %s, %s)
        returning id
        """,
        (
            payload.business_id,
            payload.product_id,
            qty,
            effective_cost if effective_cost is not None else old_purchase,
            note,
            user_id,
            payload.client_request_id,
        ),
    ).fetchone()

    history_reason = "ai_restock" if reason == "ai_restock" else "restock"
    if effective_cost is not None and price_changed:
        record_price_history(
            connection,
            business_id=payload.business_id,
            product_id=payload.product_id,
            price_type="purchase",
            old_price=old_purchase,
            new_price=new_purchase,
            effective_unit_cost=effective_cost,
            reason=history_reason,
            stock_movement_id=movement["id"],
            note=note or f"Réapprovisionnement ({effective_cost} XAF/unité, CMP : {new_purchase} XAF)",
            changed_by=user_id,
        )

    return {
        "id": movement["id"],
        "status": "created",
        "product_id": payload.product_id,
        "product_name": product["name"],
        "quantity_added": qty,
        "new_quantity": new_qty,
        "old_purchase_price": old_purchase,
        "new_purchase_price": new_purchase,
        "effective_unit_cost": effective_cost,
        "price_history_recorded": bool(effective_cost is not None and price_changed),
        "margin_warning": compute_margin_warning(new_purchase, sale_price),
    }


def adjust_stock(
    connection,
    user_id: str,
    payload: StockAdjustmentCreate,
    *,
    default_note: str | None = None,
) -> dict[str, Any]:
    ensure_business(connection, payload.business_id, user_id)

    if payload.client_request_id:
        existing = connection.execute(
            """
            select id, product_id, movement_type, quantity_delta
            from public.stock_movements
            where business_id = %s and client_request_id = %s
            """,
            (payload.business_id, payload.client_request_id),
        ).fetchone()
        if existing:
            return {
                "id": existing["id"],
                "status": "duplicate_ignored",
                "product_id": existing["product_id"],
                "movement_type": existing["movement_type"],
                "quantity_delta": existing["quantity_delta"],
            }

    product = connection.execute(
        """
        select id, name, unit, allow_decimal_quantity, quantity, low_stock_threshold
        from public.products
        where id = %s and business_id = %s and is_active = true
        for update
        """,
        (payload.product_id, payload.business_id),
    ).fetchone()
    if not product:
        raise HTTPException(status_code=404, detail="Produit introuvable ou inactif")

    try:
        qty = validate_quantity_for_unit(
            payload.quantity,
            product["unit"],
            bool(product.get("allow_decimal_quantity", False)),
            field_label="La quantité",
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    if payload.movement_type == "loss":
        delta = -qty
    elif payload.movement_type == "return":
        delta = qty
    else:  # adjustment
        delta = -qty if payload.direction == "decrease" else qty

    current_qty = Decimal(str(product["quantity"]))
    new_qty = current_qty + delta
    if new_qty < 0:
        raise HTTPException(
            status_code=409,
            detail=f"Stock insuffisant pour {product['name']} (disponible : {current_qty} {product['unit']}).",
        )

    connection.execute(
        "update public.products set quantity = %s, updated_at = now() where id = %s",
        (new_qty, payload.product_id),
    )
    movement = connection.execute(
        """
        insert into public.stock_movements (
          business_id, product_id, movement_type, quantity_delta, note, created_by, client_request_id
        )
        values (%s, %s, %s, %s, %s, %s, %s)
        returning id
        """,
        (
            payload.business_id,
            payload.product_id,
            payload.movement_type,
            delta,
            payload.note or default_note,
            user_id,
            payload.client_request_id,
        ),
    ).fetchone()
    threshold = Decimal(str(product["low_stock_threshold"]))
    return {
        "id": movement["id"],
        "status": "created",
        "product_id": payload.product_id,
        "product_name": product["name"],
        "movement_type": payload.movement_type,
        "quantity_delta": delta,
        "new_quantity": new_qty,
        "is_low_stock": new_qty <= threshold,
    }


def record_sale(connection, user_id: str, payload: SaleCreate) -> dict[str, Any]:
    ensure_business(connection, payload.business_id, user_id)

    if payload.client_request_id:
        existing = connection.execute(
            """
            select id, total_amount, total_cost, status
            from public.sales
            where business_id = %s and client_request_id = %s
            """,
            (payload.business_id, payload.client_request_id),
        ).fetchone()
        if existing:
            total_i = to_xaf_int(existing["total_amount"]) or 0
            cost_i = to_xaf_int(existing["total_cost"]) or 0
            return {
                "id": existing["id"],
                "status": "duplicate_ignored",
                "total_amount": total_i,
                "total_cost": cost_i,
                "gross_margin": total_i - cost_i,
            }

    # Prevent duplicate product_id rows inside the same sale
    seen_products: set[UUID] = set()
    for item in payload.items:
        if item.product_id in seen_products:
            raise HTTPException(
                status_code=422,
                detail="Un même produit ne peut apparaître qu'une seule fois dans la vente.",
            )
        seen_products.add(item.product_id)

    # Validate and lock every product BEFORE inserting the sales header so no orphan row is ever created.
    validated_lines: list[dict[str, Any]] = []
    total_amount = Decimal("0")
    total_cost = Decimal("0")
    line_summaries: list[dict[str, Any]] = []
    low_stock_alerts: list[dict[str, Any]] = []
    margin_warnings: list[str] = []

    for item in payload.items:
        product = connection.execute(
            """
            select id, name, unit, allow_decimal_quantity, quantity,
                   sale_price, purchase_price, low_stock_threshold
            from public.products
            where id = %s and business_id = %s and is_active = true
            for update
            """,
            (item.product_id, payload.business_id),
        ).fetchone()
        if not product:
            raise HTTPException(status_code=404, detail="Produit introuvable ou inactif")

        try:
            qty = validate_quantity_for_unit(
                item.quantity,
                product["unit"],
                bool(product.get("allow_decimal_quantity", False)),
                field_label=f"La quantité pour « {product['name']} »",
            )
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

        current_qty = Decimal(str(product["quantity"]))
        if current_qty < qty:
            raise HTTPException(
                status_code=409,
                detail=f"Stock insuffisant pour {product['name']} (disponible : {current_qty} {product['unit']}).",
            )

        unit_sale = item.unit_sale_price if item.unit_sale_price is not None else (to_xaf_int(product["sale_price"]) or 0)
        unit_cost = to_xaf_int(product["purchase_price"]) or 0
        line_total = (qty * Decimal(unit_sale)).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
        line_cost = (qty * Decimal(unit_cost)).quantize(Decimal("1"), rounding=ROUND_HALF_UP)
        new_qty = current_qty - qty

        validated_lines.append(
            {
                "product_id": item.product_id,
                "qty": qty,
                "unit_sale": unit_sale,
                "unit_cost": unit_cost,
                "new_qty": new_qty,
            }
        )
        total_amount += line_total
        total_cost += line_cost
        threshold = Decimal(str(product["low_stock_threshold"]))
        if new_qty <= threshold:
            low_stock_alerts.append(
                {
                    "product_id": product["id"],
                    "product_name": product["name"],
                    "remaining_quantity": new_qty,
                    "low_stock_threshold": threshold,
                    "unit": product["unit"],
                }
            )
        warning = compute_margin_warning(unit_cost, unit_sale)
        if warning:
            margin_warnings.append(f"{product['name']} : {warning}")

        line_summaries.append(
            {
                "product_id": product["id"],
                "product_name": product["name"],
                "unit": product["unit"],
                "quantity": qty,
                "unit_sale_price": unit_sale,
                "unit_cost_price": unit_cost,
                "line_total": int(line_total),
                "line_margin": int(line_total - line_cost),
                "remaining_quantity": new_qty,
            }
        )

    total_amount_int = to_xaf_int(total_amount) or 0
    total_cost_int = to_xaf_int(total_cost) or 0

    sale = connection.execute(
        """
        insert into public.sales (
          business_id, total_amount, total_cost, sold_at, created_by, client_request_id
        )
        values (%s, %s, %s, coalesce(%s, now()), %s, %s)
        returning id, sold_at
        """,
        (
            payload.business_id,
            total_amount_int,
            total_cost_int,
            payload.sold_at,
            user_id,
            payload.client_request_id,
        ),
    ).fetchone()

    for line in validated_lines:
        connection.execute(
            """
            insert into public.sale_items (sale_id, product_id, quantity, unit_sale_price, unit_cost_price)
            values (%s, %s, %s, %s, %s)
            """,
            (sale["id"], line["product_id"], line["qty"], line["unit_sale"], line["unit_cost"]),
        )
        connection.execute(
            "update public.products set quantity = %s, updated_at = now() where id = %s",
            (line["new_qty"], line["product_id"]),
        )
        connection.execute(
            """
            insert into public.stock_movements (
              business_id, product_id, movement_type, quantity_delta, unit_cost, reference_id, created_by
            )
            values (%s, %s, 'sale', %s, %s, %s, %s)
            """,
            (payload.business_id, line["product_id"], -line["qty"], line["unit_cost"], sale["id"], user_id),
        )

    return {
        "id": sale["id"],
        "status": "created",
        "sold_at": sale["sold_at"],
        "total_amount": total_amount_int,
        "total_cost": total_cost_int,
        "gross_margin": total_amount_int - total_cost_int,
        "items": line_summaries,
        "low_stock_alerts": low_stock_alerts,
        "margin_warnings": margin_warnings,
    }


def cancel_sale(connection, sale_id: UUID, user_id: str, payload: SaleCancelRequest) -> dict[str, Any]:
    ensure_business(connection, payload.business_id, user_id)

    sale = connection.execute(
        """
        select id, status, total_amount, total_cost
        from public.sales
        where id = %s and business_id = %s
        for update
        """,
        (sale_id, payload.business_id),
    ).fetchone()
    if not sale:
        raise HTTPException(status_code=404, detail="Vente introuvable")
    if sale["status"] == "cancelled":
        raise HTTPException(status_code=409, detail="Cette vente est déjà annulée.")

    items = connection.execute(
        "select product_id, quantity, unit_cost_price from public.sale_items where sale_id = %s",
        (sale_id,),
    ).fetchall()

    for item in items:
        product = connection.execute(
            "select id from public.products where id = %s and business_id = %s for update",
            (item["product_id"], payload.business_id),
        ).fetchone()
        if not product:
            continue
        qty = Decimal(str(item["quantity"]))
        connection.execute(
            "update public.products set quantity = quantity + %s, updated_at = now() where id = %s",
            (qty, item["product_id"]),
        )
        connection.execute(
            """
            insert into public.stock_movements (
              business_id, product_id, movement_type, quantity_delta,
              unit_cost, reference_id, note, created_by
            )
            values (%s, %s, 'reversal', %s, %s, %s, %s, %s)
            """,
            (
                payload.business_id,
                item["product_id"],
                qty,
                to_xaf_int(item["unit_cost_price"]),
                sale_id,
                payload.reason or "Annulation de vente (extourne)",
                user_id,
            ),
        )

    connection.execute(
        """
        update public.sales
        set status = 'cancelled', cancelled_at = now(), cancelled_by = %s, cancel_reason = %s
        where id = %s
        """,
        (user_id, payload.reason, sale_id),
    )

    return {
        "id": sale_id,
        "status": "cancelled",
        "restored_items_count": len(items),
        "reversed_amount": to_xaf_int(sale["total_amount"]) or 0,
    }


def create_expense(
    connection,
    user_id: str,
    payload: ExpenseCreate,
    *,
    default_description: str | None = None,
) -> dict[str, Any]:
    ensure_business(connection, payload.business_id, user_id)

    if payload.client_request_id:
        existing = connection.execute(
            """
            select id, category, amount, description
            from public.expenses
            where business_id = %s and client_request_id = %s
            """,
            (payload.business_id, payload.client_request_id),
        ).fetchone()
        if existing:
            return {
                "id": existing["id"],
                "status": "duplicate_ignored",
                "category": existing["category"],
                "amount": to_xaf_int(existing["amount"]) or 0,
                "description": existing["description"],
            }

    row = connection.execute(
        """
        insert into public.expenses (
          business_id, category, amount, description, occurred_at, created_by, client_request_id
        )
        values (%s, %s, %s, %s, coalesce(%s, now()), %s, %s)
        returning id, category, amount, description, occurred_at
        """,
        (
            payload.business_id,
            payload.category,
            payload.amount,
            payload.description or default_description,
            payload.occurred_at,
            user_id,
            payload.client_request_id,
        ),
    ).fetchone()
    return {
        "id": row["id"],
        "status": "created",
        "category": row["category"],
        "amount": to_xaf_int(row["amount"]) or 0,
        "description": row["description"],
        "occurred_at": row["occurred_at"],
    }
