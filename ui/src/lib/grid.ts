// Trục giờ của lịch tuần. Khoảng trống dài giữa ngày được gấp lại, vì người học buổi tối
// không cần nhìn tám giờ làm việc trống trơn.
export interface Segment { from: number; to: number; folded: boolean; y: number; h: number }
export interface Axis { segments: Segment[]; height: number }
export const HOUR = 52;
const FOLD = 34, MIN_FOLD = 180;

export function buildAxis(spans: { start: number; end: number }[], full: boolean): Axis {
  if (full || !spans.length) return seal([{ from: 360, to: 1440, folded: false }]);
  const busy = Array.from({ length: 24 }, () => false);
  for (const s of spans) for (let h = Math.max(0, Math.floor((s.start - 30) / 60)); h < Math.min(24, Math.ceil((s.end + 30) / 60)); h++) busy[h] = true;
  const first = busy.indexOf(true), last = busy.lastIndexOf(true);
  const out: { from: number; to: number; folded: boolean }[] = [];
  for (let h = first; h <= last; h++) {
    const folded = !busy[h], prev = out.at(-1);
    if (prev && prev.folded === folded) prev.to = (h + 1) * 60;
    else out.push({ from: h * 60, to: (h + 1) * 60, folded });
  }
  for (const s of out) if (s.folded && s.to - s.from < MIN_FOLD) s.folded = false;
  return seal(out.reduce<typeof out>((a, s) => {
    const prev = a.at(-1);
    if (prev && !prev.folded && !s.folded) prev.to = s.to; else a.push({ ...s });
    return a;
  }, []));
}
function seal(list: { from: number; to: number; folded: boolean }[]): Axis {
  let y = 0;
  const segments = list.map((s) => { const h = s.folded ? FOLD : ((s.to - s.from) / 60) * HOUR; const out = { ...s, y, h }; y += h; return out; });
  return { segments, height: y };
}
export function yOf(axis: Axis, min: number): number {
  for (const s of axis.segments) if (min <= s.to) return s.y + (Math.max(0, min - s.from) / (s.to - s.from)) * s.h;
  return axis.height;
}
export function minOf(axis: Axis, y: number): number {
  for (const s of axis.segments) if (y <= s.y + s.h) return s.from + (Math.max(0, y - s.y) / s.h) * (s.to - s.from);
  return axis.segments.at(-1)?.to ?? 1440;
}
/** Kéo một buổi: giờ mới sau khi dịch `dy` điểm ảnh, làm tròn 15 phút và nằm trọn trong ngày. */
export function shifted(axis: Axis, start: number, minutes: number, dy: number): number {
  const at = Math.round(minOf(axis, yOf(axis, start) + dy) / 15) * 15;
  return Math.min(Math.max(0, at), 1440 - minutes);
}
