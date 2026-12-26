"""Mật khẩu, phiên đăng nhập và giới hạn số lần thử."""

import hashlib
import hmac
import secrets
import sqlite3
import threading
import time

LOGIN_DAYS = 180
_N, _R, _P = 2**14, 8, 5


def _scrypt(password: str, salt: bytes) -> bytes:
    return hashlib.scrypt(password.encode(), salt=salt, n=_N, r=_R, p=_P, maxmem=64 * 1024 * 1024)


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f"{salt.hex()}${_scrypt(password, salt).hex()}"


_DUMMY = hash_password(secrets.token_hex(8))


def check_password(password: str, stored: str | None) -> bool:
    """Luôn tính băm, để thời gian trả lời không lộ email nào đã đăng ký."""
    salt, digest = (stored or _DUMMY).split("$")
    good = hmac.compare_digest(_scrypt(password, bytes.fromhex(salt)), bytes.fromhex(digest))
    return good and stored is not None


def _digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


def open_session(con: sqlite3.Connection, uid: int) -> str:
    """Cơ sở dữ liệu chỉ giữ mã băm, lộ dữ liệu cũng không đăng nhập được."""
    token = secrets.token_urlsafe(32)
    now = int(time.time())
    con.execute("DELETE FROM logins WHERE expires<?", (now,))
    con.execute("INSERT INTO logins VALUES(?,?,?)", (_digest(token), uid, now + LOGIN_DAYS * 86400))
    return token


def who(con: sqlite3.Connection, token: str | None) -> sqlite3.Row | None:
    if not token:
        return None
    return con.execute(
        "SELECT u.* FROM logins l JOIN users u ON u.id=l.user_id WHERE l.token=? AND l.expires>?",
        (_digest(token), int(time.time())),
    ).fetchone()


def close_session(con: sqlite3.Connection, token: str) -> None:
    con.execute("DELETE FROM logins WHERE token=?", (_digest(token),))


def close_others(con: sqlite3.Connection, uid: int, keep: str | None) -> None:
    con.execute("DELETE FROM logins WHERE user_id=? AND token<>?", (uid, _digest(keep) if keep else ""))


RESET_SECONDS = 3600


def open_reset(con: sqlite3.Connection, uid: int) -> str:
    """Mã đặt lại mật khẩu dùng một lần. Mã mới làm mã cũ hết hiệu lực."""
    token = secrets.token_urlsafe(32)
    con.execute("DELETE FROM resets WHERE user_id=? OR expires<?", (uid, int(time.time())))
    con.execute("INSERT INTO resets VALUES(?,?,?)", (_digest(token), uid, int(time.time()) + RESET_SECONDS))
    return token


def use_reset(con: sqlite3.Connection, token: str) -> int | None:
    row = con.execute(
        "DELETE FROM resets WHERE token=? RETURNING user_id,expires", (_digest(token),)
    ).fetchone()
    return row["user_id"] if row and row["expires"] > time.time() else None


class Limiter:
    """Đếm số lần thử theo cửa sổ thời gian, giữ trong bộ nhớ của một tiến trình."""

    def __init__(self, clock=time.monotonic):
        self._clock, self._hits, self._lock = clock, {}, threading.Lock()

    def allow(self, key: tuple, limit: int, seconds: int) -> bool:
        now = self._clock()
        with self._lock:
            if len(self._hits) > 10_000:
                self._hits = {k: v for k, v in self._hits.items() if v and v[-1] > now - 3600}
            hits = [t for t in self._hits.get(key, []) if t > now - seconds]
            ok = len(hits) < limit
            if ok:
                hits.append(now)
            self._hits[key] = hits
            return ok
