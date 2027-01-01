from uuid import UUID

from fastapi import APIRouter, Depends

from ..auth import CurrentUser, get_current_user
from ..db import get_connection
from ..schemas import BusinessCreate, BusinessOut, BusinessUpdate
from ..services import businesses as biz_service

router = APIRouter(prefix="/businesses", tags=["businesses"])


@router.get("", response_model=list[BusinessOut])
def list_businesses(user: CurrentUser = Depends(get_current_user)) -> list[BusinessOut]:
    with get_connection() as connection:
        return biz_service.list_businesses(connection, user.id)


@router.post("", response_model=BusinessOut, status_code=201)
def create_business(payload: BusinessCreate, user: CurrentUser = Depends(get_current_user)) -> BusinessOut:
    with get_connection() as connection:
        return biz_service.create_business(connection, user.id, payload)


@router.patch("/{business_id}", response_model=BusinessOut)
def update_business(
    business_id: UUID,
    payload: BusinessUpdate,
    user: CurrentUser = Depends(get_current_user),
) -> BusinessOut:
    with get_connection() as connection:
        return biz_service.update_business(connection, business_id, user.id, payload)
