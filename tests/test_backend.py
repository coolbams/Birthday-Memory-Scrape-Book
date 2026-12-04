from __future__ import annotations

import asyncio
import sqlite3
from dataclasses import replace
from datetime import timedelta
from io import BytesIO
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from birthday_webpage.app import create_app
from birthday_webpage.config import DEFAULT_ADMIN_PASSWORD, DEFAULT_SECRET_KEY, Settings
from birthday_webpage.database import create_db_engine, init_db
from birthday_webpage.models import AccessCode, utcnow
from birthday_webpage.security import SlidingWindowRateLimiter, hash_access_code

ADMIN_USERNAME = "test-admin"
ADMIN_PASSWORD = "test-admin-password"
SECRET_KEY = "test-hmac-secret"


def make_settings(tmp_path: Path, **overrides: object) -> Settings:
    base = Settings(
        db_path=tmp_path / "data" / "birthday.db",
        upload_dir=tmp_path / "data" / "uploads",
        secret_key=SECRET_KEY,
        admin_username=ADMIN_USERNAME,
        admin_password=ADMIN_PASSWORD,
        max_upload_bytes=1_048_576,
        rate_limit_max_attempts=5,
        rate_limit_window_seconds=900,
    )
    return replace(base, **overrides)  # type: ignore[arg-type]


def make_image_bytes(fmt: str, size: tuple[int, int] = (320, 240), mode: str = "RGB") -> bytes:
    buf = BytesIO()
    img = Image.new(mode, size, color=(120, 82, 58) if mode == "RGB" else (120, 82, 58, 200))
    img.save(buf, format=fmt)
    return buf.getvalue()


def login_as_admin(client: TestClient) -> None:
    res = client.post(
        "/api/admin/login",
        json={"username": ADMIN_USERNAME, "password": ADMIN_PASSWORD},
    )
    assert res.status_code == 200


def create_invite_code(client: TestClient, expires_in_hours: int = 24) -> tuple[int, str]:
    login_as_admin(client)
    res = client.post(
        "/api/access-codes",
        json={"expires_in_hours": expires_in_hours},
    )
    assert res.status_code == 201
    body = res.json()
    assert client.post("/api/admin/logout").status_code == 200
    return body["id"], body["code"]


def test_health_and_seeded_birthday(tmp_path: Path) -> None:
    app = create_app(make_settings(tmp_path))
    with TestClient(app) as client:
        health = client.get("/api/health")
        assert health.status_code == 200
        assert health.json() == {"status": "ok"}

        birthday = client.get("/api/birthday")
        assert birthday.status_code == 200
        data = birthday.json()
        assert data["title"] == "Happy Birthday"
        assert data["honoree_name"] == "Maya"
        assert data["birthday_date"] == "2026-12-03"


def test_host_or_admin_session_required_for_code_management(tmp_path: Path) -> None:
    app = create_app(make_settings(tmp_path))
    with TestClient(app) as client:
        assert client.post("/api/access-codes").status_code == 403
        assert client.post("/api/access-codes", headers={"X-Host-Key": "dev-host-key-change-in-prod"}).status_code == 403
        assert client.get("/api/access-codes").status_code == 403
        assert client.post("/api/access-codes/1/revoke").status_code == 403


def test_single_use_code_verification_and_reuse_rejected(tmp_path: Path) -> None:
    app = create_app(make_settings(tmp_path))
    with TestClient(app) as client, TestClient(app) as admin_client:
        code_id, code = create_invite_code(client)
        assert len(code) == 6 and code.isdigit()

        unauth = client.get("/api/session")
        assert unauth.status_code == 200
        assert unauth.json()["authenticated"] is False

        first = client.post("/api/access-codes/verify", json={"code": code})
        assert first.status_code == 200
        assert first.json()["authenticated"] is True
        assert "token" not in first.json()

        second = client.post("/api/access-codes/verify", json={"code": code})
        assert second.status_code == 401

        # Verified code cannot be revoked via guest-code revoke endpoint
        login_as_admin(admin_client)
        revoke = admin_client.post(f"/api/access-codes/{code_id}/revoke")
        assert revoke.status_code == 409


def test_expired_and_revoked_codes_rejected(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    app = create_app(settings)
    with TestClient(app) as client, TestClient(app) as admin_client:
        login_as_admin(admin_client)
        # Revoked code
        revoked_id, revoked_code = create_invite_code(client)
        rev_res = admin_client.post(f"/api/access-codes/{revoked_id}/revoke")
        assert rev_res.status_code == 200
        assert rev_res.json()["status"] == "revoked"
        assert client.post("/api/access-codes/verify", json={"code": revoked_code}).status_code == 401

        # Expired code inserted directly via session factory
        expired_code = "654321"
        with app.state.session_factory() as db:
            db.add(
                AccessCode(
                    birthday_id=app.state.birthday_id,
                    code_hash=hash_access_code(expired_code, SECRET_KEY),
                    status="pending",
                    created_at=utcnow() - timedelta(hours=48),
                    expires_at=utcnow() - timedelta(hours=1),
                )
            )
            db.commit()

        assert client.post("/api/access-codes/verify", json={"code": expired_code}).status_code == 401

        listed = admin_client.get("/api/access-codes").json()
        statuses = {item["status"] for item in listed}
        assert {"revoked", "expired"}.issubset(statuses)


def test_concurrent_code_verification_allows_only_one_winner(tmp_path: Path) -> None:
    app = create_app(make_settings(tmp_path))
    with TestClient(app) as client:
        _, code = create_invite_code(client)

        async def fire_concurrent() -> list[int]:
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as async_client:
                responses = await asyncio.gather(
                    *[
                        async_client.post("/api/access-codes/verify", json={"code": code})
                        for _ in range(8)
                    ]
                )
            return [r.status_code for r in responses]

        statuses = asyncio.run(fire_concurrent())
        assert statuses.count(200) == 1
        assert statuses.count(401) == 7


def test_rate_limiting_blocks_after_max_failed_attempts(tmp_path: Path) -> None:
    app = create_app(make_settings(tmp_path, rate_limit_max_attempts=5))
    with TestClient(app) as client:
        for i in range(5):
            res = client.post("/api/access-codes/verify", json={"code": f"00000{i}"})
            assert res.status_code == 401

        blocked = client.post("/api/access-codes/verify", json={"code": "999999"})
        assert blocked.status_code == 429
        assert "Retry-After" in blocked.headers

        # Forged X-Forwarded-For header cannot bypass rate limiting
        spoofed = client.post(
            "/api/access-codes/verify",
            headers={"X-Forwarded-For": "203.0.113.99"},
            json={"code": "999999"},
        )
        assert spoofed.status_code == 429

    # Rate limiter prunes expired buckets instead of leaking keys
    limiter = SlidingWindowRateLimiter(max_attempts=2, window_seconds=1)
    assert limiter.check_allowed("1.2.3.4") == (True, 0)
    assert "1.2.3.4" not in limiter._attempts
    limiter.record_failure("1.2.3.4")
    limiter._attempts["1.2.3.4"][0] -= 5.0
    assert limiter.check_allowed("1.2.3.4") == (True, 0)
    assert "1.2.3.4" not in limiter._attempts


def test_session_logout_revokes_token(tmp_path: Path) -> None:
    app = create_app(make_settings(tmp_path))
    with TestClient(app) as client:
        _, code = create_invite_code(client)
        assert client.post("/api/access-codes/verify", json={"code": code}).status_code == 200
        assert client.get("/api/session").json()["authenticated"] is True

        logout = client.post("/api/session/logout")
        assert logout.status_code == 200
        assert logout.json()["authenticated"] is False
        assert client.get("/api/session").json()["authenticated"] is False

        upload = client.post(
            "/api/contributions",
            data={"wish": "Happy birthday!"},
            files={"photo": ("pic.jpg", make_image_bytes("JPEG"), "image/jpeg")},
        )
        assert upload.status_code == 401


def test_upload_jpeg_png_webp_resizing_and_sqlite_paths(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)
    app = create_app(settings)
    with TestClient(app) as client:
        _, code = create_invite_code(client)
        assert client.post("/api/access-codes/verify", json={"code": code}).status_code == 200

        # 1. Oversized JPEG -> resized to <= 1600px photo & <= 600px thumbnail, safe UUID name
        large_jpeg = make_image_bytes("JPEG", size=(2400, 1800))
        r1 = client.post(
            "/api/contributions",
            data={"wish": "Wishing you endless joy!", "contributor_name": "Hannah"},
            files={"photo": ("../../evil-name.jpg", large_jpeg, "image/jpeg")},
        )
        assert r1.status_code == 201
        c1 = r1.json()
        assert c1["contributor_name"] == "Hannah"
        assert "evil" not in c1["photo_url"]
        assert c1["photo_url"].startswith("/uploads/photos/")
        assert c1["thumbnail_url"].startswith("/uploads/thumbs/")

        photo_res = client.get(c1["photo_url"])
        thumb_res = client.get(c1["thumbnail_url"])
        assert photo_res.status_code == 200
        assert thumb_res.status_code == 200

        with Image.open(BytesIO(photo_res.content)) as saved_main:
            assert max(saved_main.size) == 1600
        with Image.open(BytesIO(thumb_res.content)) as saved_thumb:
            assert max(saved_thumb.size) == 600

        # 2. PNG with alpha
        r2 = client.post(
            "/api/contributions",
            data={"wish": "Cheers to another year!"},
            files={"photo": ("toast.png", make_image_bytes("PNG", (640, 480), "RGBA"), "image/png")},
        )
        assert r2.status_code == 201
        assert r2.json()["photo_url"].endswith(".png")
        assert r2.json()["contributor_name"] is None

        # 3. WebP
        r3 = client.post(
            "/api/contributions",
            data={"wish": "Best picnic afternoon", "contributor_name": "Naomi"},
            files={"photo": ("picnic.webp", make_image_bytes("WEBP", (640, 480), "RGBA"), "image/webp")},
        )
        assert r3.status_code == 201
        assert r3.json()["photo_url"].endswith(".webp")

        # Verify SQLite stores paths only (never image binaries)
        conn = sqlite3.connect(settings.db_path)
        rows = conn.execute("SELECT photo_path, thumbnail_path FROM contributions").fetchall()
        conn.close()
        assert len(rows) == 3
        for photo_path, thumb_path in rows:
            assert isinstance(photo_path, str) and len(photo_path) == 36 or len(photo_path) == 37
            assert isinstance(thumb_path, str)


def test_upload_validation_and_security_rejections(tmp_path: Path) -> None:
    app = create_app(make_settings(tmp_path, max_upload_bytes=1200))
    with TestClient(app) as client:
        # Unauthenticated rejected
        unauth = client.post(
            "/api/contributions",
            data={"wish": "Missing session"},
            files={"photo": ("ok.jpg", make_image_bytes("JPEG"), "image/jpeg")},
        )
        assert unauth.status_code == 401

        _, code = create_invite_code(client)
        assert client.post("/api/access-codes/verify", json={"code": code}).status_code == 200

        # Fake text disguised as JPEG -> 400
        fake = client.post(
            "/api/contributions",
            data={"wish": "Nice try"},
            files={"photo": ("script.jpg", b"not really a jpeg image", "image/jpeg")},
        )
        assert fake.status_code == 400

        # Oversized payload -> 413
        too_big = client.post(
            "/api/contributions",
            data={"wish": "Huge file"},
            files={"photo": ("huge.png", b"\x89PNG\r\n\x1a\n" + b"0" * 2000, "image/png")},
        )
        assert too_big.status_code == 413

        # Blank wish -> 422
        blank_wish = client.post(
            "/api/contributions",
            data={"wish": "   "},
            files={"photo": ("ok.jpg", make_image_bytes("JPEG", (120, 120)), "image/jpeg")},
        )
        assert blank_wish.status_code == 422

        # Path traversal / invalid asset paths -> 404
        assert client.get("/uploads/photos/../../etc/passwd").status_code == 404
        assert client.get("/uploads/other/abc.jpg").status_code == 404
        assert client.get("/uploads/photos/not-a-uuid.jpg").status_code == 404


def test_contributions_and_photos_persist_across_restarts(tmp_path: Path) -> None:
    settings = make_settings(tmp_path)

    app_one = create_app(settings)
    with TestClient(app_one) as client_one:
        _, code = create_invite_code(client_one)
        assert client_one.post("/api/access-codes/verify", json={"code": code}).status_code == 200
        created = client_one.post(
            "/api/contributions",
            data={"wish": "Persisted memory", "contributor_name": "Clara"},
            files={"photo": ("cake.jpg", make_image_bytes("JPEG", (400, 300)), "image/jpeg")},
        )
        assert created.status_code == 201
        photo_url = created.json()["photo_url"]

    # Simulate fresh server restart against the same SQLite DB & upload directory
    app_two = create_app(settings)
    with TestClient(app_two) as client_two:
        listed = client_two.get("/api/contributions")
        assert listed.status_code == 200
        items = listed.json()
        assert len(items) == 1
        assert items[0]["wish"] == "Persisted memory"
        assert items[0]["contributor_name"] == "Clara"
        assert items[0]["photo_url"] == photo_url
        assert client_two.get(photo_url).status_code == 200


def test_admin_login_host_token_generation_and_rate_limit(tmp_path: Path) -> None:
    app = create_app(
        make_settings(
            tmp_path,
            admin_username="birthday-admin",
            admin_password="super-secret-password",
            rate_limit_max_attempts=2,
        )
    )
    with TestClient(app) as client:
        # Unauthenticated admin requests are rejected
        assert client.get("/api/admin/session").json() == {
            "authenticated": False,
            "expires_at": None,
            "role": None,
        }
        assert client.post("/api/admin/host-tokens", json={"expires_in_hours": 24}).status_code == 401
        assert client.get("/api/admin/tokens").status_code == 401

        # Rate-limit admin login failures
        for _ in range(2):
            bad = client.post(
                "/api/admin/login",
                json={"username": "birthday-admin", "password": "wrong-password"},
            )
            assert bad.status_code == 401
        limited = client.post(
            "/api/admin/login",
            json={"username": "birthday-admin", "password": "super-secret-password"},
        )
        assert limited.status_code == 429

    # Fresh app instance checks valid login + token minting + listing
    app_two = create_app(
        make_settings(
            tmp_path,
            admin_username="birthday-admin",
            admin_password="super-secret-password",
        )
    )
    with TestClient(app_two) as client:
        ok = client.post(
            "/api/admin/login",
            json={"username": "birthday-admin", "password": "super-secret-password"},
        )
        assert ok.status_code == 200
        assert ok.json()["authenticated"] is True
        assert ok.json()["role"] == "admin"

        created = client.post("/api/admin/host-tokens", json={"expires_in_hours": 48})
        assert created.status_code == 201
        token_data = created.json()
        assert len(token_data["token"]) >= 20

        listed = client.get("/api/admin/tokens")
        assert listed.status_code == 200
        body = listed.json()
        assert len(body["host_tokens"]) == 1
        assert body["host_tokens"][0]["id"] == token_data["id"]
        assert body["host_tokens"][0]["code_type"] == "host"
        assert body["host_tokens"][0]["status"] == "pending"
        assert body["host_tokens"][0]["has_active_session"] is False

        assert client.post("/api/admin/logout").status_code == 200
        assert client.get("/api/admin/session").json()["authenticated"] is False


def test_atomic_host_token_claim_and_concurrent_race(tmp_path: Path) -> None:
    app = create_app(
        make_settings(
            tmp_path,
            admin_username="admin",
            admin_password="pw",
        )
    )

    async def run_race() -> None:
        async with app.router.lifespan_context(app):
            transport = httpx.ASGITransport(app=app)
            async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as admin_client:
                assert (
                    await admin_client.post("/api/admin/login", json={"username": "admin", "password": "pw"})
                ).status_code == 200
                token_res = await admin_client.post("/api/admin/host-tokens", json={"expires_in_hours": 12})
                assert token_res.status_code == 201
                raw_token = token_res.json()["token"]

            async with (
                httpx.AsyncClient(transport=transport, base_url="http://testserver") as host_a,
                httpx.AsyncClient(transport=transport, base_url="http://testserver") as host_b,
            ):
                r_a, r_b = await asyncio.gather(
                    host_a.post("/api/host/claim", json={"token": raw_token}),
                    host_b.post("/api/host/claim", json={"token": raw_token}),
                )
                statuses = sorted([r_a.status_code, r_b.status_code])
                assert statuses == [200, 401]

    asyncio.run(run_race())


def test_host_cookie_manages_guest_codes_and_admin_revokes_active_host(tmp_path: Path) -> None:
    app = create_app(
        make_settings(
            tmp_path,
            admin_username="admin",
            admin_password="pw",
        )
    )
    with (
        TestClient(app) as admin_client,
        TestClient(app) as host_client,
        TestClient(app) as guest_client,
    ):
        # Admin logs in and mints a host token
        assert admin_client.post("/api/admin/login", json={"username": "admin", "password": "pw"}).status_code == 200
        host_token_res = admin_client.post("/api/admin/host-tokens", json={"expires_in_hours": 24})
        assert host_token_res.status_code == 201
        host_token_id = host_token_res.json()["id"]
        host_raw_token = host_token_res.json()["token"]

        # Unauthenticated host cannot manage guest codes
        assert host_client.get("/api/host/session").json()["authenticated"] is False
        assert host_client.post("/api/access-codes").status_code == 403

        # Host claims the single-use link
        claim_res = host_client.post("/api/host/claim", json={"token": host_raw_token})
        assert claim_res.status_code == 200
        assert claim_res.json()["authenticated"] is True
        assert claim_res.json()["role"] == "host"
        assert host_client.get("/api/host/session").json()["authenticated"] is True

        # Host creates guest codes without needing X-Host-Key
        guest_code_res = host_client.post("/api/access-codes", json={"expires_in_hours": 24})
        assert guest_code_res.status_code == 201
        guest_code = guest_code_res.json()["code"]
        assert len(guest_code) == 6

        # Host lists guest codes (does not leak host tokens)
        listed_guest = host_client.get("/api/access-codes")
        assert listed_guest.status_code == 200
        assert len(listed_guest.json()) == 1

        # Host can also upload a Polaroid directly with their host session
        host_upload = host_client.post(
            "/api/contributions",
            data={"wish": "From the host!", "contributor_name": "Maya's Sister"},
            files={"photo": ("host.jpg", make_image_bytes("JPEG"), "image/jpeg")},
        )
        assert host_upload.status_code == 201

        # Guest verifies the 6-digit guest code
        assert guest_client.post("/api/access-codes/verify", json={"code": guest_code}).status_code == 200

        # Admin sees active host session + verified guest code in /api/admin/tokens
        admin_tokens = admin_client.get("/api/admin/tokens").json()
        assert admin_tokens["host_tokens"][0]["status"] == "verified"
        assert admin_tokens["host_tokens"][0]["has_active_session"] is True
        assert admin_tokens["guest_codes"][0]["status"] == "verified"
        assert admin_tokens["guest_codes"][0]["has_active_session"] is True

        # Admin revokes the active claimed host token -> host session immediately dies
        revoke_res = admin_client.post(f"/api/admin/tokens/{host_token_id}/revoke")
        assert revoke_res.status_code == 200
        assert revoke_res.json()["status"] == "revoked"
        assert revoke_res.json()["has_active_session"] is False

        assert host_client.get("/api/host/session").json()["authenticated"] is False
        assert host_client.post("/api/access-codes").status_code == 403


def test_legacy_sqlite_migration_adds_columns(tmp_path: Path) -> None:
    db_path = tmp_path / "legacy.db"
    conn = sqlite3.connect(db_path)
    conn.executescript(
        """
        CREATE TABLE birthdays (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title VARCHAR(120) NOT NULL,
            honoree_name VARCHAR(80) NOT NULL,
            birthday_date VARCHAR(32) NOT NULL,
            created_at DATETIME NOT NULL
        );
        CREATE TABLE access_codes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            birthday_id INTEGER NOT NULL REFERENCES birthdays(id) ON DELETE CASCADE,
            code_hash VARCHAR(64) NOT NULL,
            status VARCHAR(16) NOT NULL,
            created_at DATETIME NOT NULL,
            expires_at DATETIME NOT NULL,
            verified_at DATETIME
        );
        CREATE TABLE sessions (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            birthday_id INTEGER NOT NULL REFERENCES birthdays(id) ON DELETE CASCADE,
            token_hash VARCHAR(64) NOT NULL UNIQUE,
            created_at DATETIME NOT NULL,
            expires_at DATETIME NOT NULL,
            revoked_at DATETIME
        );
        """
    )
    conn.close()

    engine = create_db_engine(db_path)
    init_db(engine)
    engine.dispose()

    conn = sqlite3.connect(db_path)
    ac_cols = {row[1] for row in conn.execute("PRAGMA table_info(access_codes)").fetchall()}
    sess_cols = {row[1] for row in conn.execute("PRAGMA table_info(sessions)").fetchall()}
    conn.close()

    assert "code_type" in ac_cols
    assert {"role", "source_code_id"}.issubset(sess_cols)


def test_cookie_secure_rejects_default_credentials(tmp_path: Path) -> None:
    with pytest.raises(RuntimeError, match="BIRTHDAY_SECRET_KEY"):
        create_app(
            make_settings(
                tmp_path,
                cookie_secure=True,
                secret_key=DEFAULT_SECRET_KEY,
                admin_password="custom-strong-password",
            )
        )

    with pytest.raises(RuntimeError, match="BIRTHDAY_ADMIN_PASSWORD"):
        create_app(
            make_settings(
                tmp_path,
                cookie_secure=True,
                secret_key="custom-strong-secret",
                admin_password=DEFAULT_ADMIN_PASSWORD,
            )
        )


def test_cross_type_token_rejection_and_admin_guest_session_revocation(tmp_path: Path) -> None:
    app = create_app(make_settings(tmp_path))
    with TestClient(app) as admin_client, TestClient(app) as guest_client:
        login_as_admin(admin_client)

        host_token_res = admin_client.post("/api/admin/host-tokens", json={"expires_in_hours": 12})
        assert host_token_res.status_code == 201
        host_token = host_token_res.json()["token"]

        guest_code_res = admin_client.post("/api/access-codes", json={"expires_in_hours": 24})
        assert guest_code_res.status_code == 201
        guest_code_id = guest_code_res.json()["id"]
        guest_code = guest_code_res.json()["code"]

        # Guest code cannot be claimed on /api/host/claim; host token cannot verify as 6-digit guest code
        assert guest_client.post("/api/host/claim", json={"token": guest_code}).status_code == 401
        assert guest_client.post("/api/access-codes/verify", json={"code": host_token}).status_code == 422

        # Guest verifies guest code and starts active upload session
        assert guest_client.post("/api/access-codes/verify", json={"code": guest_code}).status_code == 200
        assert guest_client.get("/api/session").json()["authenticated"] is True

        # Admin revokes the verified guest code -> guest session is immediately invalidated
        revoked = admin_client.post(f"/api/admin/tokens/{guest_code_id}/revoke")
        assert revoked.status_code == 200
        assert revoked.json()["status"] == "revoked"
        assert revoked.json()["has_active_session"] is False

        assert guest_client.get("/api/session").json()["authenticated"] is False
        blocked_upload = guest_client.post(
            "/api/contributions",
            data={"wish": "After revoke"},
            files={"photo": ("late.jpg", make_image_bytes("JPEG"), "image/jpeg")},
        )
        assert blocked_upload.status_code == 401


def test_serves_built_frontend_spa_and_blocks_traversal(tmp_path: Path) -> None:
    dist_dir = tmp_path / "dist"
    (dist_dir / "assets").mkdir(parents=True)
    (dist_dir / "index.html").write_text("<html><body>Birthday App</body></html>", encoding="utf-8")
    (dist_dir / "assets" / "app.js").write_text("console.log('ok');", encoding="utf-8")
    outside_secret = tmp_path / "secret.txt"
    outside_secret.write_text("TOP_SECRET", encoding="utf-8")

    app = create_app(make_settings(tmp_path, frontend_dist_dir=dist_dir))
    with TestClient(app) as client:
        for route in ("/", "/host", "/bd-admin"):
            res = client.get(route)
            assert res.status_code == 200
            assert "Birthday App" in res.text
            assert res.headers.get("cache-control") == "no-cache"

        asset = client.get("/assets/app.js")
        assert asset.status_code == 200
        assert "console.log('ok');" in asset.text
        assert "immutable" in asset.headers.get("cache-control", "")

        assert client.get("/api/nonexistent").status_code == 404
        assert client.get("/uploads/other/nope.jpg").status_code == 404
        assert client.get("/assets/missing.js").status_code == 404

        traversal = client.get("/../secret.txt")
        assert traversal.status_code == 404
        assert "TOP_SECRET" not in traversal.text


def test_admin_can_update_birthday_details(tmp_path: Path) -> None:
    app = create_app(make_settings(tmp_path, frontend_dist_dir=None))
    with TestClient(app) as client:
        # Unauthenticated update is rejected
        unauth = client.post(
            "/api/admin/birthday",
            json={"honoree_name": "Zara", "birthday_date": "2026-12-20"},
        )
        assert unauth.status_code == 401

        login_as_admin(client)

        # Invalid name / date rejected with 422
        assert (
            client.post(
                "/api/admin/birthday",
                json={"honoree_name": "   ", "birthday_date": "2026-12-20"},
            ).status_code
            == 422
        )
        assert (
            client.post(
                "/api/admin/birthday",
                json={"honoree_name": "Zara", "birthday_date": "not-a-date"},
            ).status_code
            == 422
        )

        # Valid update persists and is returned by GET /api/birthday
        updated = client.post(
            "/api/admin/birthday",
            json={"honoree_name": "Zara", "birthday_date": "2026-12-20"},
        )
        assert updated.status_code == 200
        assert updated.json()["honoree_name"] == "Zara"
        assert updated.json()["birthday_date"] == "2026-12-20"

        fetched = client.get("/api/birthday")
        assert fetched.status_code == 200
        assert fetched.json()["honoree_name"] == "Zara"
        assert fetched.json()["birthday_date"] == "2026-12-20"
