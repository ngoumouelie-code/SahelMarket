from typing import Any
from uuid import UUID

from fastapi import APIRouter, Depends, Query

from ..ai import service as ai_service
from ..auth import CurrentUser, get_current_user
from ..db import get_connection
from ..schemas import AIConfirmRequest, AIInterpretRequest

router = APIRouter(prefix="/ai", tags=["ai"])


@router.post("/interpret")
def interpret(
    payload: AIInterpretRequest,
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as connection:
        return ai_service.interpret_message(connection, user.id, payload)


@router.post("/confirm")
def confirm(
    payload: AIConfirmRequest,
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as connection:
        return ai_service.confirm_interaction(connection, user.id, payload)


@router.post("/{interaction_id}/cancel")
def cancel(
    interaction_id: UUID,
    user: CurrentUser = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as connection:
        return ai_service.cancel_interaction(connection, interaction_id, user.id)


@router.get("/history")
def history(
    business_id: UUID,
    limit: int = Query(default=30, ge=1, le=100),
    user: CurrentUser = Depends(get_current_user),
) -> list[dict[str, Any]]:
    with get_connection() as connection:
        return ai_service.list_interactions(connection, business_id, user.id, limit=limit)
