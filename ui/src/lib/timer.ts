// Đồng hồ học: lưu mốc thời gian, nên tải lại trang, khoá máy hay qua nửa đêm vẫn đếm đúng.
import { useEffect, useSyncExternalStore, useState } from "react";

export interface Timer { id: number; date: string; start: number; minutes: number; goal: number; name: string; since: number | null; saved: number }
const KEY = "moitoi-timer";
const listeners = new Set<() => void>();
let raw: string | null | undefined;
let cached: Timer | null = null;

function read(): Timer | null {
  const now = localStorage.getItem(KEY);
  if (now !== raw) {
    raw = now;
    try { cached = now ? (JSON.parse(now) as Timer) : null; } catch { cached = null; }
  }
  return cached;
}
function write(t: Timer | null) {
  if (t) localStorage.setItem(KEY, JSON.stringify(t)); else localStorage.removeItem(KEY);
  for (const f of listeners) f();
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  window.addEventListener("storage", f);
  return () => { listeners.delete(f); window.removeEventListener("storage", f); };
};

export const timer = {
  get: read,
  start(x: { id: number; date: string; start: number; minutes: number }, goal: { id: number; name: string }) {
    write({ id: x.id, date: x.date, start: x.start, minutes: x.minutes, goal: goal.id, name: goal.name, since: Date.now(), saved: 0 });
  },
  toggle() {
    const t = read();
    if (t) write(t.since ? { ...t, saved: t.saved + Date.now() - t.since, since: null } : { ...t, since: Date.now() });
  },
  follow(id: number) { const t = read(); if (t && t.id !== id) write({ ...t, id }); },
  stop() { write(null); },
};
export const elapsed = (t: Timer | null) => (t ? Math.max(0, Math.floor((t.saved + (t.since ? Date.now() - t.since : 0)) / 1000)) : 0);
export const useTimer = () => useSyncExternalStore(subscribe, read, () => null);
export function useSeconds(t: Timer | null) {
  const [, beat] = useState(0);
  useEffect(() => {
    if (!t?.since) return;
    const id = setInterval(() => beat((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, [t?.since]);
  return elapsed(t);
}
export const mmss = (sec: number) => {
  const h = Math.floor(sec / 3600), two = (x: number) => String(x).padStart(2, "0");
  return `${h ? `${h}:` : ""}${two(Math.floor(sec / 60) % 60)}:${two(sec % 60)}`;
};
