"""Results page and export (build step 7): squads with prices, unsold list, formula safety."""

import csv
import io

from fastapi.testclient import TestClient
from openpyxl import load_workbook
from sqlalchemy import create_engine, inspect, text

from app.core.db import add_missing_columns
from app.services.results_export import safe_cell
from tests.test_bidding import API, World, make_world


def _setup(client: TestClient, users) -> World:
    """Captain on team 0, Asha sold to team 0, Bala to team 1, Chen unsold, Dev never up."""
    w = make_world(client, users, start=False, min_players=2)
    captain = w.add_player("Cap", 0, "B", is_captain=True)
    res = client.put(
        f"{API}/auctions/{w.auction_id}/players/{captain}/team",
        headers=w.admin,
        json={"team_id": w.teams[0]},
    )
    assert res.status_code == 200, res.text
    w.ok("start-auction")
    w.ok("show-player")
    w.sell_current(0, 100)  # Asha
    w.ok("show-player")
    w.ok("start-bid")
    w.bid_ok(1, 50)
    w.bid_ok(2, 60)
    w.bid_ok(1, 70)
    for _ in range(3):
        w.ok("going")
    w.ok("sell")  # Bala to team 1 for 70
    w.ok("show-player")
    w.ok("unsold")  # Chen
    return w


def _results(w: World) -> dict:
    res = w.client.get(f"{API}/auctions/{w.auction_id}/results", headers=w.admin)
    assert res.status_code == 200, res.text
    return res.json()


def test_results_show_each_squad_with_price_paid(client, users) -> None:
    w = _setup(client, users)
    r = _results(w)
    assert r["final"] is False
    t0, t1, t2 = r["teams"]
    assert [(p["name"], p["points"], p["outcome"]) for p in t0["players"]] == [
        ("Cap", 0, "captain"),
        ("Asha", 100, "sold"),
    ]
    assert (t0["points_spent"], t0["points_left"], t0["player_count"]) == (100, 900, 2)
    assert t0["tier_counts"] == {"B": 1, "A": 1}
    assert [(p["name"], p["points"]) for p in t1["players"]] == [("Bala", 70)]
    assert t1["points_left"] == 930
    assert (t1["below_minimum"], t1["players_short"]) == (True, 1)
    assert t2["players"] == [] and t2["players_short"] == 2
    assert [p["name"] for p in r["unsold"]] == ["Chen"]
    assert [p["name"] for p in r["not_auctioned"]] == ["Dev"]
    totals = r["totals"]
    assert (totals["sold"], totals["captains"], totals["unsold"]) == (2, 1, 1)
    assert totals["points_spent"] == 170
    assert totals["top_buy"]["name"] == "Asha"


def test_results_are_final_after_the_auction_ends(client, users) -> None:
    w = _setup(client, users)
    w.ok("end-auction")
    assert _results(w)["final"] is True


def test_results_are_admin_only(client, users) -> None:
    w = _setup(client, users)
    for headers in (w.auctioneer, w.spectator, w.bidders[0]):
        res = client.get(f"{API}/auctions/{w.auction_id}/results", headers=headers)
        assert res.status_code == 403
        res = client.get(f"{API}/auctions/{w.auction_id}/results/export", headers=headers)
        assert res.status_code == 403
    assert client.get(f"{API}/auctions/999/results", headers=w.admin).status_code == 404


def test_xlsx_export_opens_with_players_teams_and_unsold(client, users) -> None:
    w = _setup(client, users)
    res = client.get(f"{API}/auctions/{w.auction_id}/results/export", headers=w.admin)
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("application/vnd.openxmlformats")
    assert 'filename="cup-results.xlsx"' in res.headers["content-disposition"]
    book = load_workbook(io.BytesIO(res.content))
    assert book.sheetnames == ["Players", "Teams", "Unsold"]
    rows = list(book["Players"].iter_rows(values_only=True))
    assert rows[0][1:] == (
        "Player",
        "Category",
        "Tier",
        "Base points",
        "Result",
        "Team",
        "Final points",
    )
    by_name = {r[1]: r for r in rows[1:]}
    assert by_name["Asha"][5:] == ("Sold", "Team 0", 100)
    assert by_name["Cap"][5:] == ("Captain", "Team 0", 0)
    assert by_name["Chen"][5:] == ("Unsold", None, None)
    assert by_name["Dev"][5] == "Not auctioned"
    teams = list(book["Teams"].iter_rows(values_only=True))
    assert teams[1][:6] == ("Team 0", "Bidder 0", 1000, 100, 900, 2)
    assert "Below the minimum squad of 2" in teams[2][6]
    assert [r[1] for r in book["Unsold"].iter_rows(min_row=2, values_only=True)] == ["Chen"]


def test_csv_export_has_every_section(client, users) -> None:
    w = _setup(client, users)
    res = client.get(f"{API}/auctions/{w.auction_id}/results/export?format=csv", headers=w.admin)
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("text/csv")
    assert res.content.startswith(b"\xef\xbb\xbf")  # BOM, so Excel reads UTF-8
    rows = list(csv.reader(io.StringIO(res.content.decode("utf-8-sig"))))
    titles = [r[0] for r in rows if len(r) == 1]
    assert titles == ["Players", "Teams", "Unsold"]
    assert ["2", "Bala", "", "B", "50", "Sold", "Team 1", "70"] in rows
    assert any(r[:5] == ["Team 1", "Bidder 1", "1000", "70", "930"] for r in rows)


def test_exports_never_contain_live_formulas(client, users) -> None:
    w = make_world(client, users)
    w.add_player('=HYPERLINK("http://x","hi")', 10, category="@SUM(A1)")
    res = client.patch(
        f"{API}/auctions/{w.auction_id}/teams/{w.teams[0]}",
        headers=w.admin,
        json={"name": "+cmd|' /C calc'!A0"},
    )
    assert res.status_code == 200, res.text
    xlsx = client.get(f"{API}/auctions/{w.auction_id}/results/export", headers=w.admin)
    book = load_workbook(io.BytesIO(xlsx.content))
    cells = [c for row in book.worksheets[0].iter_rows() for c in row]
    cells += [c for row in book["Teams"].iter_rows() for c in row]
    texts = [c.value for c in cells if isinstance(c.value, str)]
    assert '\'=HYPERLINK("http://x","hi")' in texts
    assert "'@SUM(A1)" in texts
    assert "'+cmd|' /C calc'!A0" in texts
    assert all(c.data_type != "f" for c in cells)  # nothing stored as a formula
    text_csv = client.get(
        f"{API}/auctions/{w.auction_id}/results/export?format=csv", headers=w.admin
    ).content.decode("utf-8-sig")
    rows = list(csv.reader(io.StringIO(text_csv)))
    flat = [v for r in rows for v in r]
    assert not any(v.startswith(("=", "+", "-", "@")) for v in flat)


def test_safe_cell() -> None:
    assert safe_cell("=1+1") == "'=1+1"
    assert safe_cell("-5") == "'-5"
    assert safe_cell("\tx") == "'\tx"
    assert safe_cell("Asha") == "Asha"
    assert safe_cell(-5) == -5  # numbers stay numbers
    assert safe_cell(None) is None


def test_old_database_gets_new_columns(tmp_path) -> None:
    """An auction.db made before sounds_enabled existed is upgraded on start, keeping rows."""
    engine = create_engine(f"sqlite:///{tmp_path / 'old.db'}")
    with engine.begin() as conn:
        conn.execute(text("CREATE TABLE auctions (id INTEGER PRIMARY KEY, name VARCHAR(120))"))
        conn.execute(text("INSERT INTO auctions (id, name) VALUES (1, 'Old cup')"))
    assert "auctions.sounds_enabled" in add_missing_columns(engine)
    assert "sounds_enabled" in {c["name"] for c in inspect(engine).get_columns("auctions")}
    with engine.begin() as conn:
        assert conn.execute(text("SELECT sounds_enabled FROM auctions")).scalar() == 1
    assert add_missing_columns(engine) == []  # running again changes nothing
    engine.dispose()
