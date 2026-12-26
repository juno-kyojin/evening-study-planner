from datetime import date

import pytest
from hypothesis import given, settings
from hypothesis import strategies as st

from moi_toi import lunar, stats
from moi_toi.planner import Goal, PlanError, Slot, assign, catch_up, pieces

EVE = (20 * 60 + 30, 22 * 60)
MY_SLOTS = [Slot(d, *EVE) for d in (0, 1, 2, 3)] + [
    Slot(4, *EVE, buffer=True),
    Slot(5, 510, 720),
    Slot(6, 510, 660),
]


def hours(blocks):
    out = {}
    for b in blocks:
        out[b.goal] = out.get(b.goal, 0) + b.minutes
    return out


def test_own_schedule_gets_exact_hours():
    blocks = assign(MY_SLOTS, [Goal(1, 420), Goal(2, 120), Goal(3, 180)])
    assert hours(blocks) == {1: 420, 2: 120, 3: 180}
    assert all(b.weekday != 4 for b in blocks)


def test_same_input_same_plan():
    g = [Goal(1, 300), Goal(2, 300), Goal(3, 120)]
    assert assign(MY_SLOTS, g) == assign(MY_SLOTS, g)


@pytest.mark.parametrize(
    "slots,goals,msg",
    [
        ([], [Goal(1, 60)], "khung giờ học"),
        ([Slot(0, *EVE)], [], "một môn"),
        ([Slot(0, *EVE)], [Goal(1, 60), Goal(2, 60)], "2 môn"),
        ([Slot(0, *EVE), Slot(0, 1300, 1400)], [Goal(1, 60)], "chồng"),
        ([Slot(0, 600, 605)], [Goal(1, 60)], "20 phút"),
        ([Slot(9, *EVE)], [Goal(1, 60)], "không hợp lệ"),
        ([Slot(4, *EVE, buffer=True)], [Goal(1, 60)], "khung giờ học"),
    ],
)
def test_bad_input_is_explained(slots, goals, msg):
    with pytest.raises(PlanError, match=msg):
        assign(slots, goals)


slot = st.builds(
    lambda d, s, n: Slot(d, s, min(1440, s + n)),
    st.integers(0, 6),
    st.integers(300, 1200),
    st.integers(20, 240),
)


@settings(max_examples=150, deadline=None)
@given(
    st.lists(slot, min_size=5, max_size=7, unique_by=lambda s: s.weekday),
    st.lists(st.integers(30, 600), min_size=1, max_size=4),
)
def test_every_piece_used_and_no_goal_forgotten(slots, mins):
    goals = [Goal(i + 1, m) for i, m in enumerate(mins)]
    blocks = assign(slots, goals)
    assert [(b.weekday, b.start, b.minutes) for b in blocks] == [
        (b.weekday, b.start, b.minutes) for b in pieces(slots)
    ]
    assert {b.goal for b in blocks} == {g.id for g in goals}
    assert sum(b.minutes for b in blocks) == sum(s.end - s.start for s in slots)


def test_catch_up_rule():
    assert catch_up(0, True) == "none"
    assert catch_up(1, True) == "makeup"
    assert catch_up(1, False) == "let_go"
    assert catch_up(3, True) == "let_go"


@pytest.mark.parametrize(
    "y,m,d",
    [
        (2020, 1, 25),
        (2021, 2, 12),
        (2022, 2, 1),
        (2023, 1, 22),
        (2024, 2, 10),
        (2025, 1, 29),
        (2026, 2, 17),
        (2027, 2, 6),
        (2028, 1, 26),
        (2007, 2, 17),
    ],
)
def test_tet(y, m, d):
    assert lunar.tet(y) == date(y, m, d)


def test_lunar_details():
    assert lunar.describe(date(2027, 2, 6))["year"] == "Đinh Mùi"
    assert lunar.to_lunar(date(2023, 3, 22)) == (1, 2, 2023, True)  # nhuận tháng 2
    assert lunar.to_lunar(date(2025, 7, 25)) == (1, 6, 2025, True)  # nhuận tháng 6
    assert lunar.to_lunar(date(2024, 9, 17))[:2] == (15, 8)  # Trung thu


def test_lunar_days_are_continuous():
    prev = lunar.to_lunar(date(2000, 1, 1))
    for n in range(date(2000, 1, 2).toordinal(), date(2060, 1, 1).toordinal()):
        cur = lunar.to_lunar(date.fromordinal(n))
        assert cur[0] == prev[0] + 1 or (cur[0] == 1 and prev[0] in (29, 30)), n
        prev = cur


def test_readiness():
    d = [date(2027, 1, i) for i in range(1, 6)]
    assert stats.readiness([], 80) == {"n": 0, "mean": None, "ready": False}
    assert not stats.readiness([(d[0], 95)], 80)["ready"]  # một đề có thể do may
    r = stats.readiness([(d[0], 10), (d[1], 50), (d[2], 82), (d[3], 84)], 80)
    assert r == {"n": 3, "mean": 72, "ready": True}
    assert not stats.readiness([(d[0], 95), (d[1], 79)], 80)["ready"]
    same_day = [(d[0], 90), (d[0], 88), (d[0], 60)]
    assert not stats.readiness(same_day, 80)["ready"]


def test_certificate_dates():
    c = stats.certificate(date(2027, 3, 31), 24, date(2027, 4, 1))
    assert (c["review"], c["retake"], c["expires"]) == ("2028-07-31", "2028-09-30", "2029-03-31")
    assert c["phase"] == "valid"
    for day, phase in [((2028, 8, 1), "review"), ((2028, 10, 1), "retake"), ((2029, 3, 31), "expired")]:
        assert stats.certificate(date(2027, 3, 31), 24, date(*day))["phase"] == phase
    assert stats.add_months(date(2028, 2, 29), 12) == date(2029, 2, 28)
