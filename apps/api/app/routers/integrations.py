from __future__ import annotations

from fastapi import APIRouter, Depends

from app.models import User
from app.schemas import IntegrationStatusResponse
from app.security import get_current_user
from app.services.integrations import get_integration_statuses

router = APIRouter(prefix="/api/v1/integrations", tags=["integrations"])


@router.get("", response_model=list[IntegrationStatusResponse])
def list_integrations(
    _current_user: User = Depends(get_current_user),
) -> list[IntegrationStatusResponse]:
    return get_integration_statuses()
