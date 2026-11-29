"""Player photos and team logos (SPEC.md section 4.9): any format, any size, who may upload."""

import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import StoredImage
from app.models.user import Role
from app.services.errors import PayloadTooLargeError, UnsupportedFileError
from app.services.image_service import convert_image
from tests.conftest import auth_header
from tests.pictures import picture, size_of

API = "/api/v1"


@pytest.fixture()
def headers(client: TestClient, admin) -> dict[str, str]:
    return auth_header(client, "admin", "1234")


@pytest.fixture()
def auction_id(client: TestClient, headers) -> int:
    return client.post(f"{API}/auctions", headers=headers, json={"name": "Cup"}).json()["id"]


@pytest.fixture()
def player_id(client: TestClient, headers, auction_id) -> int:
    body = {"name": "Kiran", "base_points": 50}
    return client.post(f"{API}/auctions/{auction_id}/players", headers=headers, json=body).json()[
        "id"
    ]


def put_file(client, url, headers, data: bytes, name: str = "../../x.jpg"):
    return client.put(
        url, headers=headers, files={"file": (name, data, "application/octet-stream")}
    )


def stored(db: Session) -> int:
    return int(db.scalar(select(func.count()).select_from(StoredImage)) or 0)


# ---------- conversion ----------


@pytest.mark.parametrize("fmt", ["JPEG", "PNG", "GIF", "WEBP", "BMP", "TIFF", "HEIF", "ICO"])
def test_every_common_format_converts_to_webp(fmt: str) -> None:
    out = convert_image(picture(fmt), 1000)
    assert out.content_type == "image/webp" and out.data[8:12] == b"WEBP"


def test_huge_pictures_shrink_and_keep_their_shape() -> None:
    out = convert_image(picture("JPEG", size=(8000, 2000)), 1000)
    assert (out.width, out.height) == (1000, 250)
    assert size_of(out.data) == (1000, 250)


def test_transparent_logo_keeps_transparency() -> None:
    out = convert_image(picture("PNG", mode="RGBA"), 512)

    with Image.open(io.BytesIO(out.data)) as img:
        assert img.mode == "RGBA"


def test_non_pictures_are_refused() -> None:
    with pytest.raises(UnsupportedFileError):
        convert_image(b"<svg><script>alert(1)</script></svg>", 500)
    with pytest.raises(UnsupportedFileError):
        convert_image(b"%PDF-1.4 not a picture", 500)
    with pytest.raises(PayloadTooLargeError):
        convert_image(b"\x00" * (50 * 1024 * 1024 + 1), 500)


# ---------- player photos ----------


def test_admin_adds_replaces_and_removes_player_photo(
    client, headers, auction_id, player_id, db
) -> None:
    url = f"{API}/auctions/{auction_id}/players/{player_id}/photo"
    res = put_file(client, url, headers, picture("JPEG", size=(3000, 4000)))
    assert res.status_code == 200, res.text
    first = res.json()["photo_url"]
    image = client.get(first)  # public, cacheable
    assert image.status_code == 200 and image.headers["content-type"] == "image/webp"
    assert "immutable" in image.headers["cache-control"]
    assert size_of(image.content) == (750, 1000)

    second = put_file(client, url, headers, picture("PNG")).json()["photo_url"]
    assert second != first and client.get(first).status_code == 404  # old one is gone
    assert stored(db) == 1

    players = client.get(f"{API}/auctions/{auction_id}/players", headers=headers).json()
    assert players[0]["photo_url"] == second

    assert client.delete(url, headers=headers).json()["photo_url"] is None
    assert stored(db) == 0


def test_deleting_a_player_deletes_the_photo(client, headers, auction_id, player_id, db) -> None:
    put_file(client, f"{API}/auctions/{auction_id}/players/{player_id}/photo", headers, picture())
    assert stored(db) == 1
    client.delete(f"{API}/auctions/{auction_id}/players/{player_id}", headers=headers)
    assert stored(db) == 0


def test_bad_photo_is_refused_and_nothing_changes(client, headers, auction_id, player_id) -> None:
    url = f"{API}/auctions/{auction_id}/players/{player_id}/photo"
    assert put_file(client, url, headers, b"hello").status_code == 415
    assert put_file(client, url, headers, b"").status_code == 400
    assert (
        put_file(
            client, f"{API}/auctions/{auction_id}/players/999/photo", headers, picture()
        ).status_code
        == 404
    )


def test_only_admin_sets_player_photos(client, users, auction_id, player_id) -> None:
    users.create_user("bid", "Bidder", "3333", [Role.BIDDER])
    h = auth_header(client, "bid", "3333")
    url = f"{API}/auctions/{auction_id}/players/{player_id}/photo"
    assert put_file(client, url, h, picture()).status_code == 403
    assert put_file(client, url, {}, picture()).status_code == 401


# ---------- team logos ----------


def test_admin_and_owner_set_team_logo_others_cannot(
    client, headers, users, auction_id, db
) -> None:
    owner = users.create_user("cap", "Captain", "3331", [Role.BIDDER]).id
    users.create_user("other", "Other", "3332", [Role.BIDDER])
    t = client.post(
        f"{API}/auctions/{auction_id}/teams",
        headers=headers,
        json={"name": "Lions", "owner_user_id": owner},
    ).json()

    admin_url = f"{API}/auctions/{auction_id}/teams/{t['id']}/logo"
    res = put_file(client, admin_url, headers, picture("GIF"))
    assert res.status_code == 200 and res.json()["logo_url"]

    cap = auth_header(client, "cap", "3331")
    own_url = f"{API}/me/teams/{t['id']}/logo"
    res = put_file(client, own_url, cap, picture("HEIF", size=(2000, 2000)))
    assert res.status_code == 200, res.text
    assert size_of(client.get(res.json()["logo_url"]).content) == (512, 512)
    assert stored(db) == 1
    assert (
        client.get(f"{API}/me/teams", headers=cap).json()[0]["logo_url"] == res.json()["logo_url"]
    )

    other = auth_header(client, "other", "3332")
    assert put_file(client, own_url, other, picture()).status_code == 404
    assert client.delete(own_url, headers=other).status_code == 404
    assert put_file(client, admin_url, other, picture()).status_code == 403

    assert client.delete(own_url, headers=cap).json()["logo_url"] is None
    assert stored(db) == 0


def test_deleting_an_auction_deletes_its_pictures(
    client, headers, auction_id, player_id, db
) -> None:
    t = client.post(
        f"{API}/auctions/{auction_id}/teams", headers=headers, json={"name": "Lions"}
    ).json()
    put_file(client, f"{API}/auctions/{auction_id}/teams/{t['id']}/logo", headers, picture())
    put_file(client, f"{API}/auctions/{auction_id}/players/{player_id}/photo", headers, picture())
    assert stored(db) == 2
    assert client.delete(f"{API}/auctions/{auction_id}", headers=headers).status_code == 204
    assert stored(db) == 0
