"""Product management and price history services."""

from decimal import Decimal
from typing import Any, Literal
from uuid import UUID

from fastapi import HTTPException

from ..schemas import (
    PriceHistoryEntry,
    ProductBulkCreate,
    ProductCreate,
    ProductOut,
    ProductUpdate,
)
from .common import compute_margin_warning, ensure_business, to_xaf_int
from .units import (
    STANDARD_UNITS,
    resolve_unit_and_precision,
    validate_quantity_for_unit,
)

_PRODUCT_SELECT = """
    id, business_id, name, category, unit, allow_decimal_quantity,
    purchase_price, sale_price, quantity, low_stock_threshold,
    is_active, created_at
"""


def _serialize_product(row: dict[str, Any]) -> ProductOut:
    purchase = to_xaf_int(row["purchase_price"]) or 0
    sale = to_xaf_int(row["sale_price"]) or 0
    qty = Decimal(str(row["quantity"]))
    threshold = Decimal(str(row["low_stock_threshold"]))
    return ProductOut(
        id=row["id"],
        business_id=row["business_id"],
        name=row["name"],
        category=row["category"],
        unit=row["unit"],
        allow_decimal_quantity=bool(row.get("allow_decimal_quantity", False)),
        purchase_price=purchase,
        sale_price=sale,
        quantity=qty,
        low_stock_threshold=threshold,
        is_low_stock=qty <= threshold,
        unit_margin=sale - purchase,
        margin_warning=compute_margin_warning(purchase, sale),
        is_active=row["is_active"],
        created_at=row["created_at"],
    )


def record_price_history(
    connection,
    *,
    business_id: UUID,
    product_id: UUID,
    price_type: Literal["purchase", "sale"],
    old_price: int | None,
    new_price: int,
    reason: Literal["initial", "manual_update", "restock", "ai_restock"],
    changed_by: str,
    effective_unit_cost: int | None = None,
    stock_movement_id: UUID | None = None,
    note: str | None = None,
) -> dict[str, Any]:
    return connection.execute(
        """
        insert into public.product_price_history (
          business_id, product_id, price_type, old_price, new_price,
          effective_unit_cost, reason, stock_movement_id, note, changed_by
        )
        values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
        returning id, product_id, price_type, old_price, new_price,
                  effective_unit_cost, reason, stock_movement_id, note, created_at
        """,
        (
            business_id,
            product_id,
            price_type,
            old_price,
            new_price,
            effective_unit_cost,
            reason,
            stock_movement_id,
            note,
            changed_by,
        ),
    ).fetchone()


def list_products(
    connection,
    business_id: UUID,
    user_id: str,
    *,
    search: str | None = None,
    category: str | None = None,
    low_stock_only: bool = False,
    include_inactive: bool = False,
) -> list[ProductOut]:
    ensure_business(connection, business_id, user_id)
    clauses = ["business_id = %s"]
    params: list[Any] = [business_id]
    if not include_inactive:
        clauses.append("is_active = true")
    if search and search.strip():
        clauses.append("(name ilike %s or coalesce(category, '') ilike %s)")
        pattern = f"%{search.strip()}%"
        params.extend([pattern, pattern])
    if category and category.strip():
        clauses.append("lower(btrim(coalesce(category, ''))) = lower(btrim(%s))")
        params.append(category.strip())
    if low_stock_only:
        clauses.append("quantity <= low_stock_threshold")

    where_sql = " and ".join(clauses)
    rows = connection.execute(
        f"select {_PRODUCT_SELECT} from public.products where {where_sql} order by name",
        params,
    ).fetchall()
    return [_serialize_product(row) for row in rows]


def get_product_meta(connection, business_id: UUID, user_id: str) -> dict[str, Any]:
    ensure_business(connection, business_id, user_id)
    cat_rows = connection.execute(
        """
        select distinct btrim(category) as category
        from public.products
        where business_id = %s and is_active = true and category is not null and btrim(category) <> ''
        order by 1
        """,
        (business_id,),
    ).fetchall()
    unit_rows = connection.execute(
        """
        select distinct unit, allow_decimal_quantity
        from public.products
        where business_id = %s and is_active = true
        order by unit
        """,
        (business_id,),
    ).fetchall()
    return {
        "standard_units": STANDARD_UNITS,
        "used_categories": [row["category"] for row in cat_rows],
        "used_units": [
            {"unit": row["unit"], "allow_decimal_quantity": bool(row["allow_decimal_quantity"])}
            for row in unit_rows
        ],
    }


def _find_active_duplicate(connection, business_id: UUID, name: str, unit: str, exclude_id: UUID | None = None):
    if exclude_id is not None:
        return connection.execute(
            """
            select id from public.products
            where business_id = %s and is_active = true
              and lower(btrim(name)) = lower(btrim(%s))
              and lower(btrim(unit)) = lower(btrim(%s))
              and id <> %s
            limit 1
            """,
            (business_id, name, unit, exclude_id),
        ).fetchone()
    return connection.execute(
        """
        select id from public.products
        where business_id = %s and is_active = true
          and lower(btrim(name)) = lower(btrim(%s))
          and lower(btrim(unit)) = lower(btrim(%s))
        limit 1
        """,
        (business_id, name, unit),
    ).fetchone()


def _create_product_row(connection, business_id: UUID, user_id: str, item) -> ProductOut:
    unit, allow_decimal = resolve_unit_and_precision(item.unit, item.allow_decimal_quantity)
    try:
        quantity = validate_quantity_for_unit(
            item.quantity, unit, allow_decimal, field_label="Le stock initial"
        )
        threshold = validate_quantity_for_unit(
            item.low_stock_threshold, unit, allow_decimal, field_label="Le seuil d'alerte"
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    if _find_active_duplicate(connection, business_id, item.name, unit):
        raise HTTPException(
            status_code=409,
            detail=f"Le produit « {item.name} » ({unit}) existe déjà dans ce commerce.",
        )

    row = connection.execute(
        f"""
        insert into public.products (
          business_id, name, category, unit, allow_decimal_quantity,
          purchase_price, sale_price, quantity, low_stock_threshold
        )
        values (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        returning {_PRODUCT_SELECT}
        """,
        (
            business_id,
            item.name,
            item.category,
            unit,
            allow_decimal,
            item.purchase_price,
            item.sale_price,
            quantity,
            threshold,
        ),
    ).fetchone()

    initial_movement_id = None
    if quantity > 0:
        movement = connection.execute(
            """
            insert into public.stock_movements (
              business_id, product_id, movement_type, quantity_delta, unit_cost, note, created_by
            )
            values (%s, %s, 'initial', %s, %s, 'Stock initial', %s)
            returning id
            """,
            (business_id, row["id"], quantity, item.purchase_price, user_id),
        ).fetchone()
        initial_movement_id = movement["id"]

    # Track initial purchase and sale prices in price history
    record_price_history(
        connection,
        business_id=business_id,
        product_id=row["id"],
        price_type="purchase",
        old_price=None,
        new_price=item.purchase_price,
        effective_unit_cost=item.purchase_price,
        reason="initial",
        stock_movement_id=initial_movement_id,
        note="Prix d'achat initial",
        changed_by=user_id,
    )
    record_price_history(
        connection,
        business_id=business_id,
        product_id=row["id"],
        price_type="sale",
        old_price=None,
        new_price=item.sale_price,
        reason="initial",
        note="Prix de vente initial",
        changed_by=user_id,
    )
    return _serialize_product(row)


def create_product(connection, user_id: str, payload: ProductCreate) -> ProductOut:
    ensure_business(connection, payload.business_id, user_id)
    return _create_product_row(connection, payload.business_id, user_id, payload)


def bulk_create_products(connection, user_id: str, payload: ProductBulkCreate) -> dict[str, Any]:
    ensure_business(connection, payload.business_id, user_id)
    created: list[ProductOut] = []
    skipped: list[dict[str, str]] = []
    seen_keys: set[tuple[str, str]] = set()

    for item in payload.items:
        unit, _ = resolve_unit_and_precision(item.unit, item.allow_decimal_quantity)
        key = (item.name.casefold(), unit.casefold())
        if key in seen_keys:
            if payload.skip_duplicates:
                skipped.append({"name": item.name, "unit": unit, "reason": "Doublon dans le lot"})
                continue
            raise HTTPException(
                status_code=409,
                detail=f"Doublon dans le lot pour « {item.name} » ({unit}).",
            )
        seen_keys.add(key)

        if payload.skip_duplicates and _find_active_duplicate(connection, payload.business_id, item.name, unit):
            skipped.append({"name": item.name, "unit": unit, "reason": "Existe déjà"})
            continue

        created.append(_create_product_row(connection, payload.business_id, user_id, item))

    return {
        "created_count": len(created),
        "skipped_count": len(skipped),
        "created": created,
        "skipped": skipped,
    }


def update_product(connection, product_id: UUID, user_id: str, payload: ProductUpdate) -> ProductOut:
    current = connection.execute(
        f"""
        select p.id, p.business_id, p.name, p.category, p.unit, p.allow_decimal_quantity,
               p.purchase_price, p.sale_price, p.quantity, p.low_stock_threshold,
               p.is_active, p.created_at
        from public.products p
        join public.businesses b on b.id = p.business_id
        where p.id = %s and b.owner_id = %s
        for update
        """,
        (product_id, user_id),
    ).fetchone()
    if not current:
        raise HTTPException(status_code=404, detail="Produit introuvable")

    fields = payload.model_dump(exclude_unset=True)
    price_change_note = fields.pop("price_change_note", None)
    if not fields:
        raise HTTPException(status_code=400, detail="Aucun champ à modifier")

    target_unit = current["unit"]
    target_allow_decimal = bool(current.get("allow_decimal_quantity", False))
    if "unit" in fields or "allow_decimal_quantity" in fields:
        raw_unit = fields.get("unit", current["unit"])
        explicit_dec = fields.get("allow_decimal_quantity")
        target_unit, target_allow_decimal = resolve_unit_and_precision(
            raw_unit,
            explicit_dec if "allow_decimal_quantity" in fields else None,
        )
        fields["unit"] = target_unit
        fields["allow_decimal_quantity"] = target_allow_decimal

    if "low_stock_threshold" in fields and fields["low_stock_threshold"] is not None:
        try:
            fields["low_stock_threshold"] = validate_quantity_for_unit(
                fields["low_stock_threshold"],
                target_unit,
                target_allow_decimal,
                field_label="Le seuil d'alerte",
            )
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

    target_name = fields.get("name", current["name"])
    if ("name" in fields or "unit" in fields) and current["is_active"]:
        if _find_active_duplicate(connection, current["business_id"], target_name, target_unit, exclude_id=product_id):
            raise HTTPException(
                status_code=409,
                detail=f"Un autre produit actif nommé « {target_name} » ({target_unit}) existe déjà.",
            )

    assignments = ", ".join(f"{key} = %s" for key in fields)
    values = list(fields.values()) + [product_id]
    updated = connection.execute(
        f"update public.products set {assignments}, updated_at = now() where id = %s returning {_PRODUCT_SELECT}",
        values,
    ).fetchone()

    old_purchase = to_xaf_int(current["purchase_price"]) or 0
    new_purchase = to_xaf_int(updated["purchase_price"]) or 0
    if "purchase_price" in fields and new_purchase != old_purchase:
        record_price_history(
            connection,
            business_id=current["business_id"],
            product_id=product_id,
            price_type="purchase",
            old_price=old_purchase,
            new_price=new_purchase,
            effective_unit_cost=new_purchase,
            reason="manual_update",
            note=price_change_note or "Modification manuelle du prix d'achat",
            changed_by=user_id,
        )

    old_sale = to_xaf_int(current["sale_price"]) or 0
    new_sale = to_xaf_int(updated["sale_price"]) or 0
    if "sale_price" in fields and new_sale != old_sale:
        record_price_history(
            connection,
            business_id=current["business_id"],
            product_id=product_id,
            price_type="sale",
            old_price=old_sale,
            new_price=new_sale,
            reason="manual_update",
            note=price_change_note or "Modification manuelle du prix de vente",
            changed_by=user_id,
        )

    return _serialize_product(updated)


def set_product_active_state(connection, product_id: UUID, user_id: str, *, active: bool) -> None:
    row = connection.execute(
        """
        update public.products p
        set is_active = %s, updated_at = now()
        from public.businesses b
        where p.id = %s and p.business_id = b.id and b.owner_id = %s
        returning p.id
        """,
        (active, product_id, user_id),
    ).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Produit introuvable")


def _serialize_price_history_row(row: dict[str, Any]) -> PriceHistoryEntry:
    old_p = to_xaf_int(row["old_price"])
    new_p = to_xaf_int(row["new_price"]) or 0
    eff = to_xaf_int(row["effective_unit_cost"])
    delta = (new_p - old_p) if old_p is not None else None
    delta_pct = round(((new_p - old_p) / old_p) * 100, 2) if (old_p is not None and old_p > 0) else None
    return PriceHistoryEntry(
        id=row["id"],
        product_id=row["product_id"],
        price_type=row["price_type"],
        old_price=old_p,
        new_price=new_p,
        effective_unit_cost=eff,
        delta=delta,
        delta_percent=delta_pct,
        reason=row["reason"],
        stock_movement_id=row["stock_movement_id"],
        note=row["note"],
        created_at=row["created_at"],
    )


def get_product_price_history(
    connection,
    product_id: UUID,
    user_id: str,
    *,
    price_type: Literal["purchase", "sale"] = "purchase",
    start=None,
    end=None,
) -> dict[str, Any]:
    product = connection.execute(
        """
        select p.id, p.business_id, p.name, p.unit, p.purchase_price, p.sale_price
        from public.products p
        join public.businesses b on b.id = p.business_id
        where p.id = %s and b.owner_id = %s
        """,
        (product_id, user_id),
    ).fetchone()
    if not product:
        raise HTTPException(status_code=404, detail="Produit introuvable")

    clauses = ["product_id = %s", "price_type = %s"]
    params: list[Any] = [product_id, price_type]
    if start is not None:
        clauses.append("created_at >= %s")
        params.append(start)
    if end is not None:
        clauses.append("created_at < %s")
        params.append(end)

    rows = connection.execute(
        f"""
        select id, product_id, price_type, old_price, new_price,
               effective_unit_cost, reason, stock_movement_id, note, created_at
        from public.product_price_history
        where {" and ".join(clauses)}
        order by created_at asc, case when reason = 'initial' then 0 else 1 end asc, id asc
        """,
        params,
    ).fetchall()

    entries = [_serialize_price_history_row(row) for row in rows]
    ref_values = [entry.new_price for entry in entries]
    supplier_values = [
        entry.effective_unit_cost if entry.effective_unit_cost is not None else entry.new_price
        for entry in entries
    ]
    current_price = to_xaf_int(product["purchase_price"] if price_type == "purchase" else product["sale_price"]) or 0

    first_ref = ref_values[0] if ref_values else current_price
    last_ref = ref_values[-1] if ref_values else current_price
    total_change = (last_ref - first_ref) if len(ref_values) >= 2 else None
    total_change_pct = (
        round((total_change / first_ref) * 100, 2)
        if (total_change is not None and first_ref > 0)
        else None
    )

    supplier_change: int | None = None
    supplier_change_pct: float | None = None
    if price_type == "purchase" and len(supplier_values) >= 2:
        supplier_change = supplier_values[-1] - supplier_values[0]
        if supplier_values[0] > 0:
            supplier_change_pct = round((supplier_change / supplier_values[0]) * 100, 2)

    all_values = supplier_values if price_type == "purchase" else ref_values
    trend_diff = supplier_change if (price_type == "purchase" and supplier_change is not None) else total_change

    summary: dict[str, Any] = {
        "current_price": current_price,
        "entries_count": len(entries),
        "first_price": first_ref,
        "last_price": last_ref,
        "total_change": total_change,
        "total_change_percent": total_change_pct,
        "first_supplier_cost": supplier_values[0] if (price_type == "purchase" and supplier_values) else None,
        "last_supplier_cost": supplier_values[-1] if (price_type == "purchase" and supplier_values) else None,
        "supplier_change": supplier_change,
        "supplier_change_percent": supplier_change_pct,
        "min_price": min(all_values) if all_values else current_price,
        "max_price": max(all_values) if all_values else current_price,
        "average_price": round(sum(all_values) / len(all_values)) if all_values else current_price,
        "trend": (
            "up" if (trend_diff is not None and trend_diff > 0)
            else ("down" if (trend_diff is not None and trend_diff < 0) else "stable")
        ),
    }

    return {
        "product_id": product["id"],
        "product_name": product["name"],
        "unit": product["unit"],
        "price_type": price_type,
        "currency": "XAF",
        "summary": summary,
        "history": [entry.model_dump(mode="json") for entry in entries],
    }
