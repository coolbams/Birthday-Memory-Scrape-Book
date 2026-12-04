from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

DEFAULT_SECRET_KEY = "dev-birthday-secret-change-in-prod"
DEFAULT_ADMIN_PASSWORD = "change-me-admin"


def _parse_bool(value: str | None, default: bool) -> bool:
    if value is None:
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _parse_origins(value: str | None) -> tuple[str, ...]:
    if not value:
        return ("http://localhost:5173", "http://localhost:5174")
    origins = tuple(item.strip() for item in value.split(",") if item.strip())
    return origins or ("http://localhost:5173", "http://localhost:5174")


def _parse_optional_path(value: str | None, default: Path) -> Path | None:
    if value is None:
        return default
    stripped = value.strip()
    return Path(stripped) if stripped else None


@dataclass(frozen=True, slots=True)
class Settings:
    """Application configuration loaded from environment variables with local defaults."""

    db_path: Path = Path("data/birthday.db")
    upload_dir: Path = Path("data/uploads")
    frontend_dist_dir: Path | None = Path("frontend/dist")
    secret_key: str = DEFAULT_SECRET_KEY
    admin_username: str = "admin"
    admin_password: str = DEFAULT_ADMIN_PASSWORD
    cors_origins: tuple[str, ...] = ("http://localhost:5173", "http://localhost:5174")
    cookie_secure: bool = False
    max_upload_bytes: int = 10 * 1024 * 1024
    code_ttl_hours: int = 24
    host_token_ttl_hours: int = 72
    session_ttl_hours: int = 24
    admin_session_ttl_hours: int = 12
    rate_limit_max_attempts: int = 5
    rate_limit_window_seconds: int = 900
    default_title: str = "Happy Birthday"
    default_honoree: str = "Maya"
    default_date: str = "2026-12-03"

    @classmethod
    def from_env(cls) -> Settings:
        return cls(
            db_path=Path(os.getenv("BIRTHDAY_DB_PATH", "data/birthday.db")),
            upload_dir=Path(os.getenv("BIRTHDAY_UPLOAD_DIR", "data/uploads")),
            frontend_dist_dir=_parse_optional_path(
                os.getenv("BIRTHDAY_FRONTEND_DIST_DIR"),
                Path("frontend/dist"),
            ),
            secret_key=os.getenv("BIRTHDAY_SECRET_KEY", DEFAULT_SECRET_KEY),
            admin_username=os.getenv("BIRTHDAY_ADMIN_USERNAME", "admin"),
            admin_password=os.getenv("BIRTHDAY_ADMIN_PASSWORD", DEFAULT_ADMIN_PASSWORD),
            cors_origins=_parse_origins(os.getenv("BIRTHDAY_CORS_ORIGINS")),
            cookie_secure=_parse_bool(os.getenv("BIRTHDAY_COOKIE_SECURE"), False),
            max_upload_bytes=int(os.getenv("BIRTHDAY_MAX_UPLOAD_BYTES", str(10 * 1024 * 1024))),
            code_ttl_hours=int(os.getenv("BIRTHDAY_CODE_TTL_HOURS", "24")),
            host_token_ttl_hours=int(os.getenv("BIRTHDAY_HOST_TOKEN_TTL_HOURS", "72")),
            session_ttl_hours=int(os.getenv("BIRTHDAY_SESSION_TTL_HOURS", "24")),
            admin_session_ttl_hours=int(os.getenv("BIRTHDAY_ADMIN_SESSION_TTL_HOURS", "12")),
            rate_limit_max_attempts=int(os.getenv("BIRTHDAY_RATE_LIMIT_MAX_ATTEMPTS", "5")),
            rate_limit_window_seconds=int(os.getenv("BIRTHDAY_RATE_LIMIT_WINDOW_SECONDS", "900")),
            default_title=os.getenv("BIRTHDAY_DEFAULT_TITLE", "Happy Birthday"),
            default_honoree=os.getenv("BIRTHDAY_DEFAULT_HONOREE", "Maya"),
            default_date=os.getenv("BIRTHDAY_DEFAULT_DATE", "2026-12-03"),
        )
