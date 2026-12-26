import os
import re
import sqlite3
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import pytest
from conftest import client

from moi_toi import service
from moi_toi.__main__ import main

SLOTS = service.DEFAULT_SLOTS
GOALS = [
    {"name": "Tiếng Anh", "icon": "tai-nghe", "minutes": 420, "target": 80},
    {"name": "Thiết kế", "icon": "ve", "minutes": 120},
    {"name": "Lập trình", "minutes": 180},
]


def plan(c, goals=GOALS, slots=SLOTS):
    r = c.put("/api/plan", json={"slots": slots, "goals": goals})
    assert r.status_code == 200, r.text
    return r.json()


def add_topics(c, goal, *titles):
    r = c.post(f"/api/goals/{goal}/topics", json={"titles": titles or ("Bài 1", "Bài 2")})
    assert r.status_code == 200, r.text
    return r.json()["topics"]


def today(c, on=None):
    r = c.get("/api/day", params={"on": on} if on else {})
    assert r.status_code == 200, r.text
    return r.json()


def finish(c, sid, **kw):
    return c.patch(f"/api/study/{sid}", json={"status": "done", **kw})


# --- lịch và buổi học ---


def test_first_plan_fills_week_from_today(api):
    p = plan(api)
    assert sum(b["minutes"] for b in p["blocks"]) == 720
    w = api.get("/api/week").json()
    assert w["monday"] == "2026-12-28"
    assert sum(len(d["sessions"]) for d in w["days"]) == 8
    assert w["days"][4]["sessions"] == []  # thứ Sáu là buổi dự phòng
    for g in p["goals"]:
        add_topics(api, g["id"])
    d = today(api)
    assert d["lunar"] == {"day": 20, "month": 11, "leap": False, "year": "Bính Ngọ"}
    assert d["sessions"][0]["suggest"]["title"] == "Bài 1"


def test_plan_midweek_does_not_create_the_past(api, clock):
    clock.days(3)
    plan(api)
    w = api.get("/api/week").json()
    assert [len(d["sessions"]) for d in w["days"]] == [0, 0, 0, 1, 0, 2, 2]


def test_finish_undo_and_partial_time(api):
    plan(api)
    s = today(api)["sessions"][0]
    assert finish(api, s["id"], actual=55, note="Part 1").status_code == 200
    s = today(api)["sessions"][0]
    assert (s["status"], s["actual"], s["note"]) == ("done", 55, "Part 1")
    assert api.patch(f"/api/study/{s['id']}", json={"status": "planned"}).status_code == 200
    assert today(api)["sessions"][0]["actual"] is None


def test_cannot_finish_tomorrow(api):
    plan(api)
    s = today(api, "2026-12-29")["sessions"][0]
    r = finish(api, s["id"])
    assert r.status_code == 422 and "chưa tới" in r.json()["error"]


def test_one_missed_session_goes_to_buffer(api, clock):
    plan(api)
    clock.days(1)
    c = today(api)["catch_up"]
    assert c["action"] == "makeup" and c["slot"]["date"] == "2027-01-01"
    assert api.post("/api/catch-up").status_code == 200
    d = today(api, "2027-01-01")
    assert [s["kind"] for s in d["sessions"]] == ["makeup"]
    assert today(api)["catch_up"]["action"] == "none"
    assert api.post("/api/catch-up").status_code == 422


def test_two_missed_sessions_are_let_go(api, clock):
    plan(api)
    clock.days(2)
    c = today(api)["catch_up"]
    assert c["action"] == "let_go" and len(c["missed"]) == 2
    assert api.post("/api/let-go").json() == {"count": 2}
    assert today(api)["catch_up"]["action"] == "none"


def test_new_week_starts_clean(api, clock):
    plan(api)
    clock.days(7)
    assert today(api)["catch_up"]["action"] == "none"


def test_replan_keeps_history(api, clock):
    p = plan(api)
    finish(api, today(api)["sessions"][0]["id"])
    clock.days(1)
    main_goal = p["goals"][0]
    plan(api, [{"id": main_goal["id"], "minutes": 300}])
    w = api.get("/api/week").json()
    assert w["days"][0]["sessions"][0]["status"] == "done"
    assert {s["goal_id"] for d in w["days"][1:] for s in d["sessions"]} == {main_goal["id"]}
    assert {g["status"] for g in w["goals"] if g["id"] != main_goal["id"]} == {"paused"}


def test_replan_same_evening_does_not_duplicate_finished_session(api):
    plan(api)
    finish(api, today(api)["sessions"][0]["id"])
    p = api.get("/api/plan").json()
    plan(api, [{"id": g["id"], "minutes": g["minutes"]} for g in p["goals"]])
    assert len(today(api)["sessions"]) == 1


def test_failed_replan_changes_nothing(api):
    plan(api)
    before = api.get("/api/plan").json()
    r = api.put("/api/plan", json={"slots": SLOTS[:1], "goals": GOALS})
    assert r.status_code == 422
    assert api.get("/api/plan").json() == before


def test_weeks_away_are_counted_as_missed_with_old_plan(api, clock):
    plan(api)
    clock.days(21)
    p = api.get("/api/progress").json()
    assert p["rhythm"] == {"kept": 0, "due": 24}
    assert len(p["weeks"]) == 4


def test_break_removes_and_restores_sessions(api):
    plan(api)
    r = api.post("/api/breaks", json={"start": "2026-12-29", "end": "2027-01-10", "label": "Tết"})
    assert r.status_code == 200
    assert today(api, "2026-12-30")["sessions"] == []
    assert today(api, "2026-12-30")["break"] == "Tết"
    assert today(api, "2027-01-05")["sessions"] == []
    assert len(today(api, "2027-01-11")["sessions"]) == 1
    api.delete(f"/api/breaks/{r.json()['breaks'][0]['id']}")
    assert len(today(api, "2026-12-30")["sessions"]) == 1
    assert len(today(api, "2027-01-05")["sessions"]) == 1
    bad = api.post("/api/breaks", json={"start": "2027-01-10", "end": "2027-01-01"})
    assert bad.status_code == 422


def test_move_session(api):
    plan(api)
    s = today(api)["sessions"][0]
    url = f"/api/study/{s['id']}"
    r = api.patch(url, json={"date": "2026-12-29"})
    assert r.status_code == 422 and "đã có buổi" in r.json()["error"]
    assert api.patch(url, json={"date": "2027-01-01"}).status_code == 200
    assert today(api)["sessions"] == [] and len(today(api, "2027-01-01")["sessions"]) == 1
    assert api.patch(url, json={"date": "2026-12-01"}).status_code == 422
    assert api.patch(url, json={"start": 1435}).status_code == 422


def test_extra_session(api):
    p = plan(api)
    g = p["goals"][0]["id"]
    body = {"goal_id": g, "date": "2026-12-28", "start": 600, "minutes": 30}
    sid = api.post("/api/study", json=body).json()["id"]
    assert api.post("/api/study", json=body).status_code == 422
    assert finish(api, sid).status_code == 200
    assert api.get("/api/progress").json()["weeks"][-1]["done"] == {str(g): 30}
    assert api.delete(f"/api/study/{sid}").status_code == 200
    assert api.delete(f"/api/study/{today(api)['sessions'][0]['id']}").status_code == 422


def test_change_block_goal(api):
    p = plan(api)
    mon = p["blocks"][0]
    other = next(g["id"] for g in p["goals"] if g["id"] != mon["goal_id"])
    api.patch(f"/api/blocks/{mon['id']}", json={"goal_id": other})
    assert today(api)["sessions"][0]["goal_id"] == other


# --- mục tiêu ---


def test_topics_scores_and_readiness(api):
    p = plan(api)
    g = p["goals"][0]["id"]
    assert api.get(f"/api/goals/{g}/topics").json()["topics"] == []  # môn mới luôn trống
    t = add_topics(api, g, "Nghe", "Đọc", "Viết")
    assert [x["title"] for x in t] == ["Nghe", "Đọc", "Viết"] and {x["section"] for x in t} == {"Chủ đề"}
    api.patch(f"/api/topics/{t[0]['id']}", json={"done": True})
    r = api.post(f"/api/goals/{g}/topics", json={"titles": ["Đề số 1"], "section": "Đề thử"}).json()["topics"]
    assert len(r) == len(t) + 1 and r[0]["done"] == "2026-12-28"
    assert len(api.delete(f"/api/topics/{r[-1]['id']}").json()["topics"]) == len(t)
    url = f"/api/goals/{g}/scores"
    assert api.post(url, json={"date": "2026-12-28", "score": -1}).status_code == 422
    assert api.post(url, json={"date": "2026-12-29", "score": 700}).status_code == 422
    for s in (82, 90):
        assert api.post(url, json={"date": "2026-12-28", "score": s}).status_code == 200
    goal = next(x for x in api.get("/api/progress").json()["goals"] if x["id"] == g)
    assert goal["ready"]["ready"] and goal["topics_done"] == 1
    api.delete(f"/api/scores/{goal['scores'][0]['id']}")
    goal = next(x for x in api.get("/api/progress").json()["goals"] if x["id"] == g)
    assert not goal["ready"]["ready"]


def test_certificate_and_delete_goal(api):
    p = plan(api)
    g = p["goals"][0]["id"]
    api.patch(f"/api/goals/{g}", json={"cert_date": "2026-12-20", "valid_months": 24})
    goal = next(x for x in api.get("/api/progress").json()["goals"] if x["id"] == g)
    assert goal["cert"]["expires"] == "2028-12-20"
    assert api.patch(f"/api/goals/{g}", json={"name": None}).status_code == 422
    assert api.delete(f"/api/goals/{g}").status_code == 422
    plan(api, [{"id": p["goals"][1]["id"], "minutes": 60}])
    assert api.delete(f"/api/goals/{g}").status_code == 200


def test_goal_limit(api):
    many = [{"name": f"M{i}", "minutes": 60} for i in range(6)]
    plan(api, many)
    r = api.put("/api/plan", json={"slots": SLOTS, "goals": GOALS[:1]})
    assert r.status_code == 422 and "tối đa 6" in r.json()["error"]


# --- tài khoản ---


def test_guest_keeps_plan_after_register(app):
    with client(app) as c:
        c.post("/api/guest", json={})
        plan(c)
        body = {"email": "An@Vidu.vn", "password": "matkhau-dai", "name": "An"}
        r = c.post("/api/register", json=body)
        assert r.json()["user"]["guest"] is False
        assert len(c.get("/api/plan").json()["goals"]) == 3
        c.post("/api/logout")
        assert c.get("/api/plan").status_code == 401
        assert c.post("/api/login", json={**{"email": "an@vidu.vn"}, "password": "sai"}).status_code == 401
        assert (
            c.post("/api/login", json={"email": "an@vidu.vn", "password": "matkhau-dai"}).status_code == 200
        )
        assert len(c.get("/api/plan").json()["goals"]) == 3
    with client(app) as d:
        assert d.post("/api/register", json=body).status_code == 409


def test_change_password_signs_out_other_devices(app):
    cred = {"email": "an@vidu.vn", "password": "matkhau-dai"}
    with client(app) as a, client(app) as b:
        a.post("/api/register", json=cred)
        b.post("/api/login", json=cred)
        bad = a.patch("/api/me", json={"password": "matkhau-moi", "old_password": "sai"})
        assert bad.status_code == 422
        ok = a.patch("/api/me", json={"password": "matkhau-moi", "old_password": "matkhau-dai"})
        assert ok.status_code == 200
        assert a.get("/api/plan").status_code == 200
        assert b.get("/api/plan").status_code == 401


def test_delete_account_removes_everything(app, api, tmp_path):
    plan(api)
    data = api.get("/api/export").json()
    assert len(data["goals"]) == 3 and "pw" not in str(data["user"])
    assert api.delete("/api/me").status_code == 200
    con = sqlite3.connect(tmp_path / "t.db")
    tables = [
        r[0]
        for r in con.execute("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
    ]
    assert len(tables) >= 10
    assert {t: con.execute(f"SELECT count(*) FROM {t}").fetchone()[0] for t in tables} == dict.fromkeys(
        tables, 0
    )
    con.close()


def test_users_cannot_touch_each_other(app):
    with client(app) as a, client(app) as b:
        a.post("/api/guest", json={})
        b.post("/api/guest", json={})
        p = plan(a)
        plan(b)
        gid = p["goals"][0]["id"]
        sid = today(a)["sessions"][0]["id"]
        tid = add_topics(a, gid)[0]["id"]
        bid = p["blocks"][0]["id"]
        a.post(f"/api/goals/{gid}/scores", json={"date": "2026-12-28", "score": 5})
        score = next(g for g in a.get("/api/progress").json()["goals"] if g["id"] == gid)["scores"][0]["id"]
        brk = a.post("/api/breaks", json={"start": "2027-03-01", "end": "2027-03-02"}).json()["breaks"][0][
            "id"
        ]
        own = today(b)["sessions"][0]["id"]
        tries = [
            b.patch(f"/api/study/{sid}", json={"status": "done"}),
            b.delete(f"/api/study/{sid}"),
            b.patch(f"/api/study/{own}", json={"topic_id": tid}),
            b.get(f"/api/goals/{gid}/topics"),
            b.patch(f"/api/goals/{gid}", json={"name": "x"}),
            b.delete(f"/api/goals/{gid}"),
            b.post(f"/api/goals/{gid}/topics", json={"titles": ["x"]}),
            b.post(f"/api/goals/{gid}/scores", json={"date": "2026-12-28", "score": 5}),
            b.patch(f"/api/topics/{tid}", json={"done": True}),
            b.delete(f"/api/topics/{tid}"),
            b.delete(f"/api/scores/{score}"),
            b.delete(f"/api/breaks/{brk}"),
            b.patch(f"/api/blocks/{bid}", json={"goal_id": gid}),
            b.post("/api/study", json={"goal_id": gid, "date": "2026-12-28", "start": 60, "minutes": 30}),
            b.put("/api/plan", json={"slots": SLOTS, "goals": [{"id": gid, "minutes": 60}]}),
        ]
        assert [t.status_code for t in tries] == [404] * len(tries)


def test_every_private_route_needs_login(app):
    with client(app) as c:
        public = {
            "/api/health",
            "/api/me",
            "/api/guest",
            "/api/register",
            "/api/login",
            "/api/logout",
            "/api/defaults",
            "/api/plan/preview",
            "/api/info",
            "/api/leaves",
            "/api/sample",
            "/api/{rest:path}",
        }
        seen = 0
        for r in app.routes:
            path = getattr(r, "path", "")
            if not path.startswith("/api/") or path in public:
                continue
            url = re.sub(r"\{\w+\}", "1", path)
            for m in r.methods - {"HEAD"}:
                seen += 1
                assert c.request(m, url, json={}).status_code in (401, 422), (m, url)
                assert "sessions" not in c.request(m, url).text
        assert seen >= 25
        assert c.patch("/api/me", json={"name": "x"}).status_code == 401
        assert c.delete("/api/me").status_code == 401


def test_command_line_prints_vietnamese_on_plain_windows_console(tmp_path):
    from moi_toi.db import Database

    Database(tmp_path / "c.db")
    env = {**os.environ, "MOITOI_DB": str(tmp_path / "c.db"), "PYTHONIOENCODING": "cp1252", "PYTHONUTF8": "0"}
    out = subprocess.run([sys.executable, "-m", "moi_toi", "clean"], env=env, capture_output=True)
    assert out.returncode == 0 and "Đã xoá: 0" in out.stdout.decode("utf-8")


def test_csrf_and_headers(app):
    from fastapi.testclient import TestClient

    with TestClient(app) as c:
        assert c.post("/api/guest", json={}).status_code == 403
        evil = {"x-moitoi": "1", "origin": "https://evil.example"}
        assert c.post("/api/guest", json={}, headers=evil).status_code == 403
        same = {"x-moitoi": "1", "origin": "http://testserver"}
        r = c.post("/api/guest", json={}, headers=same)
        assert r.status_code == 200
        cookie = r.headers["set-cookie"].lower()
        assert "httponly" in cookie and "samesite=lax" in cookie
        assert "default-src 'self'" in r.headers["content-security-policy"]
        assert r.headers["cache-control"] == "no-store"


def test_secure_cookie(make):
    with client(make(secure=True)) as c:
        r = c.post("/api/guest", json={})
        assert r.headers["set-cookie"].startswith("__Host-moitoi=") and "Secure" in r.headers["set-cookie"]


def test_login_is_rate_limited(app):
    with client(app) as c:
        codes = [
            c.post("/api/login", json={"email": "a@b.vn", "password": "x"}).status_code for _ in range(12)
        ]
        assert codes == [401] * 10 + [429] * 2


@pytest.mark.parametrize(
    "body,msg",
    [
        ({"email": "khong-phai-email", "password": "matkhau-dai"}, "Email chưa đúng"),
        ({"email": "a@b.vn", "password": "ngan"}, "8 ký tự"),
    ],
)
def test_register_errors_are_readable(app, body, msg):
    with client(app) as c:
        r = c.post("/api/register", json=body)
        assert r.status_code == 422 and msg in r.json()["error"]


def test_unknown_timezone_falls_back(app):
    with client(app) as c:
        assert c.post("/api/guest", json={"tz": "../../etc"}).json()["user"]["tz"] == "Asia/Ho_Chi_Minh"


def test_day_follows_user_timezone(app):
    with client(app) as c:  # 14:00 UTC thứ Hai đã là thứ Ba ở Kiritimati
        assert c.post("/api/guest", json={"tz": "Pacific/Kiritimati"}).json()["user"]["today"] == "2026-12-29"


def test_empty_guests_are_removed(app, clock, tmp_path):
    with client(app) as c:
        c.post("/api/guest", json={})
        with client(app) as d:
            d.post("/api/guest", json={})
            plan(d)
    clock.days(9)
    with client(app):
        con = sqlite3.connect(tmp_path / "t.db")
        assert con.execute("SELECT count(*) FROM users").fetchone()[0] == 1
        con.close()


def test_parallel_requests_do_not_duplicate_weeks(api, app, tmp_path):
    plan(api)
    with ThreadPoolExecutor(8) as pool:
        codes = list(
            pool.map(lambda _: api.get("/api/week", params={"on": "2027-01-11"}).status_code, range(24))
        )
    assert codes == [200] * 24
    con = sqlite3.connect(tmp_path / "t.db")
    assert (
        con.execute("SELECT count(*) FROM study WHERE date>='2027-01-11' AND date<'2027-01-18'").fetchone()[0]
        == 8
    )
    con.close()


# --- lịch điện thoại ---


def test_calendar_feed(api):
    plan(api)
    path = api.post("/api/calendar").json()["path"]
    r = api.get(path)
    text = r.text
    assert r.headers["content-type"].startswith("text/calendar")
    assert text.count("BEGIN:VEVENT") == 64 and "DTSTART:20261228T133000Z" in text
    assert all(len(line.encode()) <= 75 for line in text.split("\r\n"))
    new = api.post("/api/calendar?renew=true").json()["path"]
    assert api.get(path).status_code == 404 and api.get(new).status_code == 200


# --- dữ liệu mẫu và dòng lệnh ---


@pytest.mark.parametrize("shift", range(7))
def test_demo_works_every_weekday(app, clock, shift):
    clock.days(shift)
    with client(app) as c:
        c.post("/api/guest", json={"demo": True})
        p = c.get("/api/progress").json()
        assert len(p["weeks"]) == 10 and p["rhythm"]["kept"] > 0
        assert today(c)["catch_up"]["action"] == (
            "none" if shift == 0 else "makeup" if shift < 5 else "let_go"
        )


def test_admin_commands(tmp_path, monkeypatch, capsys):
    from moi_toi.db import Database

    monkeypatch.setenv("MOITOI_DB", str(tmp_path / "cli.db"))
    assert main(["clean"]) == 1 and "Không có cơ sở dữ liệu" in capsys.readouterr().err
    assert not (tmp_path / "cli.db").exists()  # gõ nhầm chỗ không được tạo tệp trống
    db = Database(tmp_path / "cli.db")
    assert main(["reset-password", "a@b.vn"]) == 1
    with db.transaction() as con:
        service.create_user(con, "Asia/Ho_Chi_Minh", date(2026, 1, 1), "a@b.vn", "x$y")
    assert main(["reset-password", "a@b.vn"]) == 0
    assert main(["clean"]) == 0
    assert main(["backup", str(tmp_path / "copy.db")]) == 0
    copy = sqlite3.connect(tmp_path / "copy.db")
    assert copy.execute("SELECT count(*) FROM users").fetchone()[0] == 1
    copy.close()


# --- lỗi do người đọc độc lập tìm ra, giữ lại để không tái phát ---


def test_moved_session_survives_rebuild_and_is_not_recreated(api, clock):
    p = plan(api)
    clock.days(1)
    missed = today(api)["catch_up"]["missed"][0]
    url = f"/api/study/{missed['id']}"
    assert api.patch(url, json={"date": "2026-12-30", "start": 1080}).status_code == 200
    brk = api.post("/api/breaks", json={"start": "2027-03-01", "end": "2027-03-02"}).json()["breaks"][0]
    api.delete(f"/api/breaks/{brk['id']}")
    assert missed["id"] in [s["id"] for s in today(api, "2026-12-30")["sessions"]]
    keep = [{"id": g["id"], "minutes": g["minutes"]} for g in p["goals"]]
    plan(api, keep)
    assert missed["id"] in [s["id"] for s in today(api, "2026-12-30")["sessions"]]
    assert today(api)["catch_up"]["action"] == "none"


def test_done_session_is_not_scheduled_again(api):
    p = plan(api)
    tue = today(api, "2026-12-29")["sessions"][0]
    api.patch(f"/api/study/{tue['id']}", json={"date": "2026-12-28", "start": 1080})
    finish(api, tue["id"])
    keep = [{"id": g["id"], "minutes": g["minutes"]} for g in p["goals"]]
    plan(api, keep)
    assert today(api, "2026-12-29")["sessions"] == []
    mon = next(s for s in today(api)["sessions"] if s["status"] == "planned")
    finish(api, mon["id"])
    earlier = [{**s, "start": 1140, "end": 1230} if s["weekday"] == 0 else s for s in SLOTS]
    plan(api, keep, earlier)
    done_goal = [s for s in today(api)["sessions"] if s["goal_id"] == mon["goal_id"]]
    assert [s["status"] for s in done_goal if s["id"] == mon["id"]] == ["done"]
    assert not [s for s in done_goal if s["status"] == "planned"]


def test_scheduling_a_make_up_is_not_studying(api, clock):
    plan(api)
    clock.days(1)
    missed = today(api)["catch_up"]["missed"][0]
    made = api.post("/api/catch-up").json()["id"]
    p = api.get("/api/progress").json()
    assert p["rhythm"] == {"kept": 0, "due": 1} and p["days"][0]["state"] == "missed"
    assert api.patch(f"/api/study/{missed['id']}", json={"date": "2027-01-02"}).status_code == 422
    clock.days(3)
    finish(api, made)
    p = api.get("/api/progress").json()
    assert p["rhythm"]["kept"] == 1 and p["days"][0]["state"] == "done"


def test_chunked_body_is_refused(app):
    with client(app) as c:
        r = c.post("/api/login", content=(b"x" * 1000 for _ in range(200)))
        assert r.status_code == 411


def test_login_limit_per_email_ignores_address(app):
    from fastapi.testclient import TestClient

    codes = []
    for i in range(5):
        with TestClient(app, headers={"x-moitoi": "1"}, client=(f"10.0.0.{i}", 5)) as c:
            for _ in range(9):
                codes.append(c.post("/api/login", json={"email": "a@b.vn", "password": "x"}).status_code)
    assert codes.count(429) == 5 and codes[:40] == [401] * 40


def test_next_day_is_found_in_later_weeks(api, clock):
    weekdays = [{"weekday": d, "start": 1230, "end": 1320} for d in range(5)]
    plan(api, slots=weekdays)
    clock.days(5)
    assert today(api)["next"] == "2027-01-04"
    api.post("/api/breaks", json={"start": "2027-01-03", "end": "2027-01-24", "label": "Tết"})
    assert today(api)["next"] == "2027-01-25"


def test_sick_days_reported_later_are_not_missed(api, clock):
    plan(api)
    clock.days(3)
    assert len(today(api)["catch_up"]["missed"]) == 3
    api.post("/api/breaks", json={"start": "2026-12-28", "end": "2026-12-31", "label": "Ốm"})
    assert today(api)["catch_up"]["action"] == "none"
    assert api.get("/api/progress").json()["rhythm"] == {"kept": 0, "due": 0}


def test_demo_never_becomes_a_real_account(app, clock, tmp_path):
    with client(app) as c:
        assert c.post("/api/guest", json={"demo": True}).json()["user"]["demo"] is True
        r = c.post("/api/register", json={"email": "a@b.vn", "password": "matkhau-dai"}).json()["user"]
        assert r["demo"] is False and r["onboarded"] is False
    with client(app) as c:
        c.post("/api/guest", json={"demo": True})
        c.post("/api/guest", json={})
        assert c.get("/api/me").json()["user"]["onboarded"] is False
    with client(app) as c:
        c.post("/api/guest", json={"demo": True})
    clock.days(9)
    with client(app), app.state.db.connect() as con:
        assert [r[0] for r in con.execute("SELECT email FROM users")] == ["a@b.vn"]


def test_bad_moves_are_explained(api):
    p = plan(api)
    s = today(api)["sessions"][0]
    url = f"/api/study/{s['id']}"
    assert api.patch(url, json={"date": "2072-01-01"}).status_code == 422
    for key in ("date", "start", "status", "note"):
        assert api.patch(url, json={key: None}).status_code == 422
    body = {"goal_id": p["goals"][0]["id"], "date": "2027-02-08", "start": 1230, "minutes": 5}
    r = api.post("/api/study", json=body)  # tuần này chưa ai mở
    assert r.status_code == 422 and "đã có buổi" in r.json()["error"]
    api.post("/api/breaks", json={"start": "2027-01-01", "end": "2027-01-01", "label": "Tết Tây"})
    r = api.patch(url, json={"date": "2027-01-01"})
    assert r.status_code == 422 and "Tết Tây" in r.json()["error"]


def test_absurd_dates_are_refused(api):
    g = plan(api)["goals"][0]["id"]
    assert api.patch(f"/api/goals/{g}", json={"cert_date": "9999-01-01"}).status_code == 422
    assert api.get("/api/leaves?on=9999-12-31").status_code == 422
    assert api.get("/api/progress").status_code == 200


def test_buffer_that_is_over_is_not_offered(api, clock):
    plan(api)
    api.patch(f"/api/study/{today(api)['sessions'][0]['id']}", json={"status": "done"})
    for _ in range(2):
        clock.days(1)
        finish(api, today(api)["sessions"][0]["id"])
    clock.days(2)
    assert today(api)["catch_up"]["action"] == "makeup"  # 21:00 thứ Sáu, khung tới 22:00
    clock.at = clock.at.replace(hour=16)  # 23:00
    assert today(api)["catch_up"]["action"] == "let_go"
    assert api.post("/api/catch-up").status_code == 422


def test_session_ids_are_never_reused(api):
    p = plan(api)
    old = {s["id"] for d in api.get("/api/week").json()["days"] for s in d["sessions"]}
    plan(api, [{"id": g["id"], "minutes": g["minutes"]} for g in p["goals"]])
    new = {s["id"] for d in api.get("/api/week").json()["days"] for s in d["sessions"]}
    assert not old & new
    assert api.patch(f"/api/study/{max(old)}", json={"status": "skipped"}).status_code == 404


def test_new_guest_never_replaces_a_real_plan(api):
    plan(api)
    for body in ({}, {"demo": True}):
        r = api.post("/api/guest", json=body)
        assert r.status_code == 409 and r.json()["code"] == "has_plan"
    assert len(api.get("/api/plan").json()["goals"]) == 3


def test_saving_twice_after_a_lost_reply_adds_nothing(api):
    p = plan(api)
    first_id = p["goals"][0]["id"]
    body = {
        "slots": SLOTS,
        "goals": [
            {"id": first_id, "minutes": 420},
            {"name": "Guitar", "minutes": 120, "ref": "trinh-duyet-1"},
        ],
        "seen": [g["id"] for g in p["goals"]],
    }
    first = api.put("/api/plan", json=body).json()
    again = api.put("/api/plan", json=body)
    assert again.status_code == 200
    assert [g["id"] for g in again.json()["goals"]] == [g["id"] for g in first["goals"]]


def test_plan_changed_elsewhere_is_not_overwritten(api):
    p = plan(api, GOALS[:1])
    seen = [g["id"] for g in p["goals"]]
    keep = [{"id": seen[0], "minutes": 300}]
    api.put("/api/plan", json={"slots": SLOTS, "goals": [*keep, {"name": "Guitar", "minutes": 120}]})
    r = api.put("/api/plan", json={"slots": SLOTS, "goals": keep, "seen": seen})
    assert r.status_code == 409 and r.json()["code"] == "stale"
    assert {g["status"] for g in api.get("/api/plan").json()["goals"]} == {"active"}


def test_finished_time_can_be_logged_over_a_busy_hour(api):
    p = plan(api)
    body = {"goal_id": p["goals"][0]["id"], "date": "2026-12-28", "start": 1260, "minutes": 40, "done": True}
    sid = api.post("/api/study", json=body).json()["id"]
    row = next(s for s in today(api)["sessions"] if s["id"] == sid)
    assert (row["status"], row["actual"], row["kind"]) == ("done", 40, "extra")
    assert api.patch(f"/api/study/{sid}", json={"status": "planned"}).status_code == 422
    assert api.post("/api/study", json={**body, "date": "2026-12-29"}).status_code == 422


def test_subjects_are_whatever_the_user_types(api):
    assert api.get("/api/defaults").json().keys() == {"slots", "max_goals"}  # không gợi ý môn nào
    p = plan(api, [{"name": "Đàn bầu", "icon": "nhac", "minutes": 120}])
    g = p["goals"][0]
    assert (g["name"], g["icon"], g["target"], g["topics"]) == ("Đàn bầu", "nhac", None, 0)
    url = f"/api/goals/{g['id']}"
    assert api.patch(url, json={"name": "Đàn tranh", "icon": "sach"}).status_code == 200
    g = api.get("/api/plan").json()["goals"][0]
    assert (g["name"], g["icon"]) == ("Đàn tranh", "sach")
    assert api.patch(url, json={"icon": None}).status_code == 422
    assert api.patch(url, json={"icon": "la-la"}).status_code == 422
    for bad in ({"minutes": 60}, {"name": "  ", "minutes": 60}):
        r = api.put("/api/plan", json={"slots": SLOTS, "goals": [bad]})
        assert r.status_code == 422 and "Đặt tên" in r.json()["error"]


def test_pasting_topics_has_limits(api):
    g = plan(api)["goals"][0]["id"]
    url = f"/api/goals/{g}/topics"
    for bad in ([], [""], ["x"] * 101, ["x" * 121]):
        assert api.post(url, json={"titles": bad}).status_code == 422
    for _ in range(3):
        add_topics(api, g, *[f"Bài {i}" for i in range(100)])
    r = api.post(url, json={"titles": ["thừa"]})
    assert r.status_code == 422 and "300" in r.json()["error"]
