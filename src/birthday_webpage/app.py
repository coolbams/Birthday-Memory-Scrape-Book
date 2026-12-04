from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator, Generator
from contextlib import asynccontextmanager
from datetime import timedelta

from fastapi import Depends, FastAPI, File, Form, HTTPException, Request, Response, UploadFile, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from .config import DEFAULT_ADMIN_PASSWORD, DEFAULT_SECRET_KEY, Settings
from .database import create_db_engine, create_session_factory, init_db, seed_default_birthday
from .images import (
    InvalidImageError,
    UploadTooLargeError,
    delete_saved_image,
    is_safe_upload_filename,
    process_and_save_image,
    read_upload_limited,
)
from .models import AccessCode, Birthday, Contribution, UserSession, utcnow
from .schemas import (
    AccessCodeCreateRequest,
    AccessCodeCreatedResponse,
    AccessCodeSummaryResponse,
    AccessCodeVerifyRequest,
    AdminLoginRequest,
    AdminTokenListResponse,
    AdminTokenSummaryResponse,
    BirthdayResponse,
    BirthdayUpdateRequest,
    ContributionResponse,
    HostTokenClaimRequest,
    HostTokenCreateRequest,
    HostTokenCreatedResponse,
    SessionResponse,
)
from .security import (
    SlidingWindowRateLimiter,
    generate_access_code,
    generate_host_token,
    generate_session_token,
    hash_access_code,
    hash_session_token,
    verify_admin_credentials,
)

SESSION_COOKIE_NAME = "birthday_session"
HOST_COOKIE_NAME = "birthday_host_session"
ADMIN_COOKIE_NAME = "birthday_admin_session"
MAX_WISH_LENGTH = 240
MAX_CONTRIBUTOR_NAME_LENGTH = 60


def _extract_client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _extract_cookie_token(request: Request, cookie_name: str) -> str | None:
    token = request.cookies.get(cookie_name)
    return token or None


def _to_contribution_response(item: Contribution) -> ContributionResponse:
    return ContributionResponse(
        id=item.id,
        contributor_name=item.contributor_name,
        photo_url=f"/uploads/photos/{item.photo_path}",
        thumbnail_url=f"/uploads/thumbs/{item.thumbnail_path}" if item.thumbnail_path else None,
        wish=item.wish,
        created_at=item.created_at,
    )


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or Settings.from_env()
    if cfg.cookie_secure and (
        cfg.secret_key == DEFAULT_SECRET_KEY or cfg.admin_password == DEFAULT_ADMIN_PASSWORD
    ):
        raise RuntimeError(
            "Production startup blocked: set BIRTHDAY_SECRET_KEY and BIRTHDAY_ADMIN_PASSWORD away from defaults when BIRTHDAY_COOKIE_SECURE=true."
        )
    engine = create_db_engine(cfg.db_path)
    session_factory = create_session_factory(engine)
    rate_limiter = SlidingWindowRateLimiter(
        max_attempts=cfg.rate_limit_max_attempts,
        window_seconds=cfg.rate_limit_window_seconds,
    )

    @asynccontextmanager
    async def lifespan(application: FastAPI) -> AsyncIterator[None]:
        (cfg.upload_dir / "photos").mkdir(parents=True, exist_ok=True)
        (cfg.upload_dir / "thumbs").mkdir(parents=True, exist_ok=True)
        init_db(engine)
        with session_factory() as db:
            birthday = seed_default_birthday(db, cfg)
            application.state.birthday_id = birthday.id
        try:
            yield
        finally:
            engine.dispose()

    application = FastAPI(
        title="Birthday Memory Scrapbook API",
        version="0.1.0",
        lifespan=lifespan,
    )
    application.state.settings = cfg
    application.state.engine = engine
    application.state.session_factory = session_factory
    application.state.rate_limiter = rate_limiter

    application.add_middleware(
        CORSMiddleware,
        allow_origins=list(cfg.cors_origins),
        allow_credentials=True,
        allow_methods=["GET", "POST", "OPTIONS"],
        allow_headers=["Content-Type"],
    )

    def get_db() -> Generator[Session]:
        with session_factory() as db:
            yield db

    def _lookup_session(db: Session, token: str | None, role: str | None = None) -> UserSession | None:
        if not token:
            return None
        now = utcnow()
        token_hash = hash_session_token(token)
        stmt = select(UserSession).where(
            UserSession.birthday_id == application.state.birthday_id,
            UserSession.token_hash == token_hash,
            UserSession.revoked_at.is_(None),
            UserSession.expires_at > now,
        )
        if role is not None:
            stmt = stmt.where(UserSession.role == role)
        return db.scalar(stmt)

    def get_active_session(
        request: Request,
        db: Session = Depends(get_db),
    ) -> UserSession | None:
        return _lookup_session(db, _extract_cookie_token(request, SESSION_COOKIE_NAME), role="guest")

    def get_active_host_session(
        request: Request,
        db: Session = Depends(get_db),
    ) -> UserSession | None:
        return _lookup_session(db, _extract_cookie_token(request, HOST_COOKIE_NAME), role="host")

    def get_active_admin_session(
        request: Request,
        db: Session = Depends(get_db),
    ) -> UserSession | None:
        return _lookup_session(db, _extract_cookie_token(request, ADMIN_COOKIE_NAME), role="admin")

    def require_host_access(
        host_session: UserSession | None = Depends(get_active_host_session),
        admin_session: UserSession | None = Depends(get_active_admin_session),
    ) -> None:
        if host_session is not None or admin_session is not None:
            return
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Host authorization required.",
        )

    def require_admin_session(
        admin_session: UserSession | None = Depends(get_active_admin_session),
    ) -> UserSession:
        if admin_session is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Admin authentication required.",
            )
        return admin_session

    def require_contributor_session(
        guest_session: UserSession | None = Depends(get_active_session),
        host_session: UserSession | None = Depends(get_active_host_session),
        admin_session: UserSession | None = Depends(get_active_admin_session),
    ) -> UserSession:
        active = guest_session or host_session or admin_session
        if active is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Enter a valid invite code to add a memory.",
            )
        return active

    @application.get("/api/health")
    def health() -> dict[str, str]:
        return {"status": "ok"}

    @application.get("/api/birthday", response_model=BirthdayResponse)
    def get_birthday(db: Session = Depends(get_db)) -> BirthdayResponse:
        birthday = db.get(Birthday, application.state.birthday_id)
        if birthday is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Birthday not found.")
        return BirthdayResponse(
            id=birthday.id,
            title=birthday.title,
            honoree_name=birthday.honoree_name,
            birthday_date=birthday.birthday_date,
            created_at=birthday.created_at,
        )

    @application.post(
        "/api/admin/birthday",
        response_model=BirthdayResponse,
        dependencies=[Depends(require_admin_session)],
    )
    def update_birthday_details(
        payload: BirthdayUpdateRequest,
        db: Session = Depends(get_db),
    ) -> BirthdayResponse:
        birthday = db.get(Birthday, application.state.birthday_id)
        if birthday is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Birthday not found.")
        birthday.honoree_name = payload.honoree_name
        birthday.birthday_date = payload.birthday_date
        db.commit()
        db.refresh(birthday)
        return BirthdayResponse(
            id=birthday.id,
            title=birthday.title,
            honoree_name=birthday.honoree_name,
            birthday_date=birthday.birthday_date,
            created_at=birthday.created_at,
        )

    @application.post(
        "/api/access-codes",
        response_model=AccessCodeCreatedResponse,
        status_code=status.HTTP_201_CREATED,
        dependencies=[Depends(require_host_access)],
    )
    def create_access_code(
        payload: AccessCodeCreateRequest | None = None,
        db: Session = Depends(get_db),
    ) -> AccessCodeCreatedResponse:
        ttl_hours = payload.expires_in_hours if payload else cfg.code_ttl_hours
        now = utcnow()
        raw_code = generate_access_code()
        record = AccessCode(
            birthday_id=application.state.birthday_id,
            code_hash=hash_access_code(raw_code, cfg.secret_key),
            code_type="guest",
            status="pending",
            created_at=now,
            expires_at=now + timedelta(hours=ttl_hours),
        )
        db.add(record)
        db.commit()
        db.refresh(record)
        return AccessCodeCreatedResponse(
            id=record.id,
            code=raw_code,
            status=record.status,
            created_at=record.created_at,
            expires_at=record.expires_at,
        )

    @application.get(
        "/api/access-codes",
        response_model=list[AccessCodeSummaryResponse],
        dependencies=[Depends(require_host_access)],
    )
    def list_access_codes(db: Session = Depends(get_db)) -> list[AccessCodeSummaryResponse]:
        now = utcnow()
        rows = db.scalars(
            select(AccessCode)
            .where(
                AccessCode.birthday_id == application.state.birthday_id,
                AccessCode.code_type == "guest",
            )
            .order_by(AccessCode.created_at.desc(), AccessCode.id.desc())
        ).all()
        summaries: list[AccessCodeSummaryResponse] = []
        for row in rows:
            effective_status = (
                "expired"
                if row.status == "pending" and row.expires_at <= now
                else row.status
            )
            summaries.append(
                AccessCodeSummaryResponse(
                    id=row.id,
                    status=effective_status,
                    created_at=row.created_at,
                    expires_at=row.expires_at,
                    verified_at=row.verified_at,
                )
            )
        return summaries

    @application.post(
        "/api/access-codes/{code_id}/revoke",
        response_model=AccessCodeSummaryResponse,
        dependencies=[Depends(require_host_access)],
    )
    def revoke_access_code(code_id: int, db: Session = Depends(get_db)) -> AccessCodeSummaryResponse:
        result = db.execute(
            update(AccessCode)
            .where(
                AccessCode.id == code_id,
                AccessCode.birthday_id == application.state.birthday_id,
                AccessCode.code_type == "guest",
                AccessCode.status == "pending",
            )
            .values(status="revoked")
        )
        db.commit()
        row = db.scalar(
            select(AccessCode).where(
                AccessCode.id == code_id,
                AccessCode.birthday_id == application.state.birthday_id,
                AccessCode.code_type == "guest",
            )
        )
        if row is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Access code not found.")
        if result.rowcount != 1:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Cannot revoke an access code with status '{row.status}'.",
            )
        return AccessCodeSummaryResponse(
            id=row.id,
            status=row.status,
            created_at=row.created_at,
            expires_at=row.expires_at,
            verified_at=row.verified_at,
        )

    @application.post("/api/access-codes/verify", response_model=SessionResponse)
    def verify_access_code(
        payload: AccessCodeVerifyRequest,
        request: Request,
        response: Response,
        db: Session = Depends(get_db),
    ) -> SessionResponse:
        client_ip = _extract_client_ip(request)
        allowed, retry_after = rate_limiter.check_allowed(client_ip)
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many failed invite code attempts. Try again later.",
                headers={"Retry-After": str(retry_after)},
            )

        now = utcnow()
        code_digest = hash_access_code(payload.code, cfg.secret_key)

        # Run UPDATE as the first DML statement in a fresh write transaction so SQLite serializes concurrent requests atomically.
        claimed_id = db.execute(
            update(AccessCode)
            .where(
                AccessCode.birthday_id == application.state.birthday_id,
                AccessCode.code_hash == code_digest,
                AccessCode.code_type == "guest",
                AccessCode.status == "pending",
                AccessCode.expires_at > now,
            )
            .values(status="verified", verified_at=now)
            .returning(AccessCode.id)
        ).scalar_one_or_none()

        if claimed_id is None:
            db.rollback()
            rate_limiter.record_failure(client_ip)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid, expired, or already used invite code.",
            )

        rate_limiter.reset(client_ip)
        raw_token = generate_session_token()
        expires_at = now + timedelta(hours=cfg.session_ttl_hours)
        guest_session = UserSession(
            birthday_id=application.state.birthday_id,
            token_hash=hash_session_token(raw_token),
            role="guest",
            source_code_id=claimed_id,
            created_at=now,
            expires_at=expires_at,
        )
        db.add(guest_session)
        db.commit()

        response.set_cookie(
            key=SESSION_COOKIE_NAME,
            value=raw_token,
            httponly=True,
            samesite="lax",
            secure=cfg.cookie_secure,
            max_age=cfg.session_ttl_hours * 3600,
            path="/",
        )
        return SessionResponse(
            authenticated=True,
            expires_at=expires_at,
            role="guest",
        )

    @application.get("/api/session", response_model=SessionResponse)
    def get_session(
        active_session: UserSession | None = Depends(get_active_session),
    ) -> SessionResponse:
        if active_session is None:
            return SessionResponse(authenticated=False, expires_at=None)
        return SessionResponse(
            authenticated=True,
            expires_at=active_session.expires_at,
            role=active_session.role,
        )

    @application.post("/api/session/logout", response_model=SessionResponse)
    def logout_session(
        request: Request,
        response: Response,
        db: Session = Depends(get_db),
    ) -> SessionResponse:
        token = _extract_cookie_token(request, SESSION_COOKIE_NAME)
        if token:
            db.execute(
                update(UserSession)
                .where(
                    UserSession.birthday_id == application.state.birthday_id,
                    UserSession.token_hash == hash_session_token(token),
                    UserSession.role == "guest",
                    UserSession.revoked_at.is_(None),
                )
                .values(revoked_at=utcnow())
            )
            db.commit()
        response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")
        return SessionResponse(authenticated=False, expires_at=None)

    @application.post("/api/host/claim", response_model=SessionResponse)
    def claim_host_token(
        payload: HostTokenClaimRequest,
        request: Request,
        response: Response,
        db: Session = Depends(get_db),
    ) -> SessionResponse:
        client_ip = f"host:{_extract_client_ip(request)}"
        allowed, retry_after = rate_limiter.check_allowed(client_ip)
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many failed host invite attempts. Try again later.",
                headers={"Retry-After": str(retry_after)},
            )

        trimmed = payload.token.strip()
        if not trimmed:
            rate_limiter.record_failure(client_ip)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="This host invite link is invalid, expired, or has already been used.",
            )

        now = utcnow()
        token_digest = hash_access_code(trimmed, cfg.secret_key)
        claimed = db.execute(
            update(AccessCode)
            .where(
                AccessCode.birthday_id == application.state.birthday_id,
                AccessCode.code_hash == token_digest,
                AccessCode.code_type == "host",
                AccessCode.status == "pending",
                AccessCode.expires_at > now,
            )
            .values(status="verified", verified_at=now)
            .returning(AccessCode.id, AccessCode.expires_at)
        ).first()

        if claimed is None:
            db.rollback()
            rate_limiter.record_failure(client_ip)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="This host invite link is invalid, expired, or has already been used.",
            )

        claimed_id, token_expires_at = claimed
        rate_limiter.reset(client_ip)
        raw_session = generate_session_token()
        host_session = UserSession(
            birthday_id=application.state.birthday_id,
            token_hash=hash_session_token(raw_session),
            role="host",
            source_code_id=claimed_id,
            created_at=now,
            expires_at=token_expires_at,
        )
        db.add(host_session)
        db.commit()

        max_age = max(60, int((token_expires_at - now).total_seconds()))
        response.set_cookie(
            key=HOST_COOKIE_NAME,
            value=raw_session,
            httponly=True,
            samesite="lax",
            secure=cfg.cookie_secure,
            max_age=max_age,
            path="/",
        )
        return SessionResponse(authenticated=True, expires_at=token_expires_at, role="host")

    @application.get("/api/host/session", response_model=SessionResponse)
    def get_host_session(
        host_session: UserSession | None = Depends(get_active_host_session),
    ) -> SessionResponse:
        if host_session is None:
            return SessionResponse(authenticated=False, expires_at=None)
        return SessionResponse(
            authenticated=True,
            expires_at=host_session.expires_at,
            role=host_session.role,
        )

    @application.post("/api/host/logout", response_model=SessionResponse)
    def logout_host_session(
        request: Request,
        response: Response,
        db: Session = Depends(get_db),
    ) -> SessionResponse:
        token = _extract_cookie_token(request, HOST_COOKIE_NAME)
        if token:
            db.execute(
                update(UserSession)
                .where(
                    UserSession.birthday_id == application.state.birthday_id,
                    UserSession.token_hash == hash_session_token(token),
                    UserSession.role == "host",
                    UserSession.revoked_at.is_(None),
                )
                .values(revoked_at=utcnow())
            )
            db.commit()
        response.delete_cookie(key=HOST_COOKIE_NAME, path="/")
        return SessionResponse(authenticated=False, expires_at=None)

    @application.post("/api/admin/login", response_model=SessionResponse)
    def admin_login(
        payload: AdminLoginRequest,
        request: Request,
        response: Response,
        db: Session = Depends(get_db),
    ) -> SessionResponse:
        client_ip = f"admin:{_extract_client_ip(request)}"
        allowed, retry_after = rate_limiter.check_allowed(client_ip)
        if not allowed:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many failed login attempts. Try again later.",
                headers={"Retry-After": str(retry_after)},
            )

        if not verify_admin_credentials(
            payload.username.strip(),
            payload.password,
            cfg.admin_username,
            cfg.admin_password,
        ):
            rate_limiter.record_failure(client_ip)
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid username or password.",
            )

        rate_limiter.reset(client_ip)
        now = utcnow()
        raw_session = generate_session_token()
        expires_at = now + timedelta(hours=cfg.admin_session_ttl_hours)
        admin_session = UserSession(
            birthday_id=application.state.birthday_id,
            token_hash=hash_session_token(raw_session),
            role="admin",
            created_at=now,
            expires_at=expires_at,
        )
        db.add(admin_session)
        db.commit()

        response.set_cookie(
            key=ADMIN_COOKIE_NAME,
            value=raw_session,
            httponly=True,
            samesite="lax",
            secure=cfg.cookie_secure,
            max_age=cfg.admin_session_ttl_hours * 3600,
            path="/",
        )
        return SessionResponse(authenticated=True, expires_at=expires_at, role="admin")

    @application.get("/api/admin/session", response_model=SessionResponse)
    def get_admin_session(
        admin_session: UserSession | None = Depends(get_active_admin_session),
    ) -> SessionResponse:
        if admin_session is None:
            return SessionResponse(authenticated=False, expires_at=None)
        return SessionResponse(
            authenticated=True,
            expires_at=admin_session.expires_at,
            role=admin_session.role,
        )

    @application.post("/api/admin/logout", response_model=SessionResponse)
    def logout_admin_session(
        request: Request,
        response: Response,
        db: Session = Depends(get_db),
    ) -> SessionResponse:
        token = _extract_cookie_token(request, ADMIN_COOKIE_NAME)
        if token:
            db.execute(
                update(UserSession)
                .where(
                    UserSession.birthday_id == application.state.birthday_id,
                    UserSession.token_hash == hash_session_token(token),
                    UserSession.role == "admin",
                    UserSession.revoked_at.is_(None),
                )
                .values(revoked_at=utcnow())
            )
            db.commit()
        response.delete_cookie(key=ADMIN_COOKIE_NAME, path="/")
        return SessionResponse(authenticated=False, expires_at=None)

    @application.post(
        "/api/admin/host-tokens",
        response_model=HostTokenCreatedResponse,
        status_code=status.HTTP_201_CREATED,
        dependencies=[Depends(require_admin_session)],
    )
    def create_host_token(
        payload: HostTokenCreateRequest | None = None,
        db: Session = Depends(get_db),
    ) -> HostTokenCreatedResponse:
        ttl_hours = payload.expires_in_hours if payload else cfg.host_token_ttl_hours
        now = utcnow()
        raw_token = generate_host_token()
        record = AccessCode(
            birthday_id=application.state.birthday_id,
            code_hash=hash_access_code(raw_token, cfg.secret_key),
            code_type="host",
            status="pending",
            created_at=now,
            expires_at=now + timedelta(hours=ttl_hours),
        )
        db.add(record)
        db.commit()
        db.refresh(record)
        return HostTokenCreatedResponse(
            id=record.id,
            token=raw_token,
            expires_at=record.expires_at,
        )

    @application.get(
        "/api/admin/tokens",
        response_model=AdminTokenListResponse,
        dependencies=[Depends(require_admin_session)],
    )
    def list_admin_tokens(db: Session = Depends(get_db)) -> AdminTokenListResponse:
        now = utcnow()
        rows = db.scalars(
            select(AccessCode)
            .where(AccessCode.birthday_id == application.state.birthday_id)
            .order_by(AccessCode.created_at.desc(), AccessCode.id.desc())
        ).all()
        active_source_ids = set(
            db.scalars(
                select(UserSession.source_code_id).where(
                    UserSession.birthday_id == application.state.birthday_id,
                    UserSession.source_code_id.is_not(None),
                    UserSession.revoked_at.is_(None),
                    UserSession.expires_at > now,
                )
            ).all()
        )
        host_tokens: list[AdminTokenSummaryResponse] = []
        guest_codes: list[AdminTokenSummaryResponse] = []
        for row in rows:
            effective_status = (
                "expired"
                if row.status == "pending" and row.expires_at <= now
                else row.status
            )
            summary = AdminTokenSummaryResponse(
                id=row.id,
                code_type=row.code_type,
                status=effective_status,
                created_at=row.created_at,
                expires_at=row.expires_at,
                verified_at=row.verified_at,
                has_active_session=row.id in active_source_ids,
            )
            if row.code_type == "host":
                host_tokens.append(summary)
            else:
                guest_codes.append(summary)
        return AdminTokenListResponse(host_tokens=host_tokens, guest_codes=guest_codes)

    @application.post(
        "/api/admin/tokens/{code_id}/revoke",
        response_model=AdminTokenSummaryResponse,
        dependencies=[Depends(require_admin_session)],
    )
    def revoke_admin_token(code_id: int, db: Session = Depends(get_db)) -> AdminTokenSummaryResponse:
        now = utcnow()
        # Run UPDATE as the first DML statement so SQLite serializes concurrent writes cleanly under WAL.
        result = db.execute(
            update(AccessCode)
            .where(
                AccessCode.id == code_id,
                AccessCode.birthday_id == application.state.birthday_id,
                AccessCode.status != "revoked",
            )
            .values(status="revoked")
        )
        if result.rowcount == 1:
            db.execute(
                update(UserSession)
                .where(
                    UserSession.birthday_id == application.state.birthday_id,
                    UserSession.source_code_id == code_id,
                    UserSession.revoked_at.is_(None),
                )
                .values(revoked_at=now)
            )
        db.commit()

        row = db.scalar(
            select(AccessCode).where(
                AccessCode.id == code_id,
                AccessCode.birthday_id == application.state.birthday_id,
            )
        )
        if row is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Token not found.")
        if result.rowcount != 1:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="Token is already revoked.",
            )
        return AdminTokenSummaryResponse(
            id=row.id,
            code_type=row.code_type,
            status=row.status,
            created_at=row.created_at,
            expires_at=row.expires_at,
            verified_at=row.verified_at,
            has_active_session=False,
        )

    @application.get("/api/contributions", response_model=list[ContributionResponse])
    def list_contributions(db: Session = Depends(get_db)) -> list[ContributionResponse]:
        rows = db.scalars(
            select(Contribution)
            .where(Contribution.birthday_id == application.state.birthday_id)
            .order_by(Contribution.created_at.desc(), Contribution.id.desc())
        ).all()
        return [_to_contribution_response(row) for row in rows]

    @application.post(
        "/api/contributions",
        response_model=ContributionResponse,
        status_code=status.HTTP_201_CREATED,
    )
    async def create_contribution(
        photo: UploadFile = File(...),
        wish: str = Form(...),
        contributor_name: str | None = Form(default=None),
        _contributor_session: UserSession = Depends(require_contributor_session),
        db: Session = Depends(get_db),
    ) -> ContributionResponse:
        trimmed_wish = wish.strip()
        if not trimmed_wish or len(trimmed_wish) > MAX_WISH_LENGTH:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Birthday wish must be between 1 and {MAX_WISH_LENGTH} characters.",
            )

        trimmed_name = contributor_name.strip() if contributor_name else None
        if trimmed_name == "":
            trimmed_name = None
        if trimmed_name and len(trimmed_name) > MAX_CONTRIBUTOR_NAME_LENGTH:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
                detail=f"Contributor name must be {MAX_CONTRIBUTOR_NAME_LENGTH} characters or fewer.",
            )

        try:
            raw_bytes = await read_upload_limited(photo, cfg.max_upload_bytes)
        except UploadTooLargeError as exc:
            raise HTTPException(
                status_code=status.HTTP_413_CONTENT_TOO_LARGE,
                detail=str(exc),
            ) from exc
        except InvalidImageError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            ) from exc
        finally:
            await photo.close()

        try:
            saved = await asyncio.to_thread(process_and_save_image, raw_bytes, cfg.upload_dir)
        except InvalidImageError as exc:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=str(exc),
            ) from exc

        contribution = Contribution(
            birthday_id=application.state.birthday_id,
            contributor_name=trimmed_name,
            photo_path=saved.photo_filename,
            thumbnail_path=saved.thumbnail_filename,
            wish=trimmed_wish,
            created_at=utcnow(),
        )
        try:
            db.add(contribution)
            db.commit()
            db.refresh(contribution)
        except Exception:
            db.rollback()
            delete_saved_image(cfg.upload_dir, saved)
            raise

        return _to_contribution_response(contribution)

    @application.get("/uploads/{kind}/{filename}")
    def serve_uploaded_image(kind: str, filename: str) -> FileResponse:
        if kind not in {"photos", "thumbs"} or not is_safe_upload_filename(filename):
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image not found.")

        file_path = cfg.upload_dir / kind / filename
        if not file_path.is_file():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Image not found.")

        return FileResponse(
            path=file_path,
            headers={"Cache-Control": "public, max-age=31536000, immutable"},
        )

    if cfg.frontend_dist_dir is not None:
        dist_root = cfg.frontend_dist_dir.resolve()
        index_file = dist_root / "index.html"
        if index_file.is_file():

            @application.get("/{full_path:path}", include_in_schema=False)
            def serve_frontend(full_path: str) -> FileResponse:
                if (
                    full_path == "api"
                    or full_path.startswith("api/")
                    or full_path == "uploads"
                    or full_path.startswith("uploads/")
                ):
                    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")

                if full_path:
                    candidate = (dist_root / full_path).resolve()
                    if candidate.is_relative_to(dist_root) and candidate.is_file():
                        headers = (
                            {"Cache-Control": "public, max-age=31536000, immutable"}
                            if full_path.startswith("assets/")
                            else None
                        )
                        return FileResponse(path=candidate, headers=headers)

                if full_path.rstrip("/") in {"", "host", "bd-admin"}:
                    return FileResponse(path=index_file, headers={"Cache-Control": "no-cache"})

                raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found.")

    return application


app = create_app()
