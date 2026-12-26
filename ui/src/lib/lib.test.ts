import { describe, expect, it } from "vitest";
import { verdict } from "./advice";
import { addDays, addMonths, brief, clock, hours, relative, weekday } from "./date";
import { buildAxis, HOUR, minOf, shifted, yOf } from "./grid";
import { parseNumber, plain } from "./number";

describe("ngày giờ", () => {
  it("tính ngày không lệch múi giờ", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(weekday("2026-12-28")).toBe(0);
    expect(relative("2026-12-29", "2026-12-28")).toBe("ngày mai");
    expect(relative("2027-01-03", "2026-12-28")).toBe("chủ nhật, 3/1");
  });
  it("cộng tháng như máy chủ", () => {
    expect(addMonths("2028-02-29", 12)).toBe("2029-02-28");
    expect(addMonths("2027-03-31", 18)).toBe("2028-09-30");
  });
  it("viết giờ ngắn và dài", () => {
    expect([hours(90), hours(45), brief(90), brief(120), clock(1440)]).toEqual(["1 giờ 30 phút", "45 phút", "1g30", "2g", "00:00"]);
  });
});

describe("trục giờ", () => {
  const axis = buildAxis([{ start: 1230, end: 1320 }, { start: 510, end: 720 }], false);
  it("gấp khoảng trống giữa ngày", () => {
    expect(axis.segments.map((s) => [s.from, s.to, s.folded])).toEqual([[480, 780, false], [780, 1200, true], [1200, 1380, false]]);
  });
  it("đổi qua lại giữa phút và vị trí", () => {
    for (let m = 480; m <= 780; m += 15) expect(minOf(axis, yOf(axis, m))).toBeCloseTo(m);
    for (let m = 1200; m <= 1380; m += 15) expect(minOf(axis, yOf(axis, m))).toBeCloseTo(m);
  });
  it("kéo theo bước 15 phút và không ra khỏi ngày", () => {
    expect(shifted(axis, 1230, 90, HOUR / 2)).toBe(1260);
    expect(shifted(axis, 1230, 90, 5)).toBe(1230);
    expect(shifted(axis, 1230, 90, 9999)).toBe(1350);
  });
  it("không gấp khi xem cả ngày hoặc khoảng trống ngắn", () => {
    expect(buildAxis([{ start: 600, end: 660 }], true).segments).toHaveLength(1);
    expect(buildAxis([{ start: 600, end: 660 }, { start: 780, end: 840 }], false).segments.some((s) => s.folded)).toBe(false);
  });
});

describe("kết luận về điểm thử", () => {
  const say = (n: number, mean: number | null, ready: boolean) => verdict({ target: 80, ready: { n, mean, ready } })?.title;
  it("chỉ khuyên đăng ký khi máy chủ báo đủ sức", () => {
    expect([say(0, null, false), say(2, 72.5, false), say(1, 90, false), say(3, 84, true)]).toEqual(["Chưa có điểm thử", "Còn thiếu 7,5", "Gần đủ, thêm một đề nữa", "Đủ sức đăng ký thi"]);
    expect(verdict({ target: null, ready: null })).toBeNull();
  });
});

describe("đọc số", () => {
  it("hiểu cách viết của người Việt", () => {
    expect(["1.200", "1.234.567", "6,5", "6.5", " 800 ", "1.200,5"].map(parseNumber)).toEqual([1200, 1234567, 6.5, 6.5, 800, 1200.5]);
    expect(["", "abc", "-5", "1,2,3", "."].map(parseNumber)).toEqual([null, null, null, null, null]);
  });
  it("ghi ra rồi đọc lại không đổi", () => {
    for (const x of [0, 6.5, 800, 1200, 1234.25, 100000]) expect(parseNumber(plain(x))).toBe(x);
  });
});
