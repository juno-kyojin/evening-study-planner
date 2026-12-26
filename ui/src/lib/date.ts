// Ngày luôn là chuỗi "2026-12-28" theo giờ của người dùng, không đi qua múi giờ của máy.
import type { Lunar } from "./types";

export const WEEKDAYS = ["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ nhật"] as const;
export const SHORT = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"] as const;
const utc = (iso: string) => new Date(iso + "T00:00:00Z").getTime();
export const addDays = (iso: string, n: number) => new Date(utc(iso) + n * 864e5).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((utc(b) - utc(a)) / 864e5);
export const weekday = (iso: string) => (new Date(utc(iso)).getUTCDay() + 6) % 7;
export const parts = (iso: string) => iso.split("-").map(Number) as [number, number, number];
export const dm = (iso: string) => { const [, m, d] = parts(iso); return `${d}/${m}`; };
export const dmy = (iso: string) => { const [y, m, d] = parts(iso); return `${d}/${m}/${y}`; };
export const longDay = (iso: string) => { const [, m, d] = parts(iso); return `${WEEKDAYS[weekday(iso)]}, ${d} tháng ${m}`; };
/** Cùng cách tính với stats.add_months ở máy chủ. */
export const addMonths = (iso: string, months: number) => {
  const [y, m, d] = parts(iso), at = y * 12 + m - 1 + months, year = Math.floor(at / 12), month = at % 12;
  const last = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${year}-${String(month + 1).padStart(2, "0")}-${String(Math.min(d, last)).padStart(2, "0")}`;
};
export const lower = (s: string) => s.replace(/^Thứ/, "thứ").replace(/^Chủ/, "chủ");
export const relative = (iso: string, today: string) => {
  const n = daysBetween(today, iso);
  return n === 0 ? "hôm nay" : n === 1 ? "ngày mai" : n === -1 ? "hôm qua" : `${lower(WEEKDAYS[weekday(iso)]!)}, ${dm(iso)}`;
};
export const clock = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
export const toMin = (hhmm: string) => { const [a = 0, b = 0] = hhmm.split(":").map(Number); return a * 60 + b; };
export const hours = (min: number) => {
  if (min < 60) return `${min} phút`;
  const h = Math.floor(min / 60), m = min % 60;
  return m ? `${h} giờ ${m} phút` : `${h} giờ`;
};
/** Dạng ngắn cho chỗ hẹp: 1g30. */
export const brief = (min: number) => min < 60 ? `${min}p` : `${Math.floor(min / 60)}g${min % 60 ? String(min % 60).padStart(2, "0") : ""}`;
const number = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });
export const num = (x: number) => number.format(x);
const MONTHS = ["Giêng", "Hai", "Ba", "Tư", "Năm", "Sáu", "Bảy", "Tám", "Chín", "Mười", "Mười Một", "Chạp"];
export const lunarText = (l: Lunar) => `${l.day <= 10 ? "Mùng " : ""}${l.day} tháng ${MONTHS[l.month - 1]}${l.leap ? " nhuận" : ""} âm lịch`;
