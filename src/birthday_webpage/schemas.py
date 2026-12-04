from __future__ import annotations

from datetime import UTC, datetime

from pydantic import BaseModel, Field, field_validator


def _ensure_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=UTC)
    return value.astimezone(UTC)


class BirthdayResponse(BaseModel):
    id: int
    title: str
    honoree_name: str
    birthday_date: str
    created_at: datetime

    @field_validator("created_at", mode="before")
    @classmethod
    def _tz_created_at(cls, value: datetime) -> datetime:
        return _ensure_utc(value)


class AccessCodeCreateRequest(BaseModel):
    expires_in_hours: int = Field(default=24, ge=1, le=168)


class AccessCodeCreatedResponse(BaseModel):
    id: int
    code: str
    status: str
    created_at: datetime
    expires_at: datetime

    @field_validator("created_at", "expires_at", mode="before")
    @classmethod
    def _tz_dates(cls, value: datetime) -> datetime:
        return _ensure_utc(value)


class AccessCodeSummaryResponse(BaseModel):
    id: int
    status: str
    created_at: datetime
    expires_at: datetime
    verified_at: datetime | None = None

    @field_validator("created_at", "expires_at", mode="before")
    @classmethod
    def _tz_dates(cls, value: datetime) -> datetime:
        return _ensure_utc(value)

    @field_validator("verified_at", mode="before")
    @classmethod
    def _tz_verified_at(cls, value: datetime | None) -> datetime | None:
        return _ensure_utc(value) if value is not None else None


class AccessCodeVerifyRequest(BaseModel):
    code: str

    @field_validator("code")
    @classmethod
    def _validate_six_digits(cls, value: str) -> str:
        stripped = value.strip()
        if len(stripped) != 6 or not stripped.isdigit():
            raise ValueError("Invite code must be a 6-digit number.")
        return stripped


class SessionResponse(BaseModel):
    authenticated: bool
    expires_at: datetime | None = None
    role: str | None = None

    @field_validator("expires_at", mode="before")
    @classmethod
    def _tz_expires_at(cls, value: datetime | None) -> datetime | None:
        return _ensure_utc(value) if value is not None else None


class AdminLoginRequest(BaseModel):
    username: str
    password: str


class HostTokenCreateRequest(BaseModel):
    expires_in_hours: int = Field(default=72, ge=1, le=720)


class HostTokenCreatedResponse(BaseModel):
    id: int
    token: str
    expires_at: datetime

    @field_validator("expires_at", mode="before")
    @classmethod
    def _tz_dates(cls, value: datetime) -> datetime:
        return _ensure_utc(value)


class HostTokenClaimRequest(BaseModel):
    token: str


class AdminTokenSummaryResponse(BaseModel):
    id: int
    code_type: str
    status: str
    created_at: datetime
    expires_at: datetime
    verified_at: datetime | None = None
    has_active_session: bool = False

    @field_validator("created_at", "expires_at", mode="before")
    @classmethod
    def _tz_dates(cls, value: datetime) -> datetime:
        return _ensure_utc(value)

    @field_validator("verified_at", mode="before")
    @classmethod
    def _tz_verified_at(cls, value: datetime | None) -> datetime | None:
        return _ensure_utc(value) if value is not None else None


class AdminTokenListResponse(BaseModel):
    host_tokens: list[AdminTokenSummaryResponse]
    guest_codes: list[AdminTokenSummaryResponse]


class ContributionResponse(BaseModel):
    id: int
    contributor_name: str | None
    photo_url: str
    thumbnail_url: str | None
    wish: str
    created_at: datetime

    @field_validator("created_at", mode="before")
    @classmethod
    def _tz_created_at(cls, value: datetime) -> datetime:
        return _ensure_utc(value)
