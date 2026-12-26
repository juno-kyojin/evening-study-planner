"""Đổi ngày dương sang âm lịch Việt Nam (múi giờ +7).

Thuật toán thiên văn của Hồ Ngọc Đức, dựa trên công thức trăng mới và kinh độ
mặt trời của Jean Meeus. Đúng cho các năm 1900 đến 2199.
"""

from datetime import date
from math import floor, pi, sin

TZ = 7.0
CAN = ["Giáp", "Ất", "Bính", "Đinh", "Mậu", "Kỷ", "Canh", "Tân", "Nhâm", "Quý"]
CHI = ["Tý", "Sửu", "Dần", "Mão", "Thìn", "Tỵ", "Ngọ", "Mùi", "Thân", "Dậu", "Tuất", "Hợi"]


def _jd(d: date) -> int:
    return d.toordinal() + 1721425


def _new_moon_day(k: int) -> int:
    t = k / 1236.85
    t2, t3, dr = t * t, t * t * t, pi / 180
    jd1 = 2415020.75933 + 29.53058868 * k + 0.0001178 * t2 - 0.000000155 * t3
    jd1 += 0.00033 * sin((166.56 + 132.87 * t - 0.009173 * t2) * dr)
    m = 359.2242 + 29.10535608 * k - 0.0000333 * t2 - 0.00000347 * t3
    mpr = 306.0253 + 385.81691806 * k + 0.0107306 * t2 + 0.00001236 * t3
    f = 21.2964 + 390.67050646 * k - 0.0016528 * t2 - 0.00000239 * t3
    c1 = (0.1734 - 0.000393 * t) * sin(m * dr) + 0.0021 * sin(2 * dr * m)
    c1 += -0.4068 * sin(mpr * dr) + 0.0161 * sin(dr * 2 * mpr)
    c1 -= 0.0004 * sin(dr * 3 * mpr)
    c1 += 0.0104 * sin(dr * 2 * f) - 0.0051 * sin(dr * (m + mpr))
    c1 -= 0.0074 * sin(dr * (m - mpr)) - 0.0004 * sin(dr * (2 * f + m))
    c1 -= 0.0004 * sin(dr * (2 * f - m)) + 0.0006 * sin(dr * (2 * f + mpr))
    c1 += 0.0010 * sin(dr * (2 * f - mpr)) + 0.0005 * sin(dr * (2 * mpr + m))
    if t < -11:
        delta = 0.001 + 0.000839 * t + 0.0002261 * t2 - 0.00000845 * t3 - 0.000000081 * t * t3
    else:
        delta = -0.000278 + 0.000265 * t + 0.000262 * t2
    return floor(jd1 + c1 - delta + 0.5 + TZ / 24)


def _sun_sector(jdn: int) -> int:
    """Cung hoàng đạo 0..11 của mặt trời lúc nửa đêm đầu ngày."""
    t = (jdn - 2451545.5 - TZ / 24) / 36525
    t2, dr = t * t, pi / 180
    m = 357.52910 + 35999.05030 * t - 0.0001559 * t2 - 0.00000048 * t * t2
    l0 = 280.46645 + 36000.76983 * t + 0.0003032 * t2
    dl = (1.914600 - 0.004817 * t - 0.000014 * t2) * sin(dr * m)
    dl += (0.019993 - 0.000101 * t) * sin(dr * 2 * m) + 0.000290 * sin(dr * 3 * m)
    lon = (l0 + dl) * dr
    lon -= pi * 2 * floor(lon / (pi * 2))
    return floor(lon / pi * 6)


def _month11(year: int) -> int:
    off = _jd(date(year, 12, 31)) - 2415021
    k = floor(off / 29.530588853)
    nm = _new_moon_day(k)
    return _new_moon_day(k - 1) if _sun_sector(nm) >= 9 else nm


def _leap_offset(a11: int) -> int:
    k = floor((a11 - 2415021.076998695) / 29.530588853 + 0.5)
    i, arc = 1, _sun_sector(_new_moon_day(k + 1))
    while True:
        last = arc
        i += 1
        arc = _sun_sector(_new_moon_day(k + i))
        if arc == last or i >= 14:
            return i - 1


def to_lunar(d: date) -> tuple[int, int, int, bool]:
    """Trả về (ngày, tháng, năm, tháng nhuận)."""
    dn = _jd(d)
    k = floor((dn - 2415021.076998695) / 29.530588853) + 1
    while (start := _new_moon_day(k)) > dn:  # có khi phải lùi hai tháng, ví dụ 05/2054
        k -= 1
    a11, b11 = _month11(d.year), _month11(d.year)
    if a11 >= start:
        year, a11 = d.year, _month11(d.year - 1)
    else:
        year, b11 = d.year + 1, _month11(d.year + 1)
    diff = floor((start - a11) / 29)
    month, leap = diff + 11, False
    if b11 - a11 > 365:
        lo = _leap_offset(a11)
        if diff >= lo:
            month = diff + 10
            leap = diff == lo
    if month > 12:
        month -= 12
    if month >= 11 and diff < 4:
        year -= 1
    return dn - start + 1, month, year, leap


def year_name(year: int) -> str:
    return f"{CAN[(year + 6) % 10]} {CHI[(year + 8) % 12]}"


def describe(d: date) -> dict:
    day, month, year, leap = to_lunar(d)
    return {"day": day, "month": month, "leap": leap, "year": year_name(year)}


def tet(year: int) -> date:
    """Mùng 1 Tết của một năm dương lịch."""
    for n in range(date(year, 1, 19).toordinal(), date(year, 2, 23).toordinal()):
        d = date.fromordinal(n)
        if to_lunar(d)[:2] == (1, 1):
            return d
    raise ValueError(year)
