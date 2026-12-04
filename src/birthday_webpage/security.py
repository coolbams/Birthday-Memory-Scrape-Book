from __future__ import annotations

import hashlib
import hmac
import math
import secrets
import threading
import time
from collections import deque


def generate_access_code() -> str:
    """Generate a cryptographically secure 6-digit numeric invite code."""
    return f"{secrets.randbelow(1_000_000):06d}"


def hash_access_code(code: str, secret_key: str) -> str:
    """Compute a keyed HMAC-SHA256 digest for storing and matching invite codes."""
    return hmac.new(
        secret_key.encode("utf-8"),
        code.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def generate_session_token() -> str:
    """Generate a high-entropy URL-safe session token."""
    return secrets.token_urlsafe(32)


def generate_host_token() -> str:
    """Generate a high-entropy URL-safe single-use host claim token."""
    return secrets.token_urlsafe(24)


def hash_session_token(token: str) -> str:
    """Compute the SHA-256 hex digest of a session token."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def verify_admin_credentials(
    username: str,
    password: str,
    expected_username: str,
    expected_password: str,
) -> bool:
    """Constant-time verification for admin login credentials."""
    user_ok = hmac.compare_digest(username.encode("utf-8"), expected_username.encode("utf-8"))
    pass_ok = hmac.compare_digest(password.encode("utf-8"), expected_password.encode("utf-8"))
    return bool(expected_username and expected_password and user_ok and pass_ok)


class SlidingWindowRateLimiter:
    """Thread-safe in-memory sliding-window limiter for failed verification attempts."""

    def __init__(self, max_attempts: int = 5, window_seconds: int = 900) -> None:
        self.max_attempts = max_attempts
        self.window_seconds = window_seconds
        self._attempts: dict[str, deque[float]] = {}
        self._lock = threading.Lock()

    def _prune(self, bucket: deque[float], now: float) -> None:
        cutoff = now - self.window_seconds
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

    def check_allowed(self, key: str) -> tuple[bool, int]:
        now = time.monotonic()
        with self._lock:
            bucket = self._attempts.get(key)
            if bucket is None:
                return True, 0
            self._prune(bucket, now)
            if not bucket:
                self._attempts.pop(key, None)
                return True, 0
            if len(bucket) >= self.max_attempts:
                retry_after = max(1, math.ceil(self.window_seconds - (now - bucket[0])))
                return False, retry_after
            return True, 0

    def record_failure(self, key: str) -> None:
        now = time.monotonic()
        with self._lock:
            bucket = self._attempts.setdefault(key, deque())
            self._prune(bucket, now)
            bucket.append(now)

    def reset(self, key: str) -> None:
        with self._lock:
            self._attempts.pop(key, None)
