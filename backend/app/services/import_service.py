"""The player import wizard: template, upload + preview, mapping + validation, confirm.

Flow (SPEC.md section 5): parse -> preview -> column mapping -> validation report -> confirm.
Nothing is written to the database before confirm. Cell values are data only.
"""

import io
import re
from dataclasses import dataclass, field
from typing import Any, Literal

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill

from app.models.auction import Auction, AuctionStatus
from app.repositories.auction_repository import AuctionRepository, LotRepository
from app.schemas.auction import (
    ColumnMapping,
    ImportPreview,
    ImportResult,
    RowIssue,
    ValidationReport,
)
from app.services.errors import ConflictError, NotFoundError, ServiceError
from app.services.import_parser import ParsedTable, parse_upload
from app.services.import_staging import ImportStaging
from app.services.player_rules import (
    ATTRIBUTE_MAX,
    CATEGORY_MAX,
    NAME_MAX,
    TIER_MAX,
    looks_like_formula,
    name_key,
    parse_captain,
    parse_points,
    resolve_tier,
)

Mode = Literal["append", "replace"]
PREVIEW_ROWS = 20

TEMPLATE_HEADERS = ["Name", "Category", "Tier", "Base Points", "Captain", "Country", "Age"]
TEMPLATE_ROWS: list[list[Any]] = [
    ["Aarav Sharma", "Forward", "A", 200, "Yes", "India", 27],
    ["Ben Carter", "Goalkeeper", "A", 180, "Yes", "England", 30],
    ["Chen Wei", "Midfielder", "A", 150, "Yes", "Singapore", 25],
    ["Diego Alvarez", "Forward", "B", 120, "No", "Argentina", 22],
    ["Emma Brown", "Defender", "B", 100, "No", "Australia", 28],
    ["Farah Khan", "Midfielder", "B", 100, "No", "Pakistan", 24],
    ["George Mensah", "Defender", "C", 60, "No", "Ghana", 21],
    ["Hana Sato", "Forward", "C", 50, "No", "Japan", 26],
    ["Isha Patel", "Midfielder", "C", 50, "No", "India", 23],
    ["Jack O'Neill", "Goalkeeper", "C", 40, "No", "Ireland", 29],
]

_ALIASES: dict[str, tuple[str, ...]] = {
    "name": ("name", "player", "player name", "full name", "players"),
    "base_points": ("base points", "base point", "base", "base price", "points", "price"),
    "category": ("category", "role", "type", "position", "speciality", "specialty"),
    "tier": ("tier", "grade", "level", "group", "pool", "set"),
    "captain": ("captain", "is captain", "capt", "captain flag"),
}
_CORE_FIELDS = ("name", "base_points", "category", "tier", "captain")


@dataclass
class RowOutcome:
    """What validation decided for one spreadsheet row."""

    row: int
    name: str
    fields: dict[str, Any] | None
    errors: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)
    duplicate_of: int | None = None


def build_template() -> bytes:
    """Return the downloadable template workbook (Players sheet + instructions)."""
    workbook = Workbook()
    sheet = workbook.active
    sheet.title = "Players"
    sheet.append(TEMPLATE_HEADERS)
    for cell in sheet[1]:
        cell.font = Font(bold=True, color="FFFFFF")
        cell.fill = PatternFill("solid", fgColor="2563EB")
    for row in TEMPLATE_ROWS:
        sheet.append(row)
    for letter, width in zip("ABCDEFG", (20, 16, 8, 13, 10, 14, 8), strict=True):
        sheet.column_dimensions[letter].width = width
    sheet.freeze_panes = "A2"

    notes = workbook.create_sheet("How to fill")
    for line in (
        ["Column", "What to put"],
        ["Name", "Required. Each player's name. Duplicates are flagged."],
        ["Category", "Optional, e.g. Goalkeeper, Defender, Midfielder, Forward."],
        ["Tier", "Optional label such as A, B, C or Gold, Silver."],
        ["Base Points", "Required whole number, 0 or more. The first bid starts here."],
        ["Captain", "Yes or No. Captains are not auctioned; Base Points may be blank."],
        ["Other columns", "Anything else (Country, Age...) is kept and shown on the card."],
        ["", "Only the first sheet is imported. Up to 2000 players, 5 MB."],
    ):
        notes.append(line)
    notes["A1"].font = notes["B1"].font = Font(bold=True)
    notes.column_dimensions["A"].width = 16
    notes.column_dimensions["B"].width = 70

    buffer = io.BytesIO()
    workbook.save(buffer)
    return buffer.getvalue()


def suggest_mapping(columns: list[str]) -> dict[str, str | None]:
    """Guess which column feeds each field from common header names."""
    simple = {col: re.sub(r"[^a-z0-9]+", " ", col.lower()).strip() for col in columns}
    taken: set[str] = set()
    result: dict[str, str | None] = {}
    for target in _CORE_FIELDS:
        match = None
        for alias in _ALIASES[target]:
            match = next((c for c in columns if simple[c] == alias and c not in taken), None)
            if match:
                break
        if match:
            taken.add(match)
        result[target] = match
    return result


class ImportService:
    """Runs the import wizard for one auction. Only the admin calls this."""

    def __init__(
        self, auctions: AuctionRepository, lots: LotRepository, staging: ImportStaging
    ) -> None:
        self.auctions = auctions
        self.lots = lots
        self.staging = staging

    def upload(self, auction_id: int, user_id: int, filename: str, data: bytes) -> ImportPreview:
        """Parse the file, stage it, and return the first rows plus a mapping guess."""
        self._auction_open_for_import(auction_id)
        table = parse_upload(filename, data)
        safe_name = _display_filename(filename)
        import_id = self.staging.put(auction_id, user_id, safe_name, table)
        preview = [dict(zip(table.columns, row, strict=True)) for row in table.rows[:PREVIEW_ROWS]]
        return ImportPreview(
            import_id=import_id,
            filename=safe_name,
            columns=table.columns,
            total_rows=len(table.rows),
            preview=preview,
            suggested_mapping=suggest_mapping(table.columns),
        )

    def validate(
        self, auction_id: int, user_id: int, import_id: str, mapping: ColumnMapping, mode: Mode
    ) -> ValidationReport:
        """Apply the mapping to every row and report errors, duplicates and warnings."""
        auction = self._check_mode(auction_id, mode)
        staged = self.staging.get(import_id, auction_id, user_id)
        outcomes = self._evaluate(staged.table, mapping, auction, mode)
        return _report(import_id, mode, outcomes)

    def confirm(
        self,
        auction_id: int,
        user_id: int,
        import_id: str,
        mapping: ColumnMapping,
        mode: Mode,
        keep_duplicate_rows: list[int],
    ) -> ImportResult:
        """Validate again and save the good rows (plus duplicates the admin kept)."""
        auction = self._check_mode(auction_id, mode)
        staged = self.staging.get(import_id, auction_id, user_id)
        outcomes = self._evaluate(staged.table, mapping, auction, mode)
        keep = set(keep_duplicate_rows)
        chosen = [
            o
            for o in outcomes
            if o.fields is not None and (o.duplicate_of is None or o.row in keep)
        ]
        if not chosen:
            raise ServiceError("There are no valid players to import.")
        start = 0 if mode == "replace" else self.lots.max_position(auction_id)
        rows = [{**o.fields, "position": start + i} for i, o in enumerate(chosen, start=1)]
        imported = self.lots.save_import(auction_id, rows, replace=mode == "replace")
        self.staging.drop(import_id)
        return ImportResult(
            auction_id=auction_id,
            mode=mode,
            imported=imported,
            skipped_errors=sum(1 for o in outcomes if o.errors),
            skipped_duplicates=sum(
                1
                for o in outcomes
                if o.fields is not None and o.duplicate_of is not None and o.row not in keep
            ),
            total_players=len(self.lots.list_for_auction(auction_id)),
        )

    # ----- helpers -----

    def _auction_open_for_import(self, auction_id: int) -> Auction:
        auction = self.auctions.get(auction_id)
        if auction is None:
            raise NotFoundError("Auction not found.")
        if auction.status == AuctionStatus.COMPLETED:
            raise ConflictError("This auction has ended, so players can't be imported.")
        return auction

    def _check_mode(self, auction_id: int, mode: Mode) -> Auction:
        auction = self._auction_open_for_import(auction_id)
        if mode == "replace" and auction.status != AuctionStatus.DRAFT:
            raise ConflictError("Replace is only allowed while the auction is a draft. Use append.")
        return auction

    def _evaluate(
        self, table: ParsedTable, mapping: ColumnMapping, auction: Auction, mode: Mode
    ) -> list[RowOutcome]:
        index = _column_index(table.columns, mapping)
        extras = _extra_columns(table.columns, mapping)
        tiers = list((auction.tier_limits or {}).keys())
        seen: dict[str, int] = {}
        if mode == "append":
            seen = {name_key(n): 0 for n in self.lots.names_for_auction(auction.id)}
        outcomes: list[RowOutcome] = []
        for number, cells in zip(table.row_numbers, table.rows, strict=True):
            outcome = _evaluate_row(number, cells, index, extras, tiers)
            if outcome.fields is not None:
                key = name_key(outcome.name)
                if key in seen:
                    outcome.duplicate_of = seen[key]
                else:
                    seen[key] = number
            outcomes.append(outcome)
        return outcomes


def _display_filename(filename: str) -> str:
    """Base name only, trimmed, for showing back to the admin. Never used as a path."""
    base = re.split(r"[\\/]", filename or "")[-1]
    return base[:120] or "upload"


def _column_index(columns: list[str], mapping: ColumnMapping) -> dict[str, int]:
    """Map each field to its column position, checking the mapping makes sense."""
    used: dict[str, str] = {}
    index: dict[str, int] = {}
    for target in _CORE_FIELDS:
        column = getattr(mapping, target)
        if column is None:
            continue
        if column not in columns:
            raise ServiceError(f"Column '{column}' is not in the file.")
        if column in used:
            raise ServiceError(f"Column '{column}' is mapped to both {used[column]} and {target}.")
        used[column] = target
        index[target] = columns.index(column)
    return index


def _extra_columns(columns: list[str], mapping: ColumnMapping) -> list[tuple[str, int]]:
    mapped = {getattr(mapping, f) for f in _CORE_FIELDS}
    if mapping.extras is None:
        chosen = [c for c in columns if c not in mapped]
    else:
        for column in mapping.extras:
            if column not in columns:
                raise ServiceError(f"Column '{column}' is not in the file.")
        chosen = [c for c in mapping.extras if c not in mapped]
    return [(c, columns.index(c)) for c in dict.fromkeys(chosen)]


def _evaluate_row(
    number: int,
    cells: list[str],
    index: dict[str, int],
    extras: list[tuple[str, int]],
    tiers: list[str],
) -> RowOutcome:
    """Check one row. Returns the fields to save, or errors explaining why not."""

    def cell(target: str) -> str:
        return cells[index[target]] if target in index else ""

    name = cell("name")
    out = RowOutcome(row=number, name=name, fields=None)
    errors, warnings = out.errors, out.warnings

    if not name:
        errors.append("Name is missing.")
    elif len(name) > NAME_MAX:
        errors.append(f"Name is longer than {NAME_MAX} characters.")

    is_captain = False
    try:
        is_captain = parse_captain(cell("captain"))
    except ServiceError as exc:
        errors.append(exc.detail)

    points_text = cell("base_points")
    base_points = 0
    if not points_text:
        if not is_captain:
            errors.append("Base points are missing.")
    else:
        try:
            base_points = parse_points(points_text)
        except ServiceError as exc:
            errors.append(exc.detail)

    tier = ""
    try:
        tier = resolve_tier(cell("tier"), tiers)
        if len(tier) > TIER_MAX:
            errors.append(f"Tier is longer than {TIER_MAX} characters.")
    except ServiceError as exc:
        errors.append(exc.detail)

    category = cell("category")
    if len(category) > CATEGORY_MAX:
        errors.append(f"Category is longer than {CATEGORY_MAX} characters.")

    attributes: dict[str, str] = {}
    for column, pos in extras:
        value = cells[pos]
        if not value:
            continue
        if len(value) > ATTRIBUTE_MAX:
            warnings.append(f"'{column}' was cut to {ATTRIBUTE_MAX} characters.")
            value = value[:ATTRIBUTE_MAX]
        attributes[column] = value

    labelled = [("Name", name), ("Category", category), ("Tier", tier), *attributes.items()]
    for label, value in labelled:
        if looks_like_formula(value):
            warnings.append(f"{label} looks like a formula; it will be saved as plain text.")

    if not errors:
        out.fields = {
            "name": name,
            "category": category,
            "tier": tier,
            "base_points": base_points,
            "is_captain": is_captain,
            "attributes": attributes,
        }
    return out


def _report(import_id: str, mode: Mode, outcomes: list[RowOutcome]) -> ValidationReport:
    issues: list[RowIssue] = []
    for o in outcomes:
        if o.errors:
            issues.append(RowIssue(row=o.row, name=o.name, status="error", messages=o.errors))
        elif o.duplicate_of is not None:
            where = "already in this auction" if o.duplicate_of == 0 else f"row {o.duplicate_of}"
            message = f"Same name as {where}. Skipped unless you keep it."
            issues.append(
                RowIssue(
                    row=o.row,
                    name=o.name,
                    status="duplicate",
                    messages=[message, *o.warnings],
                    duplicate_of=o.duplicate_of,
                )
            )
        elif o.warnings:
            issues.append(RowIssue(row=o.row, name=o.name, status="warning", messages=o.warnings))
    ok = [o for o in outcomes if o.fields is not None and o.duplicate_of is None]
    return ValidationReport(
        import_id=import_id,
        mode=mode,
        total_rows=len(outcomes),
        valid_rows=len(ok),
        error_rows=sum(1 for i in issues if i.status == "error"),
        duplicate_rows=sum(1 for i in issues if i.status == "duplicate"),
        warning_rows=sum(1 for i in issues if i.status == "warning"),
        captains=sum(1 for o in ok if o.fields and o.fields["is_captain"]),
        tiers_found=sorted({o.fields["tier"] for o in ok if o.fields and o.fields["tier"]}),
        issues=issues,
    )
