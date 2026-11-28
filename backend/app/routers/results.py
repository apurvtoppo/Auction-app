"""Results and export (admin). Thin: the rules live in ResultsService and results_export."""

from typing import Literal

from fastapi import APIRouter, Depends, Query
from fastapi.responses import Response
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.core.deps import require_role
from app.models.user import Role
from app.repositories.auction_repository import AuctionRepository, LotRepository, TeamRepository
from app.repositories.user_repository import UserRepository
from app.schemas.results import AuctionResults
from app.services.results_export import build_csv, build_xlsx, export_filename
from app.services.results_service import ResultsService

router = APIRouter(
    prefix="/auctions/{auction_id}/results",
    tags=["results"],
    dependencies=[Depends(require_role(Role.ADMIN))],
)
XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def _service(db: Session = Depends(get_db)) -> ResultsService:
    return ResultsService(
        AuctionRepository(db), LotRepository(db), TeamRepository(db), UserRepository(db)
    )


@router.get("", response_model=AuctionResults)
def results(auction_id: int, svc: ResultsService = Depends(_service)) -> AuctionResults:
    """Every team's squad with the price paid, the unsold list and totals."""
    return svc.results(auction_id)


@router.get("/export")
def export_results(
    auction_id: int,
    file_format: Literal["xlsx", "csv"] = Query("xlsx", alias="format"),
    svc: ResultsService = Depends(_service),
) -> Response:
    """Download the results as .xlsx (three sheets) or .csv (three sections)."""
    data = svc.results(auction_id)
    if file_format == "csv":
        content, media_type = build_csv(data), "text/csv; charset=utf-8"
    else:
        content, media_type = build_xlsx(data), XLSX_TYPE
    name = export_filename(data, file_format)
    return Response(
        content=content,
        media_type=media_type,
        headers={"Content-Disposition": f'attachment; filename="{name}"'},
    )
