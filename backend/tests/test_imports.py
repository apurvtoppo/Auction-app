"""Import wizard (SPEC.md section 5): template, preview, mapping, validation, confirm."""

import io
from typing import Any

import pytest
from fastapi.testclient import TestClient
from openpyxl import Workbook, load_workbook
from sqlalchemy.orm import Session

from app.models.auction import Auction, AuctionStatus, Lot
from app.services import import_parser
from app.services.errors import ServiceError
from app.services.player_rules import name_key, parse_captain, parse_points
from tests.conftest import auth_header

GOOD_MAPPING = {
    "name": "Name",
    "category": "Category",
    "tier": "Tier",
    "base_points": "Base Points",
    "captain": "Captain",
}


def xlsx_bytes(rows: list[list[Any]]) -> bytes:
    workbook = Workbook()
    for row in rows:
        workbook.active.append(row)
    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


@pytest.fixture()
def headers(client: TestClient, admin) -> dict[str, str]:
    return auth_header(client, "admin", "1234")


@pytest.fixture()
def auction_id(client: TestClient, headers: dict[str, str]) -> int:
    res = client.post(
        "/api/v1/auctions",
        headers=headers,
        json={"name": "Office League", "tier_limits": {"A": 2, "B": 3, "C": 5}},
    )
    assert res.status_code == 201, res.text
    return res.json()["id"]


def upload(client: TestClient, headers, auction_id: int, name: str, data: bytes):
    return client.post(
        f"/api/v1/auctions/{auction_id}/imports",
        headers=headers,
        files={"file": (name, data, "application/octet-stream")},
    )


def validate(client, headers, auction_id, import_id, mapping=GOOD_MAPPING, mode="append"):
    return client.post(
        f"/api/v1/auctions/{auction_id}/imports/{import_id}/validate",
        headers=headers,
        json={"mapping": mapping, "mode": mode},
    )


def confirm(client, headers, auction_id, import_id, mapping=GOOD_MAPPING, mode="append", keep=()):
    return client.post(
        f"/api/v1/auctions/{auction_id}/imports/{import_id}/confirm",
        headers=headers,
        json={"mapping": mapping, "mode": mode, "keep_duplicate_rows": list(keep)},
    )


# ---------- template ----------


def test_template_downloads_and_imports_cleanly(client, headers, auction_id) -> None:
    res = client.get("/api/v1/imports/template", headers=headers)
    assert res.status_code == 200
    assert "players_template.xlsx" in res.headers["content-disposition"]
    sheet = load_workbook(io.BytesIO(res.content)).worksheets[0]
    header = [c.value for c in sheet[1]]
    assert header[:5] == ["Name", "Category", "Tier", "Base Points", "Captain"]

    preview = upload(client, headers, auction_id, "players_template.xlsx", res.content).json()
    assert preview["suggested_mapping"] == GOOD_MAPPING
    report = validate(client, headers, auction_id, preview["import_id"]).json()
    assert report["error_rows"] == 0 and report["valid_rows"] == 10
    assert report["captains"] == 3
    assert report["tiers_found"] == ["A", "B", "C"]


def test_template_requires_admin(client: TestClient) -> None:
    assert client.get("/api/v1/imports/template").status_code == 401


# ---------- good file ----------


def test_good_xlsx_preview_validate_confirm(client, headers, auction_id, db: Session) -> None:
    rows = [["Name", "Category", "Tier", "Base Points", "Captain", "Country"]]
    rows += [
        [f"Player {i}", "Forward", "abc"[i % 3].upper(), 50 + i, "No", "IN"] for i in range(25)
    ]
    rows.append(["Skipper", "Defender", "a", None, "yes", "UK"])  # captain, blank base, tier case
    res = upload(client, headers, auction_id, "players.xlsx", xlsx_bytes(rows))
    assert res.status_code == 200, res.text
    preview = res.json()
    assert preview["total_rows"] == 26
    assert len(preview["preview"]) == 20
    assert preview["columns"] == rows[0]
    assert preview["preview"][0]["Base Points"] == "50"

    # Nothing is saved before confirm.
    assert db.query(Lot).count() == 0
    report = validate(client, headers, auction_id, preview["import_id"]).json()
    assert report["valid_rows"] == 26 and report["issues"] == []
    assert db.query(Lot).count() == 0

    result = confirm(client, headers, auction_id, preview["import_id"])
    assert result.status_code == 200, result.text
    assert result.json()["imported"] == 26

    players = client.get(f"/api/v1/auctions/{auction_id}/players", headers=headers).json()
    assert [p["position"] for p in players] == list(range(1, 27))
    skipper = players[-1]
    assert skipper["is_captain"] is True and skipper["base_points"] == 0
    assert skipper["tier"] == "A"  # matched to the auction's spelling
    assert skipper["attributes"] == {"Country": "UK"}

    # The staged upload is gone after confirm.
    again = confirm(client, headers, auction_id, preview["import_id"])
    assert again.status_code == 404


def test_good_csv_with_extras_choice(client, headers, auction_id) -> None:
    csv = "Player,Role,Grade,Price,Capt,Team,Notes\nAsha,Forward,B,100,n,Red,fast\n"
    preview = upload(client, headers, auction_id, "list.csv", csv.encode()).json()
    assert preview["suggested_mapping"] == {
        "name": "Player",
        "base_points": "Price",
        "category": "Role",
        "tier": "Grade",
        "captain": "Capt",
    }
    mapping = {**preview["suggested_mapping"], "extras": ["Team"]}
    confirm(client, headers, auction_id, preview["import_id"], mapping=mapping)
    player = client.get(f"/api/v1/auctions/{auction_id}/players", headers=headers).json()[0]
    assert player["attributes"] == {"Team": "Red"}


# ---------- messy file ----------

MESSY_CSV = (
    "\n"  # blank line before the header
    "Name ; Category ; Tier ; Base Points ; Captain\n"
    "Ravi;Forward;A;1,000;no\n"
    ";Defender;B;50;no\n"  # missing name
    "Sam;Defender;B;abc;no\n"  # non-numeric
    "Tom;Defender;B;-20;no\n"  # negative
    "Uma;Defender;B;12.5;no\n"  # not whole
    "Vik;Defender;Z;40;no\n"  # unknown tier
    "  ravi ;Forward;A;90;no\n"  # duplicate of Ravi (case and spaces)
    "Wen;Keeper;C;;no\n"  # missing base points
    "Xia;Keeper;C;30;maybe\n"  # bad captain value
    ";;;;\n"  # empty row is ignored
    "José;Keeper;c;30\n"  # short row, lowercase tier, accent (cp1252)
)


def test_messy_csv_report(client, headers, auction_id) -> None:
    res = upload(client, headers, auction_id, "messy.csv", MESSY_CSV.encode("cp1252"))
    assert res.status_code == 200, res.text
    preview = res.json()
    assert preview["columns"] == ["Name", "Category", "Tier", "Base Points", "Captain"]
    assert preview["total_rows"] == 10

    report = validate(client, headers, auction_id, preview["import_id"]).json()
    by_row = {i["row"]: i for i in report["issues"]}
    assert by_row[4]["messages"] == ["Name is missing."]
    assert "whole number" in by_row[5]["messages"][0]
    assert "can't be negative" in by_row[6]["messages"][0]
    assert "whole number" in by_row[7]["messages"][0]
    assert "Unknown tier 'Z'" in by_row[8]["messages"][0]
    assert by_row[9]["status"] == "duplicate" and by_row[9]["duplicate_of"] == 3
    assert by_row[10]["messages"] == ["Base points are missing."]
    assert "Captain must be yes or no" in by_row[11]["messages"][0]
    assert report["error_rows"] == 7
    assert report["duplicate_rows"] == 1
    assert report["valid_rows"] == 2  # Ravi and José

    result = confirm(client, headers, auction_id, preview["import_id"]).json()
    assert result == {
        "auction_id": auction_id,
        "mode": "append",
        "imported": 2,
        "skipped_errors": 7,
        "skipped_duplicates": 1,
        "total_players": 2,
    }
    players = client.get(f"/api/v1/auctions/{auction_id}/players", headers=headers).json()
    assert [(p["name"], p["base_points"], p["tier"]) for p in players] == [
        ("Ravi", 1000, "A"),
        ("José", 30, "C"),
    ]


def test_admin_can_keep_a_duplicate(client, headers, auction_id) -> None:
    csv = "Name,Base Points\nAnil,10\nANIL,20\n"
    import_id = upload(client, headers, auction_id, "d.csv", csv.encode()).json()["import_id"]
    mapping = {"name": "Name", "base_points": "Base Points"}
    result = confirm(client, headers, auction_id, import_id, mapping=mapping, keep=[3]).json()
    assert result["imported"] == 2 and result["skipped_duplicates"] == 0


def test_append_flags_names_already_in_auction(client, headers, auction_id) -> None:
    mapping = {"name": "Name", "base_points": "Base Points"}
    first = upload(client, headers, auction_id, "a.csv", b"Name,Base Points\nMeera,10\n").json()
    confirm(client, headers, auction_id, first["import_id"], mapping=mapping)
    second = upload(client, headers, auction_id, "b.csv", b"Name,Base Points\nmeera,10\nNo,5\n")
    report = validate(client, headers, auction_id, second.json()["import_id"], mapping).json()
    assert report["issues"][0]["duplicate_of"] == 0
    assert "already in this auction" in report["issues"][0]["messages"][0]

    # Replace starts fresh, so the same name is no longer a duplicate.
    replaced = confirm(
        client, headers, auction_id, second.json()["import_id"], mapping=mapping, mode="replace"
    ).json()
    assert replaced["imported"] == 2 and replaced["total_players"] == 2


def test_replace_only_in_draft(client, headers, auction_id, db: Session) -> None:
    auction = db.get(Auction, auction_id)
    auction.status = AuctionStatus.LIVE
    db.commit()
    import_id = upload(client, headers, auction_id, "a.csv", b"Name,Base Points\nA,1\n").json()[
        "import_id"
    ]
    mapping = {"name": "Name", "base_points": "Base Points"}
    res = validate(client, headers, auction_id, import_id, mapping, mode="replace")
    assert res.status_code == 409 and "Replace is only allowed" in res.json()["detail"]
    assert confirm(client, headers, auction_id, import_id, mapping).status_code == 200


def test_bad_mapping_is_rejected(client, headers, auction_id) -> None:
    import_id = upload(client, headers, auction_id, "a.csv", b"Name,Base Points\nA,1\n").json()[
        "import_id"
    ]
    res = validate(client, headers, auction_id, import_id, {"name": "Nope", "base_points": "Name"})
    assert res.status_code == 400 and res.json()["detail"] == "Column 'Nope' is not in the file."
    res = validate(client, headers, auction_id, import_id, {"name": "Name", "base_points": "Name"})
    assert "mapped to both" in res.json()["detail"]


# ---------- formula-like cells ----------


def test_formula_cells_are_plain_text(client, headers, auction_id) -> None:
    rows = [
        ["Name", "Base Points", "Tier", "Notes"],
        ['=HYPERLINK("http://evil","x")', 10, "A", "@SUM(1+1)"],
        ["Plus", "=5+5", "A", "+cmd"],  # formula in base points is not a number
        ["<script>alert(1)</script>", 10, "B", "-2+3"],
        ["Neg", 10, "B", "-5"],  # a plain negative number is not a formula
    ]
    preview = upload(client, headers, auction_id, "f.xlsx", xlsx_bytes(rows)).json()
    # openpyxl gives formula text back, never a computed value.
    assert preview["preview"][1]["Base Points"] == "=5+5"
    mapping = {"name": "Name", "base_points": "Base Points", "tier": "Tier"}
    report = validate(client, headers, auction_id, preview["import_id"], mapping).json()
    by_row = {i["row"]: i for i in report["issues"]}
    assert by_row[2]["status"] == "warning"
    assert any("Name looks like a formula" in m for m in by_row[2]["messages"])
    assert any("Notes looks like a formula" in m for m in by_row[2]["messages"])
    assert by_row[3]["status"] == "error"
    assert by_row[4]["status"] == "warning"  # '-2+3' in Notes
    assert 5 not in by_row

    confirm(client, headers, auction_id, preview["import_id"], mapping)
    players = client.get(f"/api/v1/auctions/{auction_id}/players", headers=headers).json()
    names = [p["name"] for p in players]
    assert names == ['=HYPERLINK("http://evil","x")', "<script>alert(1)</script>", "Neg"]
    assert players[0]["attributes"]["Notes"] == "@SUM(1+1)"


def test_formula_cells_in_csv_are_plain_text(client, headers, auction_id) -> None:
    csv = 'Name,Base Points\n"=1+2",10\n'
    preview = upload(client, headers, auction_id, "f.csv", csv.encode()).json()
    assert preview["preview"][0]["Name"] == "=1+2"


# ---------- file checks ----------


@pytest.mark.parametrize(
    ("name", "data", "code"),
    [
        ("players.txt", b"Name\nA\n", 415),
        ("players.xls", b"Name\nA\n", 415),
        ("players.xlsx", b"Name,Base\nA,1\n", 415),  # not really a workbook
        ("players.csv", b"PK\x03\x04junk", 415),  # a zip pretending to be CSV
        ("players.xlsx", b"PK\x03\x04broken zip", 415),
        ("players.csv", b"", 400),
        ("players.csv", b"Name,Base Points\n", 400),  # header only
    ],
)
def test_bad_files_rejected(client, headers, auction_id, name, data, code) -> None:
    res = upload(client, headers, auction_id, name, data)
    assert res.status_code == code, res.text
    assert isinstance(res.json()["detail"], str)


def test_size_limit(client, headers, auction_id) -> None:
    big = b"Name,Base Points\n" + b"x" * (import_parser.MAX_UPLOAD_BYTES + 1)
    res = upload(client, headers, auction_id, "big.csv", big)
    assert res.status_code == 413
    assert "5 MB" in res.json()["detail"]


def test_filename_is_never_a_path(client, headers, auction_id) -> None:
    res = upload(client, headers, auction_id, "../../etc/evil.csv", b"Name,Base Points\nA,1\n")
    assert res.status_code == 200
    assert res.json()["filename"] == "evil.csv"


def test_upload_belongs_to_one_auction(client, headers, auction_id) -> None:
    other = client.post("/api/v1/auctions", headers=headers, json={"name": "Other"}).json()["id"]
    import_id = upload(client, headers, auction_id, "a.csv", b"Name,Base Points\nA,1\n").json()[
        "import_id"
    ]
    mapping = {"name": "Name", "base_points": "Base Points"}
    res = validate(client, headers, other, import_id, mapping)
    assert res.status_code == 404


def test_non_admin_cannot_import(client, headers, auction_id, users) -> None:
    from app.models.user import Role

    users.create_user("bob", "Bob", "1111", [Role.BIDDER])
    bob = auth_header(client, "bob", "1111")
    assert upload(client, bob, auction_id, "a.csv", b"Name\nA\n").status_code == 403


def test_completed_auction_refuses_import(client, headers, auction_id, db: Session) -> None:
    db.get(Auction, auction_id).status = AuctionStatus.COMPLETED
    db.commit()
    res = upload(client, headers, auction_id, "a.csv", b"Name,Base Points\nA,1\n")
    assert res.status_code == 409


# ---------- field rules ----------


@pytest.mark.parametrize(
    ("text", "value"), [("0", 0), ("150", 150), ("1,000", 1000), ("200.0", 200)]
)
def test_parse_points_ok(text: str, value: int) -> None:
    assert parse_points(text) == value


@pytest.mark.parametrize("text", ["-1", "1.5", "abc", "1,00", "", "=1+1", "1e3"])
def test_parse_points_bad(text: str) -> None:
    with pytest.raises(ServiceError):
        parse_points(text)


def test_parse_captain() -> None:
    assert parse_captain("Yes") and parse_captain("TRUE") and parse_captain("1")
    assert not parse_captain("") and not parse_captain("no")
    with pytest.raises(ServiceError):
        parse_captain("sometimes")


def test_name_key_ignores_case_and_spaces() -> None:
    assert name_key("  Virat  Kohli ") == name_key("virat kohli") == name_key("ViratKohli")
