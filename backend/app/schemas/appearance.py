"""Schemas for the app's background picture."""

from pydantic import BaseModel, ConfigDict, Field


class BackgroundOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    key: str
    label: str
    url: str
    builtin: bool


class AppearanceOut(BaseModel):
    """What every screen needs: the active background, or null for none."""

    background: BackgroundOut | None


class BackgroundChoices(BaseModel):
    """The admin's picker: every picture and which one is active."""

    active_key: str
    choices: list[BackgroundOut]
    max_upload_mb: int


class BackgroundChoose(BaseModel):
    key: str = Field(min_length=1, max_length=40, description="e.g. builtin:goal-net or none")
