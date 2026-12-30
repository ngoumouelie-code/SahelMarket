from decimal import Decimal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException

from ..auth import CurrentUser, get_current_user
from ..db import get_connection
from ..schemas import ExpenseCreate, SaleCreate, StockEntryCreate
from .products import ensure_business

router = APIRouter(prefix="/operations", tags=["operations"])


@router.post("/stock", status_code=201)
def add_stock(payload: StockEntryCreate, user: CurrentUser = Depends(get_current_user)) -> dict[str, str | UUID]:
    with get_connection() as connection:
        ensure_business(connection, payload.business_id, user.id)
        product = connection.execute("select id from public.products where id = %s and business_id = %s and is_active for update", (payload.product_id, payload.business_id)).fetchone()
        if not product:
            raise HTTPException(status_code=404, detail="Produit introuvable ou inactif")
        connection.execute("update public.products set quantity = quantity + %s, purchase_price = coalesce(%s, purchase_price), updated_at = now() where id = %s", (payload.quantity, payload.unit_cost, payload.product_id))
        movement = connection.execute("insert into public.stock_movements (business_id, product_id, movement_type, quantity_delta, unit_cost, note, created_by) values (%s,%s,'purchase',%s,%s,%s,%s) returning id", (payload.business_id, payload.product_id, payload.quantity, payload.unit_cost, payload.note, user.id)).fetchone()
    return {"id": movement["id"], "status": "created"}


@router.post("/sales", status_code=201)
def record_sale(payload: SaleCreate, user: CurrentUser = Depends(get_current_user)) -> dict[str, str | UUID | Decimal]:
    with get_connection() as connection:
        ensure_business(connection, payload.business_id, user.id)
        sale = connection.execute("insert into public.sales (business_id, sold_at, created_by) values (%s, coalesce(%s, now()), %s) returning id", (payload.business_id, payload.sold_at, user.id)).fetchone()
        total = Decimal("0"); cost = Decimal("0")
        for item in payload.items:
            product = connection.execute("select id, name, quantity, sale_price, purchase_price from public.products where id = %s and business_id = %s and is_active for update", (item.product_id, payload.business_id)).fetchone()
            if not product:
                raise HTTPException(status_code=404, detail="Produit introuvable ou inactif")
            if product["quantity"] < item.quantity:
                raise HTTPException(status_code=409, detail=f"Stock insuffisant pour {product['name']}")
            connection.execute("insert into public.sale_items (sale_id, product_id, quantity, unit_sale_price, unit_cost_price) values (%s,%s,%s,%s,%s)", (sale["id"], item.product_id, item.quantity, product["sale_price"], product["purchase_price"]))
            connection.execute("update public.products set quantity = quantity - %s, updated_at = now() where id = %s", (item.quantity, item.product_id))
            connection.execute("insert into public.stock_movements (business_id, product_id, movement_type, quantity_delta, unit_cost, reference_id, created_by) values (%s,%s,'sale',%s,%s,%s,%s)", (payload.business_id, item.product_id, -item.quantity, product["purchase_price"], sale["id"], user.id))
            total += item.quantity * product["sale_price"]; cost += item.quantity * product["purchase_price"]
        connection.execute("update public.sales set total_amount = %s, total_cost = %s where id = %s", (total, cost, sale["id"]))
    return {"id": sale["id"], "status": "created", "total_amount": total}


@router.post("/expenses", status_code=201)
def create_expense(payload: ExpenseCreate, user: CurrentUser = Depends(get_current_user)) -> dict[str, str | UUID]:
    with get_connection() as connection:
        ensure_business(connection, payload.business_id, user.id)
        row = connection.execute("insert into public.expenses (business_id, category, amount, description, occurred_at, created_by) values (%s,%s,%s,%s,coalesce(%s, now()),%s) returning id", (payload.business_id, payload.category, payload.amount, payload.description, payload.occurred_at, user.id)).fetchone()
    return {"id": row["id"], "status": "created"}

