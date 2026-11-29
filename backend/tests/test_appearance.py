"""Background pictures: football built-ins, admin uploads, and who can change them."""

import pytest
from fastapi.testclient import TestClient

from app.models.user import Role
from app.services.appearance_service import MAX_IMAGE_BYTES, sniff_image_type
from tests.conftest import auth_header

API = "/api/v1/appearance"
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 64
JPEG = b"\xff\xd8\xff\xe0" + b"\x00" * 64
WEBP = b"RIFF\x00\x00\x00\x00WEBPVP8 " + b"\x00" * 64


@pytest.fixture()
def headers(client: TestClient, admin) -> dict[str, str]:
    return auth_header(client, "admin", "1234")


def upload(client, headers, data: bytes, name: str = "../../evil.png", label: str = "Our ground"):
    files = {"file": (name, data, "image/png")}
    return client.post(f"{API}/backgrounds", headers=headers, files=files, data={"label": label})


def test_default_is_a_football_picture_for_everyone(client: TestClient) -> None:
    res = client.get(API)  # no login needed: the login page shows it too
    assert res.status_code == 200
    assert res.json()["background"] == {
        "key": "builtin:stadium-night",
        "label": "Stadium at night",
        "url": "/backgrounds/stadium-night.svg",
        "builtin": True,
    }


def test_admin_lists_and_chooses_builtins(client: TestClient, headers) -> None:
    listing = client.get(f"{API}/backgrounds", headers=headers).json()
    keys = [c["key"] for c in listing["choices"]]
    assert keys == [
        "builtin:stadium-night",
        "builtin:pitch-stripes",
        "builtin:match-ball",
        "builtin:goal-net",
    ]
    assert listing["active_key"] == "builtin:stadium-night"
    res = client.put(f"{API}/background", headers=headers, json={"key": "builtin:goal-net"})
    assert res.json()["background"]["url"] == "/backgrounds/goal-net.svg"
    assert client.get(API).json()["background"]["key"] == "builtin:goal-net"
    off = client.put(f"{API}/background", headers=headers, json={"key": "none"})
    assert off.json() == {"background": None}
    bad = client.put(f"{API}/background", headers=headers, json={"key": "builtin:../../x"})
    assert bad.status_code == 404


def test_admin_uploads_picture_and_it_becomes_active(client: TestClient, headers) -> None:
    res = upload(client, headers, PNG)
    assert res.status_code == 201, res.text
    body = res.json()
    assert body["label"] == "Our ground" and body["builtin"] is False
    assert client.get(API).json()["background"]["key"] == body["key"]
    image = client.get(body["url"])  # served without login, with its sniffed type
    assert image.status_code == 200
    assert image.content == PNG
    assert image.headers["content-type"] == "image/png"
    assert image.headers["x-content-type-options"] == "nosniff"


@pytest.mark.parametrize(
    ("data", "status"),
    [
        (b"<svg xmlns='http://www.w3.org/2000/svg'><script>alert(1)</script></svg>", 415),
        (b"GIF89a" + b"\x00" * 10, 415),
        (b"", 400),
        (b"\x89PNG\r\n\x1a\n" + b"\x00" * MAX_IMAGE_BYTES, 413),
    ],
)
def test_bad_uploads_are_refused(client: TestClient, headers, data: bytes, status: int) -> None:
    assert upload(client, headers, data, name="pic.png").status_code == status


def test_deleting_the_active_upload_restores_default(client: TestClient, headers) -> None:
    first = upload(client, headers, JPEG).json()
    second = upload(client, headers, WEBP).json()
    image_id = second["key"].split(":")[1]
    assert client.delete(f"{API}/backgrounds/{image_id}", headers=headers).status_code == 204
    assert client.get(API).json()["background"]["key"] == "builtin:stadium-night"
    assert client.get(second["url"]).status_code == 404
    third = upload(client, headers, PNG).json()
    assert third["key"] != second["key"]  # ids are never reused
    assert first["key"] in [
        c["key"] for c in client.get(f"{API}/backgrounds", headers=headers).json()["choices"]
    ]


def test_only_admin_changes_backgrounds(client: TestClient, users) -> None:
    users.create_user("bid", "Bidder", "3333", [Role.BIDDER])
    h = auth_header(client, "bid", "3333")
    assert client.get(f"{API}/backgrounds", headers=h).status_code == 403
    assert client.put(f"{API}/background", headers=h, json={"key": "none"}).status_code == 403
    assert upload(client, h, PNG).status_code == 403
    assert upload(client, {}, PNG).status_code == 401


def test_sniff_image_type() -> None:
    assert sniff_image_type(PNG) == "image/png"
    assert sniff_image_type(JPEG) == "image/jpeg"
    assert sniff_image_type(WEBP) == "image/webp"
    assert sniff_image_type(b"<svg") is None
