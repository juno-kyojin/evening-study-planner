"""Máy chủ HTTP."""

import asyncio
import logging
import os
import re
import sqlite3
from collections.abc import AsyncIterator, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from fastapi import BackgroundTasks, Depends, FastAPI, Request, Response
from fastapi.concurrency import run_in_threadpool
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ConfigDict, Field, field_validator

from . import __version__, auth, lunar, service
from .db import Database
from .mail import Mailer, reset_text
from .planner import Goal, PlanError, Slot, assign

# Giới hạn năm để mọi phép cộng ngày tháng về sau đều hợp lệ.
Day = Annotated[date, Field(ge=date(2000, 1, 1), le=date(2100, 12, 31))]
WEB = Path(__file__).parent / "web"
# Chạy từ mã nguồn thì dữ liệu luôn nằm trong thư mục dự án, dù mở lệnh ở đâu.
SOURCE = Path(__file__).parent.parent
HOME = SOURCE if (SOURCE / "pyproject.toml").exists() else Path.cwd()
EMAIL = re.compile(r"[^@\s]{1,64}@[^@\s.]+(\.[^@\s.]+)+")


log = logging.getLogger("moi_toi")


@dataclass
class Settings:
    db: str = str(HOME / "data" / "moitoi.db")
    secure: bool = False
    contact: str = ""
    url: str = ""  # địa chỉ công khai, dùng trong email, không lấy từ yêu cầu của khách
    mailer: Mailer | None = None
    backup: str = ""  # thư mục sao lưu, để trống thì tắt
    now: Callable[[], datetime] = field(default=lambda: datetime.now(UTC))

    @classmethod
    def from_env(cls) -> "Settings":
        env = os.environ.get
        mailer = None
        if env("MOITOI_SMTP_HOST"):
            if not env("MOITOI_URL"):
                raise ValueError("Có MOITOI_SMTP_HOST thì phải có MOITOI_URL, để tạo liên kết trong email.")
            security = env("MOITOI_SMTP_SECURITY", "starttls").strip().lower()
            if security not in ("starttls", "ssl", "none"):
                raise ValueError("MOITOI_SMTP_SECURITY phải là starttls, ssl hoặc none.")
            mailer = Mailer(
                host=env("MOITOI_SMTP_HOST"),
                port=int(env("MOITOI_SMTP_PORT", "587")),
                sender=env("MOITOI_SMTP_FROM") or env("MOITOI_SMTP_USER", ""),
                user=env("MOITOI_SMTP_USER", ""),
                password=env("MOITOI_SMTP_PASSWORD", ""),
                security=security,
            )
        return cls(
            db=env("MOITOI_DB", cls.db),
            secure=env("MOITOI_SECURE") == "1",
            contact=env("MOITOI_CONTACT", ""),
            url=env("MOITOI_URL", "").rstrip("/"),
            mailer=mailer,
            backup=env("MOITOI_BACKUP", str(Path(env("MOITOI_DB", cls.db)).parent / "backup")),
        )


class ApiError(Exception):
    def __init__(self, status: int, message: str, code: str = "error"):
        self.status, self.message, self.code = status, message, code


class Body(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


Name = Annotated[str, Field(max_length=60)]
Title = Annotated[str, Field(min_length=1, max_length=120)]
Minute = Annotated[int, Field(ge=0, le=1439)]
Length = Annotated[int, Field(ge=5, le=360)]
Icon = Literal["sach", "tai-nghe", "ma", "ve", "tinh", "nhac", "ngon-ngu", "mang", "thi", "the-thao"]
Password = Annotated[str, Field(min_length=8, max_length=200)]


def _tz(value: str) -> str:
    try:
        ZoneInfo(value)
    except (ValueError, OSError, LookupError):
        return "Asia/Ho_Chi_Minh"
    return value


class GuestIn(Body):
    tz: Annotated[str, Field(max_length=60)] = "Asia/Ho_Chi_Minh"
    demo: bool = False
    _fix = field_validator("tz")(_tz)


class LoginIn(Body):
    email: Annotated[str, Field(max_length=254)]
    password: Annotated[str, Field(max_length=200)]


class RegisterIn(Body):
    email: Annotated[str, Field(max_length=254)]
    password: Password
    name: Name = ""
    tz: Annotated[str, Field(max_length=60)] = "Asia/Ho_Chi_Minh"
    _fix = field_validator("tz")(_tz)

    @field_validator("email")
    @classmethod
    def _email(cls, v: str) -> str:
        if not EMAIL.fullmatch(v):
            raise ValueError("Email chưa đúng.")
        return v.lower()


class ForgotIn(Body):
    email: Annotated[str, Field(max_length=254)]


class ResetIn(Body):
    token: Annotated[str, Field(max_length=100)]
    password: Password


class MeIn(Body):
    name: Name | None = None
    password: Password | None = None
    old_password: Annotated[str, Field(max_length=200)] = ""


class SlotIn(Body):
    weekday: Annotated[int, Field(ge=0, le=6)]
    start: Minute
    end: Annotated[int, Field(ge=1, le=1440)]
    buffer: bool = False


class GoalIn(Body):
    id: int | None = None
    icon: Icon = "sach"
    name: Name = ""
    minutes: Annotated[int, Field(ge=15, le=3000)]
    target: Annotated[float, Field(ge=0, le=100_000)] | None = None
    ref: Annotated[str, Field(min_length=8, max_length=40)] | None = None


class PlanIn(Body):
    slots: Annotated[list[SlotIn], Field(max_length=21)]
    goals: Annotated[list[GoalIn], Field(max_length=service.MAX_GOALS)]
    seen: Annotated[list[int], Field(max_length=50)] | None = None


class GoalPatch(Body):
    name: Annotated[str, Field(min_length=1, max_length=60)] | None = None
    icon: Icon | None = None
    target: Annotated[float, Field(ge=0, le=100_000)] | None = None
    exam_date: Day | None = None
    cert_date: Day | None = None
    valid_months: Annotated[int, Field(ge=1, le=240)] | None = None


class StudyIn(Body):
    goal_id: int
    date: Day
    start: Minute
    minutes: Length
    done: bool = False


class StudyPatch(Body):
    status: Literal["planned", "done", "skipped"] | None = None
    actual: Annotated[int, Field(ge=1, le=720)] | None = None
    note: Annotated[str, Field(max_length=500)] | None = None
    topic_id: int | None = None
    date: Day | None = None
    start: Minute | None = None


class TopicsIn(Body):
    titles: Annotated[list[Title], Field(min_length=1, max_length=100)]
    section: Annotated[str, Field(max_length=60)] = ""


class DoneIn(Body):
    done: bool


class ScoreIn(Body):
    date: Day
    score: Annotated[float, Field(ge=0, le=100_000)]
    note: Annotated[str, Field(max_length=200)] = ""


class BreakIn(Body):
    start: Day
    end: Day
    label: Annotated[str, Field(min_length=1, max_length=60)] = "Nghỉ"


class BlockIn(Body):
    goal_id: int


# Thư viện giao diện đặt vị trí bằng thuộc tính style, nên style phải mở. Mã chạy thì vẫn chỉ từ máy chủ này.
CSP = (
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; object-src 'none'; "
    "base-uri 'none'; frame-ancestors 'none'; form-action 'self'"
)
HEADERS = {
    "Content-Security-Policy": CSP,
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Cross-Origin-Opener-Policy": "same-origin",
}


def create_app(settings: Settings | None = None) -> FastAPI:
    cfg = settings or Settings.from_env()
    db = Database(cfg.db)
    limiter = auth.Limiter()
    gate = asyncio.Lock()
    cookie = "__Host-moitoi" if cfg.secure else "moitoi"

    @asynccontextmanager
    async def tx() -> AsyncIterator[sqlite3.Connection]:
        """Một giao dịch ghi tại một thời điểm.

        Yêu cầu xếp hàng ở đây chứ không chờ khoá SQLite trong luồng. Nếu chờ trong
        luồng, các yêu cầu đang đợi có thể chiếm hết luồng của yêu cầu đang giữ khoá.
        """
        async with gate:
            with db.transaction() as con:
                yield con

    async def housekeeping() -> None:
        """Mỗi giờ xem đã có bản sao lưu của hôm nay chưa, và dọn tài khoản bỏ dở."""
        while True:
            try:
                today = cfg.now().date()
                async with tx() as con:
                    service.drop_empty_guests(con, today - timedelta(days=7))
                if cfg.backup:
                    await run_in_threadpool(db.daily_backup, cfg.backup, today)
            except (OSError, sqlite3.Error):
                log.exception("Dọn dẹp hoặc sao lưu gặp lỗi, thử lại sau một giờ")
            await asyncio.sleep(3600)

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        with db.transaction() as con:
            service.drop_empty_guests(con, cfg.now().date() - timedelta(days=7))
        task = asyncio.create_task(housekeeping())
        yield
        task.cancel()

    app = FastAPI(
        title="Mỗi Tối",
        version=__version__,
        docs_url=None,
        redoc_url=None,
        openapi_url=None,
        lifespan=lifespan,
    )
    app.state.db, app.state.cfg = db, cfg

    # --- khung chung ---

    @app.middleware("http")
    async def guard(request: Request, call_next):
        if request.method not in ("GET", "HEAD", "OPTIONS"):
            origin = request.headers.get("origin")
            foreign = origin and urlsplit(origin).netloc != request.headers.get("host")
            if foreign or request.headers.get("x-moitoi") != "1":
                return JSONResponse({"error": "Yêu cầu bị từ chối.", "code": "csrf"}, 403, HEADERS)
            if "transfer-encoding" in request.headers:  # không biết trước độ dài thì không nhận
                return JSONResponse({"error": "Yêu cầu bị từ chối.", "code": "size"}, 411, HEADERS)
            if int(request.headers.get("content-length") or 0) > 64_000:
                return JSONResponse({"error": "Dữ liệu quá lớn.", "code": "size"}, 413, HEADERS)
        response = await call_next(request)
        for k, v in HEADERS.items():
            response.headers.setdefault(k, v)
        if cfg.secure:
            response.headers["Strict-Transport-Security"] = "max-age=31536000"
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        elif request.url.path.startswith("/static/assets/") and response.status_code == 200:
            # Tên tệp có mã băm nội dung, đổi nội dung là đổi tên.
            response.headers["Cache-Control"] = "public, max-age=31536000, immutable"
        else:
            response.headers.setdefault("Cache-Control", "no-cache")
        return response

    def fail(status: int, message: str, code: str) -> JSONResponse:
        return JSONResponse({"error": message, "code": code}, status)

    @app.exception_handler(ApiError)
    async def _api(_: Request, e: ApiError):
        return fail(e.status, e.message, e.code)

    @app.exception_handler(PlanError)
    async def _plan(_: Request, e: PlanError):
        return fail(422, str(e), "invalid")

    @app.exception_handler(service.Conflict)
    async def _conflict(_: Request, e: service.Conflict):
        return fail(409, str(e), "stale")

    @app.exception_handler(service.NotFound)
    async def _missing(_: Request, e: service.NotFound):
        return fail(404, "Không tìm thấy mục này. Tải lại trang rồi thử lại.", "missing")

    @app.exception_handler(RequestValidationError)
    async def _invalid(_: Request, e: RequestValidationError):
        first = e.errors()[0]
        where = str(first["loc"][-1])
        text = {"password": "Mật khẩu cần ít nhất 8 ký tự.", "old_password": "Mật khẩu quá dài."}.get(where)
        if first["type"] == "value_error":
            text = str(first["ctx"]["error"])
        return fail(422, text or "Dữ liệu nhập chưa đúng. Kiểm tra lại các ô.", "invalid")

    def limit(request: Request, what: str, count: int, seconds: int, extra: str = "") -> None:
        ip = request.client.host if request.client else "?"
        if not limiter.allow((what, ip, extra), count, seconds):
            raise ApiError(429, "Bạn thử quá nhiều lần. Đợi vài phút rồi thử lại.", "slow_down")

    @dataclass
    class Ctx:
        con: sqlite3.Connection
        user: sqlite3.Row
        today: date
        minute: int
        token: str

        @property
        def uid(self) -> int:
            return self.user["id"]

    async def context(request: Request) -> AsyncIterator[Ctx]:
        token = request.cookies.get(cookie)
        async with tx() as con:
            user = auth.who(con, token)
            if user is None:
                raise ApiError(401, "Bạn cần đăng nhập.", "login")
            now = cfg.now()
            yield Ctx(con, user, service.today_for(user, now), service.minute_for(user, now), token)

    # Đóng giao dịch trước khi gửi trả lời, để lần đọc kế tiếp thấy dữ liệu mới.
    Me = Annotated[Ctx, Depends(context, scope="function")]

    def set_login(response: Response, token: str) -> None:
        response.set_cookie(
            cookie,
            token,
            max_age=auth.LOGIN_DAYS * 86400,
            httponly=True,
            samesite="lax",
            secure=cfg.secure,
            path="/",
        )

    def profile(user: sqlite3.Row, today: date) -> dict:
        return {
            "name": user["name"],
            "email": user["email"],
            "guest": user["email"] is None,
            "onboarded": bool(user["onboarded"]),
            "today": today.isoformat(),
            "tz": user["tz"],
            "demo": bool(user["demo"]),
        }

    # --- tài khoản ---

    @app.get("/api/health")
    def health():
        with db.connect() as con:
            con.execute("SELECT 1 FROM users LIMIT 1")
        return {"ok": True, "version": __version__}

    @app.get("/api/me")
    def me(request: Request):
        with db.connect() as con:
            user = auth.who(con, request.cookies.get(cookie))
            return {"user": profile(user, service.today_for(user, cfg.now())) if user else None}

    @app.post("/api/guest")
    async def guest(body: GuestIn, request: Request, response: Response):
        limit(request, "guest", 20, 3600)
        async with tx() as con:
            old = auth.who(con, request.cookies.get(cookie))
            if old is not None and old["demo"]:
                con.execute("DELETE FROM users WHERE id=?", (old["id"],))
            elif old is not None and (old["onboarded"] or old["email"]):
                # Khách không có email mà bị thay cookie là mất lịch vĩnh viễn.
                text = "Trình duyệt này đã có lịch của bạn. Mở lịch đó để không bị ghi đè."
                raise ApiError(409, text, "has_plan")
            today = cfg.now().astimezone(ZoneInfo(body.tz)).date()
            uid = service.create_user(con, body.tz, today)
            if body.demo:
                service.fill_demo(con, uid, today)
            set_login(response, auth.open_session(con, uid))
            return {"user": profile(service.user(con, uid), today)}

    @app.post("/api/register")
    async def register(body: RegisterIn, request: Request, response: Response):
        """Khách đang dùng thử thì giữ nguyên lịch, chỉ gắn thêm email."""
        limit(request, "register", 10, 3600)
        hashed = await run_in_threadpool(auth.hash_password, body.password)
        async with tx() as con:
            if con.execute("SELECT 1 FROM users WHERE email=?", (body.email,)).fetchone():
                raise ApiError(409, "Email này đã có tài khoản. Hãy đăng nhập.", "taken")
            user = auth.who(con, request.cookies.get(cookie))
            if user is not None and user["email"] is None and not user["demo"]:
                uid = user["id"]
                con.execute(
                    "UPDATE users SET email=?,pw=?,name=? WHERE id=?", (body.email, hashed, body.name, uid)
                )
            else:
                today = cfg.now().astimezone(ZoneInfo(body.tz)).date()
                uid = service.create_user(con, body.tz, today, body.email, hashed, body.name)
            auth.close_others(con, uid, None)
            set_login(response, auth.open_session(con, uid))
            user = service.user(con, uid)
            return {"user": profile(user, service.today_for(user, cfg.now()))}

    @app.post("/api/login")
    async def login(body: LoginIn, request: Request, response: Response):
        limit(request, "login", 10, 600, body.email.lower())
        limit(request, "login-ip", 60, 600)
        if not limiter.allow(("login-email", body.email.lower()), 40, 600):  # dò từ nhiều địa chỉ mạng
            raise ApiError(429, "Tài khoản này bị thử quá nhiều lần. Đợi 10 phút rồi thử lại.", "slow_down")
        with db.connect() as con:
            user = con.execute("SELECT * FROM users WHERE email=?", (body.email,)).fetchone()
        stored = user["pw"] if user else None
        if not await run_in_threadpool(auth.check_password, body.password, stored):
            raise ApiError(401, "Email hoặc mật khẩu chưa đúng.", "wrong")
        async with tx() as con:
            set_login(response, auth.open_session(con, user["id"]))
        return {"user": profile(user, service.today_for(user, cfg.now()))}

    @app.post("/api/forgot")
    async def forgot(body: ForgotIn, request: Request, later: BackgroundTasks):
        """Luôn trả lời như nhau, để không lộ email nào đã đăng ký."""
        if cfg.mailer is None:
            raise ApiError(503, "Chưa gửi được email. Hãy liên hệ người vận hành.", "closed")
        limit(request, "forgot", 10, 3600)
        if limiter.allow(("forgot-email", body.email.lower()), 3, 3600):
            async with tx() as con:
                user = con.execute("SELECT id,email FROM users WHERE email=?", (body.email,)).fetchone()
                token = auth.open_reset(con, user["id"]) if user else ""
            if user:
                link = f"{cfg.url}/app#/dat-lai/{token}"  # phần sau # không bao giờ lên máy chủ
                later.add_task(
                    cfg.mailer.send_quietly, user["email"], "Đặt lại mật khẩu Mỗi Tối", reset_text(link)
                )
        return {"ok": True}

    @app.post("/api/reset")
    async def reset(body: ResetIn, request: Request, response: Response):
        limit(request, "reset", 20, 3600)
        hashed = await run_in_threadpool(auth.hash_password, body.password)
        async with tx() as con:
            uid = auth.use_reset(con, body.token)
            if uid is not None:
                con.execute("UPDATE users SET pw=? WHERE id=?", (hashed, uid))
                auth.close_others(con, uid, None)
                set_login(response, auth.open_session(con, uid))
                user = service.user(con, uid)
        if uid is None:
            raise ApiError(422, "Liên kết đã dùng hoặc đã hết hạn. Hãy yêu cầu liên kết mới.", "expired")
        return {"user": profile(user, service.today_for(user, cfg.now()))}

    @app.post("/api/logout")
    async def logout(request: Request, response: Response):
        token = request.cookies.get(cookie)
        if token:
            async with tx() as con:
                auth.close_session(con, token)
        response.delete_cookie(cookie, path="/", secure=cfg.secure, httponly=True, samesite="lax")
        return {"ok": True}

    @app.patch("/api/me")
    def update_me(body: MeIn, me: Me, request: Request):
        if body.name is not None:
            me.con.execute("UPDATE users SET name=? WHERE id=?", (body.name, me.uid))
        if body.password is not None:
            limit(request, "password", 10, 600, str(me.uid))
            if me.user["email"] is None:
                raise ApiError(422, "Hãy lưu tài khoản bằng email trước.", "invalid")
            if not auth.check_password(body.old_password, me.user["pw"]):
                raise ApiError(422, "Mật khẩu hiện tại chưa đúng.", "wrong")
            me.con.execute("UPDATE users SET pw=? WHERE id=?", (auth.hash_password(body.password), me.uid))
            auth.close_others(me.con, me.uid, me.token)
            me.con.execute("DELETE FROM resets WHERE user_id=?", (me.uid,))  # liên kết cũ hết hiệu lực
        return {"user": profile(service.user(me.con, me.uid), me.today)}

    @app.delete("/api/me")
    def delete_me(me: Me, response: Response):
        me.con.execute("DELETE FROM users WHERE id=?", (me.uid,))
        response.delete_cookie(cookie, path="/", secure=cfg.secure, httponly=True, samesite="lax")
        return {"ok": True}

    @app.get("/api/export")
    def export(me: Me):
        name = f"moi-toi-{me.today.isoformat()}.json"
        return JSONResponse(
            service.export(me.con, me.uid), headers={"Content-Disposition": f'attachment; filename="{name}"'}
        )

    # --- lịch ---

    @app.get("/api/defaults")
    def defaults():
        """Gợi ý khung giờ cho người mới, và số môn tối đa."""
        return {"slots": service.DEFAULT_SLOTS, "max_goals": service.MAX_GOALS}

    @app.get("/api/leaves")
    def leaves(on: Day | None = None):
        """Bảy tờ lịch kể từ một ngày, kèm âm lịch. Dùng cho trang giới thiệu."""
        start = on or cfg.now().astimezone(ZoneInfo("Asia/Ho_Chi_Minh")).date()
        if not 1901 <= start.year <= 2198:
            raise ApiError(422, "Ngày này quá xa.", "invalid")
        days = [start + timedelta(days=i) for i in range(7)]
        return {"leaves": [{"date": d.isoformat(), "lunar": lunar.describe(d)} for d in days]}

    @app.get("/api/sample")
    def sample():
        """Số liệu mẫu cho trang giới thiệu."""
        return service.sample(cfg.now().astimezone(ZoneInfo("Asia/Ho_Chi_Minh")).date())

    @app.post("/api/plan/preview")
    def preview(body: PlanIn, request: Request):
        """Xếp thử, không lưu. Mục tiêu được đánh số theo thứ tự gửi lên."""
        limit(request, "preview", 240, 600)
        slots = [Slot(s.weekday, s.start, s.end, s.buffer) for s in body.slots]
        blocks = assign(slots, [Goal(i, g.minutes) for i, g in enumerate(body.goals)])
        return {
            "blocks": [
                {"weekday": b.weekday, "start": b.start, "minutes": b.minutes, "goal": b.goal} for b in blocks
            ]
        }

    @app.get("/api/plan")
    def get_plan(me: Me):
        tet = next(d for y in (0, 1) if (d := lunar.tet(me.today.year + y)) > me.today)
        return {
            **service.plan(me.con, me.uid),
            "goals": service.goals_brief(me.con, me.uid),
            "tet": tet.isoformat(),
        }

    @app.put("/api/plan")
    def put_plan(body: PlanIn, me: Me):
        slots = [s.model_dump() for s in body.slots]
        goals = [g.model_dump() for g in body.goals]
        service.save_plan(me.con, me.user, slots, goals, me.today, body.seen)
        return get_plan(me)

    @app.patch("/api/blocks/{block_id}")
    def patch_block(block_id: int, body: BlockIn, me: Me):
        service.set_block_goal(me.con, me.uid, block_id, body.goal_id, me.today)
        return get_plan(me)

    @app.post("/api/breaks")
    def add_break(body: BreakIn, me: Me):
        service.add_break(me.con, me.uid, body.start, body.end, body.label)
        return get_plan(me)

    @app.delete("/api/breaks/{break_id}")
    def remove_break(break_id: int, me: Me):
        service.remove_break(me.con, me.uid, break_id, me.today)
        return get_plan(me)

    # --- buổi học ---

    @app.get("/api/day")
    def day(me: Me, on: date | None = None):
        on = on or me.today
        if abs((on - me.today).days) > 366:
            raise ApiError(422, "Ngày này quá xa.", "invalid")
        view = service.day_view(me.con, me.user, on, me.today)
        view["catch_up"] = (
            service.catch_up_view(me.con, me.uid, me.today, me.minute) if on == me.today else None
        )
        view["goals"] = service.goals_brief(me.con, me.uid)
        return view

    @app.get("/api/week")
    def week(me: Me, on: date | None = None):
        mon = service.monday(on or me.today)
        if abs((mon - me.today).days) > 366:
            raise ApiError(422, "Tuần này quá xa.", "invalid")
        days = [service.day_view(me.con, me.user, mon + timedelta(days=i), me.today) for i in range(7)]
        return {
            "monday": mon.isoformat(),
            "today": me.today.isoformat(),
            "days": days,
            "goals": service.goals_brief(me.con, me.uid),
            **service.plan(me.con, me.uid),
        }

    @app.post("/api/study")
    def add_study(body: StudyIn, me: Me):
        if not timedelta(-31) <= body.date - me.today <= timedelta(service.MAX_AHEAD_DAYS):
            raise ApiError(422, "Ngày này quá xa.", "invalid")
        return {
            "id": service.add_study(
                me.con, me.user, body.goal_id, body.date, body.start, body.minutes, me.today, body.done
            )
        }

    @app.patch("/api/study/{study_id}")
    def patch_study(study_id: int, body: StudyPatch, me: Me):
        change = body.model_dump(exclude_unset=True)
        if any(change.get(k, "") is None for k in ("status", "note", "date", "start")):
            raise ApiError(422, "Chọn đủ ngày và giờ.", "invalid")
        service.update_study(me.con, me.user, study_id, change, me.today)
        return {"ok": True}

    @app.delete("/api/study/{study_id}")
    def delete_study(study_id: int, me: Me):
        service.delete_study(me.con, me.uid, study_id)
        return {"ok": True}

    @app.post("/api/catch-up")
    def catch_up(me: Me):
        return {"id": service.make_up(me.con, me.uid, me.today, me.minute)}

    @app.post("/api/let-go")
    def let_go(me: Me):
        return {"count": service.let_go(me.con, me.uid, me.today)}

    # --- mục tiêu và tiến độ ---

    @app.get("/api/progress")
    def progress(me: Me):
        return service.progress(me.con, me.user, me.today)

    @app.get("/api/goals/{goal_id}/topics")
    def topics(goal_id: int, me: Me):
        service._own(me.con, "goals", goal_id, me.uid)
        rows = me.con.execute(
            "SELECT id,section,title,done FROM topics WHERE goal_id=? ORDER BY id", (goal_id,)
        )
        return {"topics": [dict(r) for r in rows]}

    @app.patch("/api/goals/{goal_id}")
    def patch_goal(goal_id: int, body: GoalPatch, me: Me):
        service._own(me.con, "goals", goal_id, me.uid)
        change = body.model_dump(exclude_unset=True, mode="json")
        if change.get("name", "x") is None or change.get("icon", "x") is None:
            raise ApiError(422, "Môn học cần có tên và biểu tượng.", "invalid")
        if change:
            names = ",".join(f"{k}=?" for k in change)
            me.con.execute(f"UPDATE goals SET {names} WHERE id=?", (*change.values(), goal_id))
        return {"ok": True}

    @app.delete("/api/goals/{goal_id}")
    def delete_goal(goal_id: int, me: Me):
        if service._own(me.con, "goals", goal_id, me.uid)["status"] == "active":
            raise ApiError(422, "Bỏ môn này khỏi lịch tuần trước khi xoá.", "invalid")
        me.con.execute("DELETE FROM goals WHERE id=?", (goal_id,))
        return {"ok": True}

    @app.post("/api/goals/{goal_id}/topics")
    def add_topics(goal_id: int, body: TopicsIn, me: Me):
        service._own(me.con, "goals", goal_id, me.uid)
        count = me.con.execute("SELECT count(*) FROM topics WHERE goal_id=?", (goal_id,)).fetchone()[0]
        if count + len(body.titles) > 300:
            raise ApiError(422, "Mỗi môn có tối đa 300 chủ đề.", "invalid")
        me.con.executemany(
            "INSERT INTO topics(goal_id,section,title) VALUES(?,?,?)",
            [(goal_id, body.section or "Chủ đề", x) for x in body.titles],
        )
        return topics(goal_id, me)

    @app.patch("/api/topics/{topic_id}")
    def tick_topic(topic_id: int, body: DoneIn, me: Me):
        row = service._own(me.con, "topics", topic_id, me.uid)
        me.con.execute(
            "UPDATE topics SET done=? WHERE id=?", (me.today.isoformat() if body.done else None, topic_id)
        )
        return topics(row["goal_id"], me)

    @app.delete("/api/topics/{topic_id}")
    def delete_topic(topic_id: int, me: Me):
        row = service._own(me.con, "topics", topic_id, me.uid)
        me.con.execute("DELETE FROM topics WHERE id=?", (topic_id,))
        return topics(row["goal_id"], me)

    @app.post("/api/goals/{goal_id}/scores")
    def add_score(goal_id: int, body: ScoreIn, me: Me):
        service._own(me.con, "goals", goal_id, me.uid)
        if body.date > me.today:
            raise ApiError(422, "Ngày làm đề không thể ở tương lai.", "invalid")
        me.con.execute(
            "INSERT INTO scores(goal_id,date,score,note) VALUES(?,?,?,?)",
            (goal_id, body.date.isoformat(), body.score, body.note),
        )
        return {"ok": True}

    @app.delete("/api/scores/{score_id}")
    def delete_score(score_id: int, me: Me):
        service._own(me.con, "scores", score_id, me.uid)
        me.con.execute("DELETE FROM scores WHERE id=?", (score_id,))
        return {"ok": True}

    # --- lịch điện thoại ---

    @app.post("/api/calendar")
    def calendar(me: Me, renew: bool = False):
        return {"path": f"/cal/{service.ics_token(me.con, me.uid, renew)}.ics"}

    @app.get("/cal/{token}.ics")
    async def feed(token: str, request: Request):
        limit(request, "cal", 120, 3600)
        async with tx() as con:
            user = con.execute("SELECT * FROM users WHERE ics_token=?", (token,)).fetchone()
            if user is None:
                raise service.NotFound
            today = service.today_for(user, cfg.now())
            return Response(
                service.ics(con, user, today),
                media_type="text/calendar; charset=utf-8",
                headers={"Cache-Control": "private, max-age=900"},
            )

    @app.get("/api/info")
    def info():
        return {"contact": cfg.contact, "email": cfg.mailer is not None}

    # --- trang ---

    @app.api_route("/api/{rest:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
    def unknown(rest: str):
        raise ApiError(404, "Không có địa chỉ này.", "missing")

    def page(path: str, name: str, **headers: str) -> None:
        app.add_api_route(path, lambda: FileResponse(WEB / name, headers=headers), methods=["GET", "HEAD"])

    page("/", "index.html")
    page("/app", "app.html")
    page("/rieng-tu", "rieng-tu.html")
    page("/sw.js", "sw.js")
    page("/manifest.webmanifest", "manifest.webmanifest")
    page("/favicon.ico", "icon.svg")
    app.mount("/static", StaticFiles(directory=WEB), name="static")
    return app
