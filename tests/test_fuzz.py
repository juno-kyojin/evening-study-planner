"""Thao tác ngẫu nhiên nhiều tuần liền, sau mỗi bước kiểm tra những điều luôn phải đúng."""

import random

import pytest
from conftest import client


def random_plan(rng, goals):
    slots = []
    for wd in rng.sample(range(7), rng.randint(3, 7)):
        start = rng.randrange(420, 1200, 15)
        length = rng.choice([45, 60, 90, 150, 210])
        slots.append({"weekday": wd, "start": start, "end": start + length, "buffer": rng.random() < 0.2})
    known = rng.sample(goals, min(len(goals), rng.randint(0, 2)))
    chosen = [{"id": g["id"], "minutes": rng.choice([60, 180, 420])} for g in known]
    if len(goals) < 5 or not chosen:
        chosen.append({"name": f"Môn {rng.randint(1, 99)}", "minutes": rng.choice([60, 120, 300])})
    return {"slots": slots, "goals": chosen}


def check(con, today):
    rows = [dict(r) for r in con.execute("SELECT * FROM study ORDER BY date,start,id")]
    live = [r for r in rows if r["status"] != "skipped"]
    for a, b in zip(live, live[1:], strict=False):
        if a["date"] == b["date"]:
            assert a["start"] + a["minutes"] <= b["start"], ("chồng giờ", a, b)
    breaks = [tuple(r) for r in con.execute('SELECT start,"end" FROM breaks')]
    for r in rows:
        assert r["start"] + r["minutes"] <= 1440
        assert (r["actual"] is not None) == (r["status"] == "done"), r
        if r["status"] == "done":
            assert r["date"] <= today, ("học trước ngày", r)
        on_break = any(a <= r["date"] <= b for a, b in breaks)
        if r["kind"] != "extra" and r["status"] == "planned" and r["date"] > today:
            assert not on_break, ("có buổi trong kỳ nghỉ", r)
    slots = [(r["slot_date"], r["slot_start"]) for r in rows if r["kind"] == "plan"]
    assert len(slots) == len(set(slots)), "một chỗ trong lịch có hai buổi"
    active = {r[0] for r in con.execute("SELECT id FROM goals WHERE status='active'")}
    for r in rows:
        if r["kind"] == "plan" and r["status"] == "planned" and r["date"] > today:
            assert r["goal_id"] in active, ("buổi của mục tiêu đã dừng", r)


@pytest.mark.parametrize("seed", range(12))
def test_random_weeks_keep_the_rules(app, clock, seed):
    rng = random.Random(seed)
    db = app.state.db
    with client(app) as c:
        c.post("/api/guest", json={})
        while c.put("/api/plan", json=random_plan(rng, [])).status_code != 200:
            pass
        done = {}
        for _ in range(110):
            today = c.get("/api/me").json()["user"]["today"]
            on = f"{today[:8]}{rng.randint(1, 28):02d}" if rng.random() < 0.3 else None
            week = c.get("/api/week", params={"on": on} if on else {}).json()
            sessions = [x for d in week["days"] for x in d["sessions"]]
            pick = rng.choice(sessions)["id"] if sessions else 0
            day = rng.choice(week["days"])["date"]
            goals = week["goals"]
            step = rng.randrange(13)
            if step <= 2:
                clock.days(rng.choice([1, 1, 1, 2, 9]))
            elif step <= 4:
                c.patch(f"/api/study/{pick}", json={"status": "done"})
            elif step == 5:
                c.patch(f"/api/study/{pick}", json={"status": rng.choice(["skipped", "planned"])})
            elif step == 6:
                c.patch(f"/api/study/{pick}", json={"date": day, "start": rng.randrange(300, 1400, 15)})
            elif step == 7:
                c.post("/api/catch-up")
            elif step == 8:
                c.post("/api/let-go")
            elif step == 9:
                c.put("/api/plan", json=random_plan(rng, goals))
            elif step == 10:
                c.post("/api/breaks", json={"start": day, "end": week["days"][-1]["date"]})
            elif step == 11 and week["breaks"]:
                c.delete(f"/api/breaks/{rng.choice(week['breaks'])['id']}")
            elif step == 12:
                body = {"goal_id": goals[0]["id"], "date": day, "start": rng.randrange(300, 1380, 15)}
                c.post("/api/study", json={**body, "minutes": 45})
            for path in ("/api/day", "/api/progress", "/api/week"):
                assert c.get(path).status_code == 200
            with db.connect() as con:
                check(con, c.get("/api/me").json()["user"]["today"])
                now = {r[0]: r[1] for r in con.execute("SELECT id,status FROM study")}
            assert all(i in now for i in done if done[i] == "done"), "mất buổi đã học"
            done = now
