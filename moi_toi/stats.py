"""Đánh giá điểm thử và các mốc của chứng chỉ có hạn."""

from datetime import date

RECENT = 3


def readiness(scores: list[tuple[date, float]], target: float) -> dict:
    """Đã nên đăng ký thi chưa, dựa trên tối đa ba đề gần nhất.

    Một đề đạt có thể do may, nên cần hai đề gần nhất đều đạt mục tiêu.
    """
    # Chỉ xếp theo ngày: nhiều đề trong một ngày giữ đúng thứ tự đã ghi.
    recent = [s for _, s in sorted(scores, key=lambda x: x[0])][-RECENT:]
    if not recent:
        return {"n": 0, "mean": None, "ready": False}
    ready = len(recent) >= 2 and min(recent[-2:]) >= target
    return {"n": len(recent), "mean": round(sum(recent) / len(recent), 1), "ready": ready}


def add_months(d: date, months: int) -> date:
    y, m = divmod(d.year * 12 + d.month - 1 + months, 12)
    for day in (d.day, 30, 29, 28):
        try:
            return date(y, m + 1, min(day, d.day))
        except ValueError:
            continue
    raise ValueError(d)


def certificate(got: date, valid_months: int, today: date) -> dict:
    """Mốc thời gian của một chứng chỉ có hạn: ôn lại, thi lại, hết hạn."""
    expires = add_months(got, valid_months)
    retake = add_months(got, round(valid_months * 0.75))
    review = add_months(got, round(valid_months * 2 / 3))
    if today >= expires:
        phase = "expired"
    elif today >= retake:
        phase = "retake"
    elif today >= review:
        phase = "review"
    else:
        phase = "valid"
    return {
        "got": got.isoformat(),
        "review": review.isoformat(),
        "retake": retake.isoformat(),
        "expires": expires.isoformat(),
        "phase": phase,
        "days_left": (expires - today).days,
    }
