"""Nghiệp vụ: mọi hàm nhận một kết nối đang mở và mã người dùng."""

import random
import secrets
import sqlite3
from datetime import UTC, date, datetime, timedelta
from functools import lru_cache
from zoneinfo import ZoneInfo

from . import lunar, stats
from .db import in_memory
from .planner import DAY, MIN_SLOT, Goal, PlanError, Slot, assign, catch_up, check_slots

MAX_GOALS = 6
AHEAD_WEEKS = 26
MAX_AHEAD_DAYS = 180
WEEK = timedelta(days=7)
Con = sqlite3.Connection


class NotFound(Exception):
    pass


class Conflict(Exception):
    """Dữ liệu đã đổi ở nơi khác kể từ lúc trang được mở."""


def monday(d: date) -> date:
    return d - timedelta(days=d.weekday())


def today_for(user: sqlite3.Row, now: datetime) -> date:
    return now.astimezone(ZoneInfo(user["tz"])).date()


def minute_for(user: sqlite3.Row, now: datetime) -> int:
    at = now.astimezone(ZoneInfo(user["tz"]))
    return at.hour * 60 + at.minute


def _own(con: Con, table: str, row_id: int, uid: int) -> sqlite3.Row:
    if table in ("topics", "scores"):
        sql = f"SELECT t.* FROM {table} t JOIN goals g ON g.id=t.goal_id WHERE t.id=? AND g.user_id=?"
    else:
        sql = f"SELECT * FROM {table} WHERE id=? AND user_id=?"
    row = con.execute(sql, (row_id, uid)).fetchone()
    if row is None:
        raise NotFound
    return row


# --- Tài khoản -------------------------------------------------------------


def create_user(con: Con, tz: str, today: date, email=None, pw=None, name="") -> int:
    return con.execute(
        "INSERT INTO users(email,pw,name,tz,created) VALUES(?,?,?,?,?)",
        (email, pw, name, tz, today.isoformat()),
    ).lastrowid


def user(con: Con, uid: int) -> sqlite3.Row:
    row = con.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
    if row is None:
        raise NotFound
    return row


def drop_empty_guests(con: Con, before: date) -> int:
    """Xoá khách chưa từng lập lịch và các tài khoản mẫu cũ."""
    return con.execute(
        "DELETE FROM users WHERE email IS NULL AND (onboarded=0 OR demo=1) AND created<?",
        (before.isoformat(),),
    ).rowcount


def export(con: Con, uid: int) -> dict:
    u = user(con, uid)
    out = {"user": {k: u[k] for k in ("email", "name", "tz", "created")}}
    for t in ("goals", "slots", "blocks", "study", "breaks"):
        rows = con.execute(f"SELECT * FROM {t} WHERE user_id=? ORDER BY id", (uid,))
        out[t] = [{k: r[k] for k in r.keys() if k != "user_id"} for r in rows]  # noqa: SIM118
    for t in ("topics", "scores"):
        rows = con.execute(
            f"SELECT t.* FROM {t} t JOIN goals g ON g.id=t.goal_id WHERE g.user_id=? ORDER BY t.id",
            (uid,),
        )
        out[t] = [dict(r) for r in rows]
    return out


# --- Lịch --------------------------------------------------------------------


def _breaks(con: Con, uid: int) -> list[tuple[str, str, str]]:
    rows = con.execute('SELECT start,"end",label FROM breaks WHERE user_id=? ORDER BY start', (uid,))
    return [tuple(r) for r in rows]


def _break_on(breaks: list, day: str) -> str | None:
    return next((label for a, b, label in breaks if a <= day <= b), None)


def _fill_week(con: Con, uid: int, mon: date, since: date) -> None:
    """Tạo các buổi học của một tuần từ lịch mẫu.

    Bỏ qua ngày nghỉ, giờ đã có buổi khác, và những chỗ trong lịch đã được dùng: buổi
    đã học, đã bỏ hoặc đã dời đi nơi khác thì không tạo lại.
    """
    breaks = _breaks(con, uid)
    span = (uid, mon.isoformat(), (mon + timedelta(days=6)).isoformat())
    taken: dict[str, list[tuple[int, int]]] = {}
    for r in con.execute(
        "SELECT date,start,minutes FROM study WHERE user_id=? AND date BETWEEN ? AND ?", span
    ):
        taken.setdefault(r["date"], []).append((r["start"], r["start"] + r["minutes"]))
    used: dict[str, list[sqlite3.Row]] = {}
    for r in con.execute(
        "SELECT slot_date,slot_start,goal_id FROM study WHERE user_id=? AND slot_date BETWEEN ? AND ?", span
    ):
        used.setdefault(r["slot_date"], []).append(r)
    blocks = con.execute(
        "SELECT b.* FROM blocks b JOIN goals g ON g.id=b.goal_id "
        "WHERE b.user_id=? AND g.status='active' ORDER BY b.weekday,b.start",
        (uid,),
    ).fetchall()
    # Khớp đúng giờ trước, rồi mới khớp theo môn, để hai buổi cùng môn trong ngày không lấy nhầm chỗ.
    for key, slot_key in (("start", "slot_start"), ("goal_id", "goal_id")):
        rest = []
        for b in blocks:
            old = used.get((mon + timedelta(days=b["weekday"])).isoformat(), [])
            match = next((r for r in old if r[slot_key] == b[key]), None)
            if match:
                old.remove(match)
            else:
                rest.append(b)
        blocks = rest
    for b in blocks:
        d = mon + timedelta(days=b["weekday"])
        day, end = d.isoformat(), b["start"] + b["minutes"]
        busy = any(s < end and b["start"] < e for s, e in taken.get(day, []))
        if d < since or busy or _break_on(breaks, day):
            continue
        con.execute(
            "INSERT INTO study(user_id,goal_id,date,start,minutes,slot_date,slot_start) "
            "VALUES(?,?,?,?,?,?,?)",
            (uid, b["goal_id"], day, b["start"], b["minutes"], day, b["start"]),
        )
    con.execute("INSERT OR IGNORE INTO weeks VALUES(?,?)", (uid, mon.isoformat()))


def ensure(con: Con, u: sqlite3.Row, today: date, upto: date | None = None) -> None:
    """Bảo đảm mọi tuần tới `upto` đã có buổi học, kể cả những tuần người dùng vắng mặt."""
    if not u["onboarded"]:
        return
    last = min(monday(upto or today), monday(today) + AHEAD_WEEKS * WEEK)
    have = {r[0] for r in con.execute("SELECT monday FROM weeks WHERE user_id=?", (u["id"],))}
    if not have:
        return
    mon = date.fromisoformat(min(have))
    while mon <= last:
        if mon.isoformat() not in have:
            _fill_week(con, u["id"], mon, mon)
        mon += WEEK


def rebuild(con: Con, uid: int, today: date) -> None:
    """Xếp lại từ hôm nay theo lịch mới.

    Giữ nguyên buổi đã học, đã bỏ, và buổi người dùng tự dời nếu mục tiêu còn hoạt động.
    """
    con.execute(
        "DELETE FROM study WHERE user_id=? AND kind='plan' AND status='planned' AND date>=? "
        "AND (moved=0 OR goal_id IN (SELECT id FROM goals WHERE status<>'active'))",
        (uid, today.isoformat()),
    )
    con.execute("DELETE FROM weeks WHERE user_id=? AND monday>=?", (uid, monday(today).isoformat()))
    _fill_week(con, uid, monday(today), today)


def new_goal(con: Con, uid: int, goal: dict) -> int:
    """Tạo một môn do người dùng đặt tên. Chủ đề, điểm và ngày thi được thêm sau."""
    used = {r[0] for r in con.execute("SELECT color FROM goals WHERE user_id=?", (uid,))}
    free = [c for c in range(MAX_GOALS) if c not in used]
    if not free:
        raise PlanError(f"Mỗi tài khoản có tối đa {MAX_GOALS} môn. Xoá bớt một môn cũ.")
    if not goal.get("name"):
        raise PlanError("Đặt tên cho mọi môn học.")
    return con.execute(
        "INSERT INTO goals(user_id,icon,name,color,minutes,target,ref) VALUES(?,?,?,?,?,?,?)",
        (
            uid,
            goal.get("icon", "sach"),
            goal["name"],
            free[0],
            goal["minutes"],
            goal.get("target"),
            goal.get("ref"),
        ),
    ).lastrowid


def save_plan(
    con: Con,
    u: sqlite3.Row,
    slots: list[dict],
    goals: list[dict],
    today: date,
    seen: list[int] | None = None,
) -> None:
    """Lưu khung giờ và số giờ mỗi mục tiêu. Mục tiêu không có trong danh sách sẽ tạm dừng.

    `seen` là các môn đang học mà trang xếp lịch đã thấy lúc mở. Có môn lạ nghĩa là lịch
    vừa đổi ở nơi khác, lưu đè sẽ âm thầm tạm dừng môn đó.
    """
    uid = u["id"]
    rows = con.execute("SELECT id,ref FROM goals WHERE user_id=? AND ref IS NOT NULL", (uid,))
    refs = {r["ref"]: r["id"] for r in rows}
    goals = [{**g, "id": g.get("id") or refs.get(g.get("ref"))} for g in goals]
    if seen is not None:
        known = {*seen, *(g["id"] for g in goals)}
        active = con.execute("SELECT id FROM goals WHERE user_id=? AND status='active'", (uid,))
        if any(r["id"] not in known for r in active):
            raise Conflict("Lịch vừa được đổi ở nơi khác. Tải lại trang để xếp tiếp từ bản mới.")
    ensure(con, u, today)  # những tuần đã qua phải theo lịch cũ
    parsed = [Slot(s["weekday"], s["start"], s["end"], s.get("buffer", False)) for s in slots]
    check_slots(parsed)
    con.execute("UPDATE goals SET status='paused' WHERE user_id=?", (uid,))
    planned = []
    for g in goals:
        if g.get("id"):
            _own(con, "goals", g["id"], uid)
            gid = g["id"]
            con.execute("UPDATE goals SET minutes=?,status='active' WHERE id=?", (g["minutes"], gid))
        else:
            gid = new_goal(con, uid, g)
        planned.append(Goal(gid, g["minutes"]))
    blocks = assign(parsed, planned)
    con.execute("DELETE FROM slots WHERE user_id=?", (uid,))
    con.executemany(
        'INSERT INTO slots(user_id,weekday,start,"end",buffer) VALUES(?,?,?,?,?)',
        [(uid, s.weekday, s.start, s.end, s.buffer) for s in parsed],
    )
    write_blocks(con, uid, [(b.weekday, b.start, b.minutes, b.goal) for b in blocks])
    con.execute("UPDATE users SET onboarded=1 WHERE id=?", (uid,))
    rebuild(con, uid, today)


def write_blocks(con: Con, uid: int, blocks: list[tuple[int, int, int, int]]) -> None:
    con.execute("DELETE FROM blocks WHERE user_id=?", (uid,))
    con.executemany(
        "INSERT INTO blocks(user_id,weekday,start,minutes,goal_id) VALUES(?,?,?,?,?)",
        [(uid, *b) for b in blocks],
    )


def set_block_goal(con: Con, uid: int, block_id: int, goal_id: int, today: date) -> None:
    """Đổi môn của một buổi cố định trong tuần."""
    _own(con, "blocks", block_id, uid)
    if _own(con, "goals", goal_id, uid)["status"] != "active":
        raise PlanError("Môn này đang tạm dừng.")
    con.execute("UPDATE blocks SET goal_id=? WHERE id=?", (goal_id, block_id))
    rebuild(con, uid, today)


def plan(con: Con, uid: int) -> dict:
    slots = con.execute(
        'SELECT weekday,start,"end",buffer FROM slots WHERE user_id=? ORDER BY weekday,start', (uid,)
    )
    blocks = con.execute(
        "SELECT id,weekday,start,minutes,goal_id FROM blocks WHERE user_id=? ORDER BY weekday,start",
        (uid,),
    )
    breaks = con.execute('SELECT id,start,"end",label FROM breaks WHERE user_id=? ORDER BY start', (uid,))
    return {
        "slots": [{**dict(r), "buffer": bool(r["buffer"])} for r in slots],
        "blocks": [dict(r) for r in blocks],
        "breaks": [dict(r) for r in breaks],
    }


def add_break(con: Con, uid: int, start: date, end: date, label: str) -> None:
    if end < start:
        raise PlanError("Ngày kết thúc phải sau ngày bắt đầu.")
    if (end - start).days > 120:
        raise PlanError("Một kỳ nghỉ dài tối đa 120 ngày.")
    con.execute(
        'INSERT INTO breaks(user_id,start,"end",label) VALUES(?,?,?,?)',
        (uid, start.isoformat(), end.isoformat(), label),
    )
    # Cả những ngày đã qua: nghỉ ốm rồi mới khai thì cũng không tính là lỡ.
    con.execute(
        "DELETE FROM study WHERE user_id=? AND kind<>'extra' AND status='planned' AND date BETWEEN ? AND ?",
        (uid, start.isoformat(), end.isoformat()),
    )


def remove_break(con: Con, uid: int, break_id: int, today: date) -> None:
    _own(con, "breaks", break_id, uid)
    con.execute("DELETE FROM breaks WHERE id=?", (break_id,))
    rebuild(con, uid, today)


# --- Buổi học ------------------------------------------------------------------


def _study_rows(con: Con, uid: int, a: str, b: str) -> list[dict]:
    rows = con.execute(
        "SELECT s.id,s.goal_id,s.date,s.start,s.minutes,s.kind,s.status,s.actual,s.note,s.topic_id,"
        "s.makes_up,t.title AS topic,"
        "EXISTS(SELECT 1 FROM study m WHERE m.makes_up=s.id) AS made_up,"
        "EXISTS(SELECT 1 FROM study m WHERE m.makes_up=s.id AND m.status='done') AS made_done "
        "FROM study s LEFT JOIN topics t ON t.id=s.topic_id "
        "WHERE s.user_id=? AND s.date BETWEEN ? AND ? ORDER BY s.date,s.start,s.id",
        (uid, a, b),
    )
    return [{**dict(r), "made_up": bool(r["made_up"]), "made_done": bool(r["made_done"])} for r in rows]


def goals_brief(con: Con, uid: int) -> list[dict]:
    rows = con.execute(
        "SELECT g.*, (SELECT count(*) FROM topics t WHERE t.goal_id=g.id) AS topics,"
        "(SELECT count(*) FROM topics t WHERE t.goal_id=g.id AND t.done IS NOT NULL) AS topics_done,"
        "(SELECT coalesce(sum(coalesce(s.actual,s.minutes)),0) FROM study s "
        " WHERE s.goal_id=g.id AND s.status='done') AS spent "
        "FROM goals g WHERE g.user_id=? ORDER BY g.status, g.minutes DESC, g.id",
        (uid,),
    )
    return [{k: r[k] for k in r.keys() if k not in ("user_id", "ref")} for r in rows]  # noqa: SIM118


def day_view(con: Con, u: sqlite3.Row, day: date, today: date) -> dict:
    uid, iso = u["id"], day.isoformat()
    ensure(con, u, today, day)
    rows = _study_rows(con, uid, iso, iso)
    for r in rows:
        if r["status"] == "planned" and not r["topic"]:
            nxt = con.execute(
                "SELECT id,title FROM topics WHERE goal_id=? AND done IS NULL ORDER BY id LIMIT 1",
                (r["goal_id"],),
            ).fetchone()
            r["suggest"] = dict(nxt) if nxt else None
    ahead = _next_study_day(con, u, day, today)
    return {
        "date": iso,
        "today": today.isoformat(),
        "lunar": lunar.describe(day),
        "break": _break_on(_breaks(con, uid), iso),
        "sessions": rows,
        "next": ahead,
    }


def _next_study_day(con: Con, u: sqlite3.Row, day: date, today: date) -> str | None:
    """Ngày học kế tiếp, tạo thêm các tuần sau nếu cần, ví dụ khi đang nghỉ Tết dài."""
    sql = "SELECT min(date) FROM study WHERE user_id=? AND date>? AND status='planned'"
    found = con.execute(sql, (u["id"], day.isoformat())).fetchone()[0]
    if found or not con.execute("SELECT 1 FROM blocks WHERE user_id=?", (u["id"],)).fetchone():
        return found
    for n in range(1, AHEAD_WEEKS + 1):
        ensure(con, u, today, day + n * WEEK)
        if found := con.execute(sql, (u["id"], day.isoformat())).fetchone()[0]:
            break
    return found


def missed_this_week(con: Con, uid: int, today: date) -> list[dict]:
    if today.weekday() == 0:
        return []
    rows = _study_rows(con, uid, monday(today).isoformat(), (today - timedelta(1)).isoformat())
    active = {r[0] for r in con.execute("SELECT id FROM goals WHERE user_id=? AND status='active'", (uid,))}
    return [
        r
        for r in rows
        if r["kind"] == "plan" and r["status"] == "planned" and not r["made_up"] and r["goal_id"] in active
    ]


def free_buffer(con: Con, uid: int, today: date, minute: int = 0) -> dict | None:
    """Khung dự phòng còn trống từ bây giờ tới Chủ nhật. `minute` là phút hiện tại trong ngày."""
    mon = monday(today)
    breaks = _breaks(con, uid)
    for s in con.execute(
        "SELECT * FROM slots WHERE user_id=? AND buffer=1 AND weekday>=? ORDER BY weekday,start",
        (uid, today.weekday()),
    ).fetchall():
        day = (mon + timedelta(days=s["weekday"])).isoformat()
        busy = con.execute(
            "SELECT 1 FROM study WHERE user_id=? AND date=? AND start<? AND start+minutes>?",
            (uid, day, s["end"], s["start"]),
        ).fetchone()
        over = s["weekday"] == today.weekday() and s["end"] - minute < MIN_SLOT
        if not busy and not over and not _break_on(breaks, day):
            return {"date": day, "start": s["start"], "end": s["end"]}
    return None


def catch_up_view(con: Con, uid: int, today: date, minute: int = 0) -> dict:
    missed = missed_this_week(con, uid, today)
    slot = free_buffer(con, uid, today, minute)
    action = catch_up(len(missed), slot is not None)
    return {"action": action, "missed": missed, "slot": slot if action == "makeup" else None}


def make_up(con: Con, uid: int, today: date, minute: int = 0) -> int:
    view = catch_up_view(con, uid, today, minute)
    if view["action"] != "makeup":
        raise PlanError("Tuần này không còn buổi nào cần bù.")
    m, slot = view["missed"][0], view["slot"]
    return con.execute(
        "INSERT INTO study(user_id,goal_id,date,start,minutes,kind,makes_up) VALUES(?,?,?,?,?,'makeup',?)",
        (
            uid,
            m["goal_id"],
            slot["date"],
            slot["start"],
            min(m["minutes"], slot["end"] - slot["start"]),
            m["id"],
        ),
    ).lastrowid


def let_go(con: Con, uid: int, today: date) -> int:
    ids = [(m["id"],) for m in missed_this_week(con, uid, today)]
    con.executemany("UPDATE study SET status='skipped' WHERE id=?", ids)
    return len(ids)


def _free_at(con: Con, uid: int, day: date, start: int, minutes: int, skip: int = 0) -> None:
    if start + minutes > 1440:
        raise PlanError("Buổi học phải kết thúc trước nửa đêm.")
    clash = con.execute(
        "SELECT 1 FROM study WHERE user_id=? AND date=? AND id<>? AND status<>'skipped' "
        "AND start<? AND start+minutes>?",
        (uid, day.isoformat(), skip, start + minutes, start),
    ).fetchone()
    if clash:
        raise PlanError(f"Giờ này {DAY[day.weekday()]} đã có buổi học khác.")


def add_study(
    con: Con,
    u: sqlite3.Row,
    goal_id: int,
    day: date,
    start: int,
    minutes: int,
    today: date,
    done: bool = False,
) -> int:
    uid = u["id"]
    if _own(con, "goals", goal_id, uid)["status"] != "active":
        raise PlanError("Môn này đang tạm dừng.")
    if done:  # ghi lại việc đã học xong, nên trùng giờ với lịch cũng được
        if day > today:
            raise PlanError("Buổi này chưa tới ngày học.")
        return con.execute(
            "INSERT INTO study(user_id,goal_id,date,start,minutes,kind,status,actual) "
            "VALUES(?,?,?,?,?,'extra','done',?)",
            (uid, goal_id, day.isoformat(), min(start, 1440 - minutes), minutes, minutes),
        ).lastrowid
    ensure(con, u, today, day)  # tuần chưa mở cũng phải so giờ với lịch cố định
    _free_at(con, uid, day, start, minutes)
    return con.execute(
        "INSERT INTO study(user_id,goal_id,date,start,minutes,kind) VALUES(?,?,?,?,?,'extra')",
        (uid, goal_id, day.isoformat(), start, minutes),
    ).lastrowid


def _open_day(con: Con, uid: int, goal_id: int, day: date) -> None:
    """Chỉ xếp buổi học cho mục tiêu đang chạy và ngày không nghỉ."""
    if _own(con, "goals", goal_id, uid)["status"] != "active":
        raise PlanError("Môn này đang tạm dừng.")
    if label := _break_on(_breaks(con, uid), day.isoformat()):
        raise PlanError(f"Ngày này đang nghỉ: {label}.")


def update_study(con: Con, u: sqlite3.Row, study_id: int, change: dict, today: date) -> None:
    uid = u["id"]
    row = _own(con, "study", study_id, uid)
    if change.get("topic_id") is not None:
        topic = _own(con, "topics", change["topic_id"], uid)
        if topic["goal_id"] != row["goal_id"]:
            raise PlanError("Chủ đề này thuộc môn khác.")
    if "date" in change or "start" in change:
        if row["status"] != "planned":
            raise PlanError("Chỉ dời được buổi chưa học.")
        day = change.get("date", date.fromisoformat(row["date"]))
        if day < today:
            raise PlanError("Không dời được về ngày đã qua.")
        if (day - today).days > MAX_AHEAD_DAYS:
            raise PlanError("Chỉ dời được trong vòng 180 ngày tới.")
        if con.execute("SELECT 1 FROM study WHERE makes_up=?", (study_id,)).fetchone():
            raise PlanError("Buổi này đã có buổi bù. Hãy dời buổi bù.")
        _open_day(con, uid, row["goal_id"], day)
        ensure(con, u, today, day)
        start = change.get("start", row["start"])
        _free_at(con, uid, day, start, row["minutes"], study_id)
        change = {**change, "date": day.isoformat(), "start": start, "moved": 1}
    status = change.get("status", row["status"])
    if row["status"] == "done" and status == "planned" and row["date"] >= today.isoformat():
        _open_day(con, uid, row["goal_id"], date.fromisoformat(row["date"]))
    if row["status"] == "done" and status == "planned":
        _free_at(con, uid, date.fromisoformat(row["date"]), row["start"], row["minutes"], study_id)
    if row["status"] == "skipped" and status != "skipped":  # giờ cũ có thể đã nhường cho buổi khác
        if status == "planned":
            _open_day(con, uid, row["goal_id"], date.fromisoformat(row["date"]))
        _free_at(con, uid, date.fromisoformat(row["date"]), row["start"], row["minutes"], study_id)
    day = change.get("date", row["date"])
    if status == "done" and day > today.isoformat():
        raise PlanError("Buổi này chưa tới ngày học.")
    if status == "done" and change.get("actual") is None and row["actual"] is None:
        change = {**change, "actual": row["minutes"]}
    if status != "done" and "status" in change:
        change = {**change, "actual": None}
    if change:
        names = ",".join(f"{k}=?" for k in change)
        con.execute(f"UPDATE study SET {names} WHERE id=?", (*change.values(), study_id))


def delete_study(con: Con, uid: int, study_id: int) -> None:
    if _own(con, "study", study_id, uid)["kind"] == "plan":
        raise PlanError("Buổi cố định thì bỏ qua, không xoá.")
    con.execute("DELETE FROM study WHERE id=?", (study_id,))


# --- Tiến độ -------------------------------------------------------------------


def _day_state(rows: list[dict], day: str, today: str, on_break: str | None) -> str:
    done = [r for r in rows if r["status"] == "done"]
    if on_break and not done:
        return "break"
    must = [r for r in rows if r["kind"] == "plan"]
    if not must:
        return "done" if done else "rest"
    if len([r for r in must if r["status"] == "done" or r["made_done"]]) == len(must):
        return "done"
    if done:
        return "partial"
    if day < today:
        return "missed"
    return "todo"


def progress(con: Con, u: sqlite3.Row, today: date, weeks: int = 12) -> dict:
    ensure(con, u, today)
    uid, now, iso = u["id"], monday(today), today.isoformat()
    first = date.fromisoformat(
        con.execute("SELECT min(date) FROM study WHERE user_id=?", (uid,)).fetchone()[0] or iso
    )
    start = max(monday(first), now - (weeks - 1) * WEEK)
    end = now + timedelta(days=6)
    rows = _study_rows(con, uid, start.isoformat(), end.isoformat())
    by_day: dict[str, list[dict]] = {}
    for r in rows:
        by_day.setdefault(r["date"], []).append(r)
    breaks = _breaks(con, uid)
    out_weeks, days = [], []
    mon = start
    while mon <= now:
        span = [(mon + timedelta(days=i)).isoformat() for i in range(7)]
        got: dict[int, int] = {}
        planned = 0
        for day in span:
            for r in by_day.get(day, []):
                planned += r["minutes"] if r["kind"] == "plan" else 0
                if r["status"] == "done":
                    got[r["goal_id"]] = got.get(r["goal_id"], 0) + (r["actual"] or 0)
            state = _day_state(by_day.get(day, []), day, iso, _break_on(breaks, day))
            minutes = sum(r["actual"] or 0 for r in by_day.get(day, []) if r["status"] == "done")
            if day < first.isoformat():
                state = "before"
            days.append({"date": day, "state": state, "minutes": minutes})
        out_weeks.append({"monday": mon.isoformat(), "planned": planned, "done": got})
        mon += WEEK
    month_ago = (now - 3 * WEEK).isoformat()
    due = [
        r
        for r in rows
        if r["kind"] == "plan"
        and r["date"] >= month_ago
        and (r["date"] < iso or (r["date"] == iso and r["status"] != "planned"))
    ]
    kept = [r for r in due if r["status"] == "done" or r["made_done"]]
    goals = []
    for g in goals_brief(con, uid):
        scores = [
            dict(r)
            for r in con.execute(
                "SELECT id,date,score,note FROM scores WHERE goal_id=? ORDER BY date,id", (g["id"],)
            )
        ]
        ready = None
        if g["target"] is not None:
            pairs = [(date.fromisoformat(s["date"]), s["score"]) for s in scores]
            ready = stats.readiness(pairs, g["target"])
        cert = None
        if g["cert_date"] and g["valid_months"]:
            cert = stats.certificate(date.fromisoformat(g["cert_date"]), g["valid_months"], today)
        goals.append({**g, "scores": scores, "ready": ready, "cert": cert})
    return {
        "today": iso,
        "weeks": out_weeks,
        "days": days,
        "rhythm": {"kept": len(kept), "due": len(due)},
        "goals": goals,
    }


# --- Lịch ngoài và dữ liệu mẫu ---------------------------------------------------


def _ics_text(s: str) -> str:
    for a, b in (("\\", "\\\\"), (";", "\\;"), (",", "\\,"), ("\r", ""), ("\n", "\\n")):
        s = s.replace(a, b)
    return s


def _fold(line: str) -> str:
    """RFC 5545: mỗi dòng tối đa 75 byte, không cắt giữa một ký tự."""
    out, cur, size = [], "", 0
    for ch in line:
        n = len(ch.encode())
        if size + n > 74:
            out.append(cur)
            cur, size = " ", 1
        cur += ch
        size += n
    return "\r\n".join([*out, cur])


def ics(con: Con, u: sqlite3.Row, today: date) -> str:
    until = today + 8 * WEEK - timedelta(days=1)
    ensure(con, u, today, until)
    names = {g["id"]: g["name"] for g in goals_brief(con, u["id"])}
    tz = ZoneInfo(u["tz"])
    lines = [
        "BEGIN:VCALENDAR",
        "VERSION:2.0",
        "PRODID:-//Moi Toi//Lich hoc//VI",
        "X-WR-CALNAME:Mỗi Tối",
        "REFRESH-INTERVAL;VALUE=DURATION:PT6H",
    ]
    stamp = datetime.combine(today, datetime.min.time(), UTC).strftime("%Y%m%dT%H%M%SZ")
    for r in _study_rows(con, u["id"], (today - WEEK).isoformat(), until.isoformat()):
        if r["status"] == "skipped":
            continue
        a = datetime.combine(date.fromisoformat(r["date"]), datetime.min.time(), tz)
        a = a.replace(hour=r["start"] // 60, minute=r["start"] % 60)
        b = a.astimezone(UTC) + timedelta(minutes=r["minutes"])
        title = names[r["goal_id"]] + (f": {r['topic']}" if r["topic"] else "")
        lines += [
            "BEGIN:VEVENT",
            f"UID:{r['id']}@moitoi",
            f"DTSTAMP:{stamp}",
            f"DTSTART:{a.astimezone(UTC):%Y%m%dT%H%M%SZ}",
            f"DTEND:{b:%Y%m%dT%H%M%SZ}",
            f"SUMMARY:{_ics_text(title)}",
            "BEGIN:VALARM",
            "ACTION:DISPLAY",
            "DESCRIPTION:Sắp tới giờ học",
            "TRIGGER:-PT10M",
            "END:VALARM",
            "END:VEVENT",
        ]
    lines.append("END:VCALENDAR")
    return "\r\n".join(_fold(x) for x in lines) + "\r\n"


def ics_token(con: Con, uid: int, renew: bool = False) -> str:
    token = user(con, uid)["ics_token"]
    if token and not renew:
        return token
    token = secrets.token_urlsafe(24)
    con.execute("UPDATE users SET ics_token=? WHERE id=?", (token, uid))
    return token


EVENING = {"start": 20 * 60 + 30, "end": 22 * 60}
DEFAULT_SLOTS = [
    *({"weekday": d, **EVENING, "buffer": False} for d in range(4)),
    {"weekday": 4, **EVENING, "buffer": True},
    {"weekday": 5, "start": 510, "end": 720, "buffer": False},
    {"weekday": 6, "start": 510, "end": 660, "buffer": False},
]


DEMO = [
    {
        "name": "Tiếng Anh",
        "icon": "tai-nghe",
        "minutes": 420,
        "target": 80,
        "done": 6,
        "topics": [
            "Phát âm",
            "Từ vựng công việc",
            "Nghe hội thoại",
            "Thì quá khứ",
            "Đọc bài báo ngắn",
            "Viết email",
            "Câu điều kiện",
            "Nghe bản tin",
            "Thuyết trình",
            "Viết báo cáo",
        ],
    },
    {
        "name": "Lập trình",
        "icon": "ma",
        "minutes": 180,
        "done": 3,
        "topics": [
            "Biến và hàm",
            "Vòng lặp",
            "Mảng và chuỗi",
            "Đọc ghi tệp",
            "Viết test",
            "Làm một dự án nhỏ",
        ],
    },
    {
        "name": "Thiết kế",
        "icon": "ve",
        "minutes": 120,
        "target": 70,
        "done": 2,
        "topics": ["Bố cục", "Màu sắc", "Kiểu chữ", "Dựng một trang", "Làm hồ sơ"],
    },
]


def fill_demo(con: Con, uid: int, today: date) -> None:
    """Tạo chín tuần học giả lập để xem thử. Chỉ dùng cho tài khoản mẫu."""
    rng = random.Random(7)  # noqa: S311 - dữ liệu mẫu, không phải bảo mật
    con.execute("UPDATE users SET demo=1 WHERE id=?", (uid,))
    start = monday(today) - 9 * WEEK
    save_plan(con, user(con, uid), DEFAULT_SLOTS, DEMO, start)
    ensure(con, user(con, uid), today)
    ids = {r["icon"]: r["id"] for r in con.execute("SELECT id,icon FROM goals WHERE user_id=?", (uid,))}
    rows = con.execute(
        "SELECT id,minutes FROM study WHERE user_id=? AND date<? ORDER BY date", (uid, today.isoformat())
    ).fetchall()
    this_week = {m["id"] for m in missed_this_week(con, uid, today)}
    for i, r in enumerate(rows):
        keep = r["id"] in this_week or rng.random() < 0.62 + 0.3 * i / len(rows)
        actual = r["minutes"] + rng.choice([-15, -10, 0, 0, 0, 5, 10]) if keep else None
        con.execute(
            "UPDATE study SET status=?,actual=? WHERE id=?",
            ("done" if keep else "skipped", actual, r["id"]),
        )
    missed = missed_or_last(con, uid, today)
    if missed:
        con.execute("UPDATE study SET status='planned',actual=NULL WHERE id=?", (missed,))
    for g in DEMO:
        rows = [
            (ids[g["icon"]], title, today.isoformat() if n < g["done"] else None)
            for n, title in enumerate(g["topics"])
        ]
        con.executemany("INSERT INTO topics(goal_id,section,title,done) VALUES(?,'Chủ đề',?,?)", rows)
    marks = [
        ("tai-nghe", 0, 58),
        ("tai-nghe", 2, 64),
        ("tai-nghe", 4, 69),
        ("tai-nghe", 6, 74),
        ("tai-nghe", 8, 78),
        ("ve", 3, 55),
        ("ve", 6, 63),
    ]
    con.executemany(
        "INSERT INTO scores(goal_id,date,score) VALUES(?,?,?)",
        [(ids[k], (start + w * WEEK + timedelta(days=5)).isoformat(), s) for k, w, s in marks],
    )


@lru_cache(maxsize=2)
def sample(today: date) -> dict:
    """Tiến độ và lịch Tết cho trang giới thiệu, tính bằng chính mã của ứng dụng."""
    con = in_memory()
    try:
        uid = create_user(con, "Asia/Ho_Chi_Minh", today)
        fill_demo(con, uid, today)
        tet = next(d for y in (0, 1) if (d := lunar.tet(today.year + y)) > today)
        days = [tet + timedelta(days=i) for i in range(-6, 8)]
        return {
            "progress": progress(con, user(con, uid), today),
            "tet": tet.isoformat(),
            "days": [{"date": d.isoformat(), "lunar": lunar.describe(d)} for d in days],
        }
    finally:
        con.close()


def missed_or_last(con: Con, uid: int, today: date) -> int | None:
    """Buổi gần nhất trong tuần này, để bản mẫu cho thấy cách bù bài."""
    row = con.execute(
        "SELECT id FROM study WHERE user_id=? AND date<? AND date>=? ORDER BY date DESC LIMIT 1",
        (uid, today.isoformat(), monday(today).isoformat()),
    ).fetchone()
    return row["id"] if row else None
