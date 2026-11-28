"""Results export to .xlsx and .csv (SPEC.md section 5, acceptance criterion 7).

Both files hold the players (buying team and final points), the unsold list and every team's
points left. Cell values are data only: any text cell starting with `=`, `+`, `-` or `@` (or a
tab or carriage return) gets a leading `'`, so Excel never runs it as a formula (CLAUDE.md).
"""

import csv
import io
import re
from collections.abc import Iterable, Sequence

from openpyxl import Workbook
from openpyxl.styles import Font
from openpyxl.utils import get_column_letter

from app.schemas.results import AuctionResults, PlayerOutcome, ResultPlayer

FORMULA_STARTS = ("=", "+", "-", "@", "\t", "\r")
OUTCOME_LABELS: dict[PlayerOutcome, str] = {
    "sold": "Sold",
    "captain": "Captain",
    "unsold": "Unsold",
    "not_auctioned": "Not auctioned",
}
Cell = str | int | None

PLAYER_HEADERS = [
    "#",
    "Player",
    "Category",
    "Tier",
    "Base points",
    "Result",
    "Team",
    "Final points",
]
TEAM_HEADERS = [
    "Team",
    "Owner",
    "Starting points",
    "Points spent",
    "Points left",
    "Players",
    "Warning",
]
UNSOLD_HEADERS = ["#", "Player", "Category", "Tier", "Base points"]


def safe_cell(value: Cell) -> Cell:
    """Neutralise text that a spreadsheet would treat as a formula. Numbers pass through."""
    if isinstance(value, str) and value.startswith(FORMULA_STARTS):
        return "'" + value
    return value


def export_filename(results: AuctionResults, extension: str) -> str:
    """A safe ASCII file name such as `summer-cup-results.xlsx`."""
    slug = re.sub(r"[^A-Za-z0-9]+", "-", results.name).strip("-").lower()[:60] or "auction"
    return f"{slug}-results.{extension}"


def build_xlsx(results: AuctionResults) -> bytes:
    """A workbook with three sheets: Players, Teams and Unsold."""
    book = Workbook()
    players = book.active
    assert players is not None
    players.title = "Players"
    _write_sheet(players, PLAYER_HEADERS, _player_rows(results))
    _write_sheet(book.create_sheet("Teams"), TEAM_HEADERS, _team_rows(results))
    _write_sheet(book.create_sheet("Unsold"), UNSOLD_HEADERS, _unsold_rows(results))
    out = io.BytesIO()
    book.save(out)
    return out.getvalue()


def build_csv(results: AuctionResults) -> bytes:
    """One CSV with a Players section, then Teams, then Unsold, separated by blank rows.

    UTF-8 with a byte-order mark, so Excel shows names with accents correctly.
    """
    out = io.StringIO()
    writer = csv.writer(out, lineterminator="\r\n")
    sections: list[tuple[str, list[str], Iterable[Sequence[Cell]]]] = [
        ("Players", PLAYER_HEADERS, _player_rows(results)),
        ("Teams", TEAM_HEADERS, _team_rows(results)),
        ("Unsold", UNSOLD_HEADERS, _unsold_rows(results)),
    ]
    for i, (title, headers, rows) in enumerate(sections):
        if i:
            writer.writerow([])
        writer.writerow([title])
        writer.writerow(headers)
        for row in rows:
            writer.writerow(["" if v is None else safe_cell(v) for v in row])
    return ("﻿" + out.getvalue()).encode("utf-8")


# ----- rows -----


def _player_rows(results: AuctionResults) -> list[list[Cell]]:
    everyone: list[ResultPlayer] = [p for t in results.teams for p in t.players]
    everyone += results.unsold + results.not_auctioned
    everyone.sort(key=lambda p: (p.position, p.id))
    return [
        [
            p.position,
            p.name,
            p.category,
            p.tier,
            p.base_points,
            OUTCOME_LABELS[p.outcome],
            p.team_name or "",
            p.points,
        ]
        for p in everyone
    ]


def _team_rows(results: AuctionResults) -> list[list[Cell]]:
    rows: list[list[Cell]] = []
    for t in results.teams:
        warning = (
            f"Below the minimum squad of {results.min_players}: {t.players_short} short"
            if t.below_minimum
            else ""
        )
        rows.append(
            [
                t.name,
                t.owner_name or "",
                t.points_budget,
                t.points_spent,
                t.points_left,
                t.player_count,
                warning,
            ]
        )
    return rows


def _unsold_rows(results: AuctionResults) -> list[list[Cell]]:
    return [[p.position, p.name, p.category, p.tier, p.base_points] for p in results.unsold]


def _write_sheet(sheet, headers: list[str], rows: Iterable[Sequence[Cell]]) -> None:  # type: ignore[no-untyped-def]
    sheet.append(headers)
    for cell in sheet[1]:
        cell.font = Font(bold=True)
    widths = [len(h) for h in headers]
    for row in rows:
        values = [safe_cell(v) for v in row]
        sheet.append(values)
        for i, v in enumerate(values):
            widths[i] = max(widths[i], len(str(v)) if v is not None else 0)
    for i, width in enumerate(widths, start=1):
        sheet.column_dimensions[get_column_letter(i)].width = min(max(width + 2, 8), 50)
    sheet.freeze_panes = "A2"
