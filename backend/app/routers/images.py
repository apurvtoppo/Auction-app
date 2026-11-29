"""Serve stored player photos and team logos. Public, like the background picture: ids are
never reused, so responses can be cached for a long time."""

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from app.core.db import get_db
from app.repositories.auction_repository import AuctionRepository, LotRepository, TeamRepository
from app.repositories.image_repository import ImageRepository
from app.services.media_service import MediaService

router = APIRouter(prefix="/images", tags=["images"])


def media_service(db: Session = Depends(get_db)) -> MediaService:
    return MediaService(
        AuctionRepository(db), LotRepository(db), TeamRepository(db), ImageRepository(db)
    )


@router.get("/{image_id}")
def get_image(image_id: int, svc: MediaService = Depends(media_service)) -> Response:
    image = svc.image(image_id)
    return Response(
        content=image.data,
        media_type=image.content_type,
        headers={
            "Cache-Control": "public, max-age=31536000, immutable",
            "X-Content-Type-Options": "nosniff",
            "Content-Disposition": "inline",
        },
    )
