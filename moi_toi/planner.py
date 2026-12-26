"""Xếp các mục tiêu vào khung giờ rảnh trong tuần. Không phụ thuộc cơ sở dữ liệu."""

from collections import Counter
from dataclasses import dataclass, replace

SPLIT_FROM = 150  # khung từ 2,5 giờ trở lên thì chia hai môn
TAIL = 60
MIN_SLOT, MAX_SLOT = 20, 360


class PlanError(ValueError):
    """Lịch không hợp lệ. Nội dung lỗi hiển thị thẳng cho người dùng."""


@dataclass(frozen=True)
class Slot:
    weekday: int  # 0 là thứ Hai
    start: int  # phút trong ngày
    end: int
    buffer: bool = False


@dataclass(frozen=True)
class Goal:
    id: int
    minutes: int  # số phút mong muốn mỗi tuần


@dataclass(frozen=True)
class Block:
    weekday: int
    start: int
    minutes: int
    goal: int


DAY = ["thứ Hai", "thứ Ba", "thứ Tư", "thứ Năm", "thứ Sáu", "thứ Bảy", "Chủ nhật"]


def check_slots(slots: list[Slot]) -> None:
    for s in slots:
        if not 0 <= s.weekday <= 6 or not 0 <= s.start < 1440 or not 0 < s.end <= 1440:
            raise PlanError("Khung giờ không hợp lệ.")
        if not MIN_SLOT <= s.end - s.start <= MAX_SLOT:
            raise PlanError(f"Khung giờ {DAY[s.weekday]} phải dài từ 20 phút đến 6 giờ.")
    order = sorted(slots, key=lambda s: (s.weekday, s.start))
    for a, b in zip(order, order[1:], strict=False):
        if a.weekday == b.weekday and b.start < a.end:
            raise PlanError(f"Hai khung giờ {DAY[a.weekday]} bị chồng lên nhau.")


def pieces(slots: list[Slot]) -> list[Block]:
    """Cắt khung giờ thành các buổi. Buổi tối giữ một môn, khung dài chia hai."""
    out = []
    for s in sorted(slots, key=lambda s: (s.weekday, s.start)):
        if s.buffer:
            continue
        length = s.end - s.start
        if length >= SPLIT_FROM:
            out.append(Block(s.weekday, s.start, length - TAIL, 0))
            out.append(Block(s.weekday, s.end - TAIL, TAIL, 0))
        else:
            out.append(Block(s.weekday, s.start, length, 0))
    return out


def targets(goals: list[Goal], available: int) -> dict[int, float]:
    """Chia thời gian rảnh theo đúng tỉ lệ mong muốn của từng mục tiêu."""
    want = sum(g.minutes for g in goals)
    return {g.id: g.minutes * available / want for g in goals}


def _cost(blocks: list[Block], goal_of: list[int], want: dict[int, float]) -> float:
    got = dict.fromkeys(want, 0)
    days: Counter = Counter()
    for b, g in zip(blocks, goal_of, strict=True):
        got[g] += b.minutes
        days[(b.weekday, g)] += 1
    cost = sum((got[g] - want[g]) ** 2 for g in want) / 100
    cost += sum(10_000 for g in want if got[g] == 0)
    cost += sum(12 * (n - 1) for n in days.values())  # cùng ngày thì nên đổi môn
    for g in want:  # rải đều: phạt hai ngày liền nhau cùng một môn nhỏ
        ds = sorted(d for d, x in days if x == g)
        share = want[g] / max(1, sum(want.values()))
        cost += sum(4 * (1 - share) for a, b in zip(ds, ds[1:], strict=False) if b - a == 1)
    return cost


def assign(slots: list[Slot], goals: list[Goal]) -> list[Block]:
    """Xếp mỗi buổi một mục tiêu sao cho số giờ gần mong muốn nhất và rải đều.

    Cùng đầu vào luôn cho cùng kết quả: bắt đầu bằng cách xếp tham lam rồi cải
    thiện dần bằng đổi một buổi hoặc hoán đổi hai buổi.
    """
    check_slots(slots)
    goals = [g for g in goals if g.minutes > 0]
    if not goals:
        raise PlanError("Cần ít nhất một môn học.")
    blocks = pieces(slots)
    if not blocks:
        raise PlanError("Cần ít nhất một khung giờ học.")
    if len(blocks) < len(goals):
        raise PlanError(
            f"Bạn có {len(goals)} môn nhưng chỉ {len(blocks)} buổi mỗi tuần. Thêm khung giờ hoặc bớt môn."
        )
    want = targets(goals, sum(b.minutes for b in blocks))
    ids = [g.id for g in goals]
    left = dict(want)
    pick = [0] * len(blocks)
    for i in sorted(range(len(blocks)), key=lambda i: (-blocks[i].minutes, i)):
        g = max(ids, key=lambda g: (left[g], -ids.index(g)))
        pick[i] = g
        left[g] -= blocks[i].minutes
    best = _cost(blocks, pick, want)
    improved = True
    while improved:
        improved = False
        options = []
        for i in range(len(blocks)):
            options += [((i, g),) for g in ids if g != pick[i]]
            options += [((i, pick[j]), (j, pick[i])) for j in range(i + 1, len(blocks)) if pick[i] != pick[j]]
        for move in options:
            trial = pick.copy()
            for i, g in move:
                trial[i] = g
            cost = _cost(blocks, trial, want)
            if cost < best - 1e-9:
                pick, best, improved = trial, cost, True
    return [replace(b, goal=g) for b, g in zip(blocks, pick, strict=True)]


def catch_up(missed: int, buffer_free: bool) -> str:
    """Quy tắc bù bài: lỡ một buổi thì bù, lỡ nhiều hơn thì bỏ qua."""
    if missed == 0:
        return "none"
    if missed == 1 and buffer_free:
        return "makeup"
    return "let_go"
