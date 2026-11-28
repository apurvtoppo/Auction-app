"""Admin endpoints for the player import wizard. Thin: all rules live in ImportService."""

from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import require_role
from app.models.user import Role, User
from app.repositories.auction_repository import AuctionRepository, LotRepository
from app.schemas.auction import (
    ConfirmRequest,
    ImportPreview,
    ImportResult,
    ValidateRequest,
    ValidationReport,
)
from app.services.import_parser import read_limited
from app.services.import_service import ImportService, build_template
from app.services.import_staging import import_staging

router = APIRouter(tags=["imports"])
_admin = require_role(Role.ADMIN)
XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _service(db: Session = Depends(get_db)) -> ImportService:
    return ImportService(AuctionRepository(db), LotRepository(db), import_staging)


@router.get("/imports/template", dependencies=[Depends(_admin)])
def download_template() -> Response:
    """The template .xlsx with sample players, tiers, base points and captains."""
    return Response(
        content=build_template(),
        media_type=XLSX_TYPE,
        headers={"Content-Disposition": 'attachment; filename="players_template.xlsx"'},
    )


@router.post("/auctions/{auction_id}/imports", response_model=ImportPreview)
def upload(
    auction_id: int,
    file: UploadFile = File(...),
    user: User = Depends(_admin),
    svc: ImportService = Depends(_service),
) -> ImportPreview:
    """Step 1: upload a file and get a preview of the first 20 rows."""
    data = read_limited(file.file)
    return svc.upload(auction_id, user.id, file.filename or "", data)


@router.post("/auctions/{auction_id}/imports/{import_id}/validate", response_model=ValidationReport)
def validate(
    auction_id: int,
    import_id: str,
    body: ValidateRequest,
    user: User = Depends(_admin),
    svc: ImportService = Depends(_service),
) -> ValidationReport:
    """Step 2: apply a column mapping and get the validation report. Saves nothing."""
    return svc.validate(auction_id, user.id, import_id, body.mapping, body.mode)


@router.post("/auctions/{auction_id}/imports/{import_id}/confirm", response_model=ImportResult)
def confirm(
    auction_id: int,
    import_id: str,
    body: ConfirmRequest,
    user: User = Depends(_admin),
    svc: ImportService = Depends(_service),
) -> ImportResult:
    """Step 3: save the valid rows into the auction (append or replace)."""
    return svc.confirm(
        auction_id, user.id, import_id, body.mapping, body.mode, body.keep_duplicate_rows
    )
