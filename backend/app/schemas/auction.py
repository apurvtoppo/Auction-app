"""Pydantic schemas for auctions, players and the import wizard."""

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from app.models.auction import AuctionStatus, LotStatus

# ---------- Auctions ----------

THEMES = ("classic", "ipl", "quiz", "retro")
Theme = Literal["classic", "ipl", "quiz", "retro"]


class AuctionCreate(BaseModel):
    """Admin input for a new draft auction. Every rule has a sensible default."""

    name: str = Field(min_length=1, max_length=120)
    tier_limits: dict[str, int] = Field(
        default_factory=dict, description="Max players per tier per team, e.g. {'A': 2}"
    )


class AuctionRulesUpdate(BaseModel):
    """Admin edit of an auction's rules (SPEC.md section 4). Only the fields sent change."""

    name: str | None = Field(default=None, min_length=1, max_length=120)
    theme: Theme | None = None
    sounds_enabled: bool | None = None
    starting_points: int | None = Field(default=None, ge=1, le=10_000_000)
    apply_points_to_all_teams: bool = Field(
        default=False, description="Also set every existing team's points to starting_points"
    )
    increment: int | None = Field(default=None, ge=1, le=1_000_000)
    timer_seconds: int | None = Field(
        default=None, ge=5, le=600, description="Seconds on the clock per player (default 60)"
    )
    min_players: int | None = Field(default=None, ge=0, le=100)
    max_players: int | None = Field(default=None, ge=1, le=100)
    tier_limits: dict[str, int] | None = None


class BiddingSettingsUpdate(BaseModel):
    """What the auctioneer may change (SPEC.md section 4): increment and timer."""

    model_config = ConfigDict(extra="forbid")

    increment: int | None = Field(default=None, ge=1, le=1_000_000)
    timer_seconds: int | None = Field(
        default=None, ge=5, le=600, description="Seconds on the clock per player (default 60)"
    )


class AuctionOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    status: AuctionStatus
    theme: str
    sounds_enabled: bool
    starting_points: int
    increment: int
    timer_enabled: bool
    timer_seconds: int
    late_bid_reset_seconds: int | None
    min_players: int
    max_players: int
    tier_limits: dict[str, int]


# ---------- Teams ----------

HEX_COLOUR = r"^#[0-9A-Fa-f]{6}$"


class TeamCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    colour: str = Field(default="#2563eb", pattern=HEX_COLOUR)
    logo: str = Field(default="", max_length=8, description="An emoji or initials")
    points_budget: int | None = Field(
        default=None, ge=0, le=10_000_000, description="Defaults to the auction's starting points"
    )
    owner_user_id: int | None = None


class TeamUpdate(BaseModel):
    """Admin edit of a team. Send `owner_user_id: null` to remove the owner."""

    name: str | None = Field(default=None, min_length=1, max_length=80)
    colour: str | None = Field(default=None, pattern=HEX_COLOUR)
    logo: str | None = Field(default=None, max_length=8)
    points_budget: int | None = Field(default=None, ge=0, le=10_000_000)
    owner_user_id: int | None = None


class TeamRename(BaseModel):
    """A bidder renaming their own team."""

    name: str = Field(min_length=1, max_length=80)


class TeamFormation(BaseModel):
    """A bidder picking their team's formation (a guide for the squad pitch, not a rule)."""

    formation: str = Field(min_length=1, max_length=10)


class TeamPlayerOut(BaseModel):
    id: int
    name: str
    tier: str
    category: str = ""
    points: int
    is_captain: bool


class TeamOut(BaseModel):
    id: int
    auction_id: int
    name: str
    colour: str
    logo: str
    logo_url: str | None = None
    points_budget: int
    points_left: int
    owner_user_id: int | None
    owner_name: str | None
    formation: str = "4-3-3"
    formation_options: list[str] = []
    side_size: int = 11
    substitutes: int = 0
    players: list[TeamPlayerOut]


class CaptainAssign(BaseModel):
    """Assign a captain to a team at 0 points, or `team_id: null` to unassign."""

    team_id: int | None


class SetupCheck(BaseModel):
    level: Literal["error", "warning"]
    message: str


class AuctionSetup(BaseModel):
    """Everything on the admin's auction setup page in one response."""

    auction: AuctionOut
    teams: list[TeamOut]
    player_count: int
    captain_count: int
    unassigned_captains: list["PlayerOut"]
    tiers_in_use: dict[str, int] = Field(description="Players per tier")
    checks: list[SetupCheck] = Field(description="Problems to fix before the auction starts")
    ready: bool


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
    sold_team_id: int | None
    sold_points: int | None
    photo_url: str | None = None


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


AuctionSetup.model_rebuild()


# ----- Order players come up in -----

OrderGroupBy = Literal["none", "tier", "category"]
OrderWithin = Literal["entry", "random"]
OrderPick = Literal["random", "manual"]


class OrderBlockIn(BaseModel):
    """One tier block: `count` players from `tier`, drawn at random or hand-picked
    (`player_ids`, in the order they come up; the count is then the number picked)."""

    model_config = ConfigDict(extra="forbid")

    tier: str = Field(min_length=1, max_length=60)
    count: int = Field(default=1, ge=1, le=10_000)
    pick: OrderPick = "random"
    player_ids: list[int] = Field(default_factory=list, max_length=10_000)


class OrderBlockOut(BaseModel):
    tier: str
    count: int
    pick: OrderPick
    player_ids: list[int]
    found: int  # players the block really has (a tier can run short)


class PlayerOrderUpdate(BaseModel):
    """Admin or auctioneer: how players come up. `reshuffle` draws a new random order."""

    model_config = ConfigDict(extra="forbid")

    group_by: OrderGroupBy | None = None
    groups: list[str] | None = Field(default=None, max_length=100)
    within: OrderWithin | None = None
    blocks: list[OrderBlockIn] | None = Field(default=None, max_length=100)
    # Players in the first round; null = every player. Send it to change it.
    total: int | None = None
    reshuffle: bool = False


class OrderPlayer(BaseModel):
    id: int
    name: str
    tier: str
    category: str
    base_points: int
    status: LotStatus


class OrderGroup(BaseModel):
    """One group in play order. `name` is "" for players with no tier/category. `block` is
    the 1-based tier block number, or None for players after the blocks."""

    name: str
    block: int | None = None
    players: list[OrderPlayer]


class PlayerOrderOut(BaseModel):
    """The order settings and the resulting first-round order, upcoming players first."""

    group_by: OrderGroupBy
    groups: list[str]
    within: OrderWithin
    blocks: list[OrderBlockOut]
    total: int | None
    player_count: int  # players who can be auctioned (captains left out)
    upcoming: list[OrderGroup]
    left_out: list[OrderPlayer]  # not in the first round because of `total`
    done_count: int
