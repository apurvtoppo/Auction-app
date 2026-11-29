"""Player photos and team logos.

The admin adds a photo to any player and a logo to any team. A bidder (the team owner) adds
a logo to their own team. Every picture goes through image_service.convert_image, so any
format and any size works. Replacing or removing a picture deletes the old one.
"""

from app.models.appearance import StoredImage
from app.models.auction import Lot, Team
from app.models.user import User
from app.repositories.auction_repository import AuctionRepository, LotRepository, TeamRepository
from app.repositories.image_repository import ImageRepository
from app.services.errors import NotFoundError
from app.services.image_service import LOGO_SIDE, PHOTO_SIDE, convert_image


class MediaService:
    def __init__(
        self,
        auctions: AuctionRepository,
        lots: LotRepository,
        teams: TeamRepository,
        images: ImageRepository,
    ) -> None:
        self.auctions = auctions
        self.lots = lots
        self.teams = teams
        self.images = images

    # ----- player photos (admin) -----

    def set_player_photo(self, auction_id: int, player_id: int, data: bytes | None) -> Lot:
        """Store a new photo for the player (or remove it with `data=None`)."""
        lot = self._lot(auction_id, player_id)
        old = lot.photo_image_id
        lot.photo_image_id = self._store(data, PHOTO_SIDE)
        self.images.delete_ids([old])
        self.images.commit()
        return lot

    # ----- team logos (admin, or the team's own bidder) -----

    def set_team_logo(self, auction_id: int, team_id: int, data: bytes | None) -> Team:
        team = self.teams.get(team_id)
        if team is None or team.auction_id != auction_id:
            raise NotFoundError("Team not found.")
        return self._set_logo(team, data)

    def set_own_team_logo(self, user: User, team_id: int, data: bytes | None) -> Team:
        team = self.teams.get(team_id)
        if team is None or team.owner_user_id != user.id:
            raise NotFoundError("You don't own that team.")
        return self._set_logo(team, data)

    def image(self, image_id: int) -> StoredImage:
        image = self.images.get(image_id)
        if image is None:
            raise NotFoundError("Picture not found.")
        return image

    # ----- helpers -----

    def _set_logo(self, team: Team, data: bytes | None) -> Team:
        old = team.logo_image_id
        team.logo_image_id = self._store(data, LOGO_SIDE)
        self.images.delete_ids([old])
        self.images.commit()
        return team

    def _store(self, data: bytes | None, max_side: int) -> int | None:
        if data is None:
            return None
        return self.images.add(convert_image(data, max_side)).id

    def _lot(self, auction_id: int, player_id: int) -> Lot:
        lot = self.lots.get(player_id)
        if lot is None or lot.auction_id != auction_id:
            raise NotFoundError("Player not found.")
        return lot
