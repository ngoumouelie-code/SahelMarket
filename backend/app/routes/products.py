from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException

from ..auth import CurrentUser, get_current_user
from ..db import get_connection
from ..schemas import ProductCreate, ProductOut, ProductUpdate

router = APIRouter(prefix="/products", tags=["products"])


def ensure_business(connection, business_id: UUID, user_id: str) -> None:
    if not connection.execute("select 1 from public.businesses where id = %s and owner_id = %s", (business_id, user_id)).fetchone():
        raise HTTPException(status_code=404, detail="Commerce introuvable")


@router.get("", response_model=list[ProductOut])
def list_products(business_id: UUID, user: CurrentUser = Depends(get_current_user)) -> list[ProductOut]:
    with get_connection() as connection:
        ensure_business(connection, business_id, user.id)
        rows = connection.execute("select id, business_id, name, category, unit, purchase_price, sale_price, quantity, low_stock_threshold, is_active, created_at from public.products where business_id = %s and is_active = true order by name", (business_id,)).fetchall()
    return [ProductOut(**row) for row in rows]


@router.post("", response_model=ProductOut, status_code=201)
def create_product(payload: ProductCreate, user: CurrentUser = Depends(get_current_user)) -> ProductOut:
    with get_connection() as connection:
        ensure_business(connection, payload.business_id, user.id)
        row = connection.execute("insert into public.products (business_id, name, category, unit, purchase_price, sale_price, quantity, low_stock_threshold) values (%s,%s,%s,%s,%s,%s,%s,%s) returning id, business_id, name, category, unit, purchase_price, sale_price, quantity, low_stock_threshold, is_active, created_at", (payload.business_id, payload.name.strip(), payload.category, payload.unit.strip(), payload.purchase_price, payload.sale_price, payload.quantity, payload.low_stock_threshold)).fetchone()
    return ProductOut(**row)


@router.patch("/{product_id}", response_model=ProductOut)
def update_product(product_id: UUID, payload: ProductUpdate, user: CurrentUser = Depends(get_current_user)) -> ProductOut:
    fields = payload.model_dump(exclude_unset=True)
    if not fields:
        raise HTTPException(status_code=400, detail="Aucun champ à modifier")
    fields = {key: value.strip() if isinstance(value, str) else value for key, value in fields.items()}
    assignments = ", ".join(f"{key} = %s" for key in fields)
    values = list(fields.values()) + [product_id, user.id]
    with get_connection() as connection:
        row = connection.execute(f"update public.products p set {assignments}, updated_at = now() from public.businesses b where p.id = %s and p.business_id = b.id and b.owner_id = %s returning p.id, p.business_id, p.name, p.category, p.unit, p.purchase_price, p.sale_price, p.quantity, p.low_stock_threshold, p.is_active, p.created_at", values).fetchone()
    if not row:
        raise HTTPException(status_code=404, detail="Produit introuvable")
    return ProductOut(**row)


@router.post("/{product_id}/deactivate", status_code=204)
def deactivate_product(product_id: UUID, user: CurrentUser = Depends(get_current_user)) -> None:
    with get_connection() as connection:
        connection.execute("update public.products p set is_active = false, updated_at = now() from public.businesses b where p.id = %s and p.business_id = b.id and b.owner_id = %s", (product_id, user.id))

