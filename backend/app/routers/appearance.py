"""Background picture endpoints. Reading is public (the login page shows it too);
changing it is admin-only."""

from fastapi import APIRouter, Depends, File, Form, Response, UploadFile, status
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import require_role
from app.models.user import Role
from app.repositories.appearance_repository import AppearanceRepository
from app.schemas.appearance import (
    AppearanceOut,
    BackgroundChoices,
    BackgroundChoose,
    BackgroundOut,
)
from app.services.appearance_service import NO_BACKGROUND, AppearanceService
from app.services.image_service import MAX_UPLOAD_BYTES
from app.services.import_parser import read_limited

router = APIRouter(prefix="/appearance", tags=["appearance"])
_admin = [Depends(require_role(Role.ADMIN))]


def _service(db: Session = Depends(get_db)) -> AppearanceService:
    return AppearanceService(AppearanceRepository(db))


def _out(svc: AppearanceService) -> AppearanceOut:
    current = svc.current()
    return AppearanceOut(background=BackgroundOut.model_validate(current) if current else None)


@router.get("", response_model=AppearanceOut)
def get_appearance(svc: AppearanceService = Depends(_service)) -> AppearanceOut:
    return _out(svc)


@router.get("/backgrounds", response_model=BackgroundChoices, dependencies=_admin)
def list_backgrounds(svc: AppearanceService = Depends(_service)) -> BackgroundChoices:
    current = svc.current()
    return BackgroundChoices(
        active_key=current.key if current else NO_BACKGROUND,
        choices=[BackgroundOut.model_validate(c) for c in svc.choices()],
        max_upload_mb=MAX_UPLOAD_BYTES // (1024 * 1024),
    )


@router.put("/background", response_model=AppearanceOut, dependencies=_admin)
def choose_background(
    body: BackgroundChoose, svc: AppearanceService = Depends(_service)
) -> AppearanceOut:
    svc.choose(body.key)
    return _out(svc)


@router.post(
    "/backgrounds",
    response_model=BackgroundOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=_admin,
)
def upload_background(
    file: UploadFile = File(...),
    label: str = Form(default="", max_length=80),
    svc: AppearanceService = Depends(_service),
) -> BackgroundOut:
    """Upload any picture (converted to WebP, up to 50 MB) and make it the background."""
    data = read_limited(file.file, MAX_UPLOAD_BYTES)
    return BackgroundOut.model_validate(svc.upload(data, label))


@router.delete(
    "/backgrounds/{image_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=_admin
)
def delete_background(image_id: int, svc: AppearanceService = Depends(_service)) -> Response:
    svc.delete(image_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/backgrounds/{image_id}/image")
def background_image(image_id: int, svc: AppearanceService = Depends(_service)) -> Response:
    """The picture's bytes. Ids never get reused for other pictures, so it caches well."""
    image = svc.image(image_id)
    return Response(
        content=image.data,
        media_type=image.content_type,
        headers={
            "Cache-Control": "public, max-age=86400",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": "inline",
        },
    )
