"""Pydantic schemas for auctions, players and the import wizard."""

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.auction import AuctionStatus, LotStatus

# ---------- Auctions ----------


class AuctionCreate(BaseModel):
    """Minimal admin input for a new draft auction. Full rules arrive with auction setup."""

    name: str = Field(min_length=1, max_length=120)
    tier_limits: dict[str, int] = Field(
        default_factory=dict, description="Max players per tier per team, e.g. {'A': 2}"
    )


class AuctionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    status: AuctionStatus
    tier_limits: dict[str, int]


# ---------- Players ----------


class PlayerOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    auction_id: int
    position: int
    name: str
    category: str
    tier: str
    base_points: int
    is_captain: bool
    attributes: dict[str, Any]
    status: LotStatus


class PlayerCreate(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    category: str = Field(default="", max_length=60)
    tier: str = Field(default="", max_length=30)
    base_points: int = Field(ge=0)
    is_captain: bool = False
    attributes: dict[str, str] = Field(default_factory=dict)


class PlayerUpdate(BaseModel):
    """Partial update. Only the fields sent are changed."""

    name: str | None = Field(default=None, min_length=1, max_length=120)
    category: str | None = Field(default=None, max_length=60)
    tier: str | None = Field(default=None, max_length=30)
    base_points: int | None = Field(default=None, ge=0)
    is_captain: bool | None = None
    attributes: dict[str, str] | None = None


# ---------- Import wizard ----------


class ColumnMapping(BaseModel):
    """Which file column feeds each player field. `None` means not in the file."""

    name: str
    base_points: str
    category: str | None = None
    tier: str | None = None
    captain: str | None = None
    # Columns kept as free-form player attributes. `None` keeps every unmapped column.
    extras: list[str] | None = None


class ImportPreview(BaseModel):
    import_id: str
    filename: str
    columns: list[str]
    total_rows: int
    preview: list[dict[str, str]] = Field(description="First 20 rows, keyed by column")
    suggested_mapping: dict[str, str | None] = Field(
        description="Best guess for each field (name, base_points, category, tier, captain)"
    )


class ValidateRequest(BaseModel):
    mapping: ColumnMapping
    mode: Literal["append", "replace"] = "append"


class RowIssue(BaseModel):
    row: int = Field(description="Row number as shown in the spreadsheet")
    name: str
    status: Literal["error", "duplicate", "warning"]
    messages: list[str]
    duplicate_of: int | None = Field(
        default=None, description="Row of the first copy, or 0 if already in the auction"
    )


class ValidationReport(BaseModel):
    import_id: str
    mode: Literal["append", "replace"]
    total_rows: int
    valid_rows: int
    error_rows: int
    duplicate_rows: int
    warning_rows: int
    captains: int
    tiers_found: list[str]
    issues: list[RowIssue]


class ConfirmRequest(ValidateRequest):
    keep_duplicate_rows: list[int] = Field(
        default_factory=list, description="Duplicate rows the admin chose to import anyway"
    )


class ImportResult(BaseModel):
    auction_id: int
    mode: Literal["append", "replace"]
    imported: int
    skipped_errors: int
    skipped_duplicates: int
    total_players: int
