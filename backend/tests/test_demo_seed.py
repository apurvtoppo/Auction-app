"""The dress-rehearsal seed: known logins, 10 players, 3 owned teams, ready to start."""

from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.models.user import Role
from app.repositories.auction_repository import AuctionRepository
from app.services.demo_seed_service import DEMO_AUCTION_NAME, DEMO_USERS, DemoSeedService
from tests.conftest import auth_header, login


def test_seed_creates_a_ready_demo_auction(client: TestClient, db: Session, admin) -> None:
    result = DemoSeedService(db).run()
    assert result.created
    for user in DEMO_USERS:
        assert login(client, user.username, user.pin).status_code == 200

    headers = auth_header(client, "admin", "1234")
    setup = client.get(f"/api/v1/auctions/{result.auction.id}/setup", headers=headers).json()
    assert setup["ready"], setup["checks"]
    assert setup["player_count"] == 30
    assert [t["owner_name"] for t in setup["teams"]] == [
        "Bina (Bidder)",
        "Chetan (Bidder)",
        "Divya (Bidder)",
    ]
    assert setup["checks"] == []
    start = client.post(f"/api/v1/auctions/{result.auction.id}/live/start-auction", headers=headers)
    assert start.status_code == 200, start.text


def test_rerun_keeps_the_auction_and_reset_rebuilds_it(db: Session, admin) -> None:
    first = DemoSeedService(db).run()
    again = DemoSeedService(db).run()
    assert not again.created and again.auction.id == first.auction.id
    rebuilt = DemoSeedService(db).run(reset=True)
    assert rebuilt.created
    assert len(AuctionRepository(db).find_by_name(DEMO_AUCTION_NAME)) == 1
    assert len(rebuilt.auction.lots) == 30


def test_rerun_puts_back_pins_and_roles(client: TestClient, db: Session, users, admin) -> None:
    users.create_user("bidder1", "Someone", "9999", [Role.SPECTATOR])
    DemoSeedService(db).run()
    assert login(client, "bidder1", "3331").status_code == 200
    assert login(client, "bidder1", "9999").status_code == 401
    me = client.get("/api/v1/auth/me", headers=auth_header(client, "bidder1", "3331")).json()
    assert me["roles"] == ["bidder"]
