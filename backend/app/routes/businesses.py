from fastapi import APIRouter, Depends, HTTPException

from ..auth import CurrentUser, get_current_user
from ..db import get_connection
from ..schemas import BusinessCreate, BusinessOut

router = APIRouter(prefix="/businesses", tags=["businesses"])


@router.get("", response_model=list[BusinessOut])
def list_businesses(user: CurrentUser = Depends(get_current_user)) -> list[BusinessOut]:
    with get_connection() as connection:
        rows = connection.execute("select id, name, currency, timezone from public.businesses where owner_id = %s order by created_at", (user.id,)).fetchall()
    return [BusinessOut(**row) for row in rows]


@router.post("", response_model=BusinessOut, status_code=201)
def create_business(payload: BusinessCreate, user: CurrentUser = Depends(get_current_user)) -> BusinessOut:
    with get_connection() as connection:
        connection.execute("insert into public.profiles (id) values (%s) on conflict (id) do nothing", (user.id,))
        row = connection.execute("insert into public.businesses (owner_id, name) values (%s, %s) returning id, name, currency, timezone", (user.id, payload.name.strip())).fetchone()
    return BusinessOut(**row)

