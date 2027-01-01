from fastapi import APIRouter, Depends

from ..auth import CurrentUser, get_current_user
from ..db import get_connection
from ..schemas import ProfileOut, ProfileUpdate
from ..services import businesses as biz_service

router = APIRouter(prefix="/profile", tags=["profile"])


@router.get("", response_model=ProfileOut)
def get_profile(user: CurrentUser = Depends(get_current_user)) -> ProfileOut:
    with get_connection() as connection:
        return biz_service.get_profile(connection, user)


@router.patch("", response_model=ProfileOut)
def update_profile(payload: ProfileUpdate, user: CurrentUser = Depends(get_current_user)) -> ProfileOut:
    with get_connection() as connection:
        return biz_service.update_profile(connection, user, payload)
