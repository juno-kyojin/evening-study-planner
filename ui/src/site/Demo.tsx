// Các ví dụ trên trang giới thiệu, dựng bằng đúng những thành phần của ứng dụng.
import { CheckCircleIcon, LifebuoyIcon, PlayIcon } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useState } from "react";
import { Dot, SubjectIcon } from "@/components/subject";
import { Bar, Button, DatePicker, Field, Notice, Segmented, Stepper } from "@/components/ui";
import { type GridItem, WeekGrid, WeekList } from "@/components/WeekGrid";
import { api, message } from "@/lib/api";
import { cn } from "@/lib/cn";
import { addDays, addMonths, clock, hours, num, parts, SHORT, WEEKDAYS, weekday } from "@/lib/date";
import { verdict } from "@/lib/advice";
import type { IconName, Lunar } from "@/lib/types";
import { CertLine } from "@/pages/Subjects";

const SUBJECTS: { icon: IconName; name: string; minutes: number; color: number }[] = [{ icon: "tai-nghe", name: "Tiếng Anh", minutes: 420, color: 0 }, { icon: "ma", name: "Lập trình", minutes: 180, color: 1 }, { icon: "ve", name: "Thiết kế", minutes: 120, color: 2 }];
interface Block { weekday: number; start: number; minutes: number; goal: number }
const EVE = { start: 1230, end: 1320 }, FREE = [EVE, EVE, EVE, EVE, null, { start: 510, end: 720 }, { start: 510, end: 660 }] as const;
const FIRST: Block[] = [[0, 1230, 90, 1], [1, 1230, 90, 0], [2, 1230, 90, 1], [3, 1230, 90, 0], [5, 510, 150, 0], [5, 660, 60, 2], [6, 510, 90, 0], [6, 600, 60, 2]].map(([weekday, start, minutes, goal]) => ({ weekday, start, minutes, goal }) as Block);
const NOTES = ["Nghe hội thoại", "Đọc ghi tệp", "Kiểu chữ"];
const item = (b: Block, i: number, more?: Partial<GridItem>): GridItem => ({ id: String(i), day: b.weekday, start: b.start, minutes: b.minutes, title: SUBJECTS[b.goal]!.name, color: SUBJECTS[b.goal]!.color, note: NOTES[b.goal], ...more });

/** Ngày hôm nay chỉ biết ở trình duyệt, nên bản dựng sẵn chưa có ngày. */
export function useToday() {
  const [today, set] = useState<string | null>(null);
  useEffect(() => { const d = new Date(); set(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`); }, []);
  return today;
}

export function HeroWindow() {
  const today = useToday() ?? "2026-12-30", wd = weekday(today), monday = addDays(today, -wd);
  const items = FIRST.map((b, i) => item(b, i, { state: b.weekday < wd ? "done" : "planned" }));
  const done = SUBJECTS.map((_, g) => FIRST.filter((b) => b.goal === g && b.weekday < wd).reduce((a, b) => a + b.minutes, 0));
  const tonight = FIRST.filter((b) => b.weekday === wd);
  const list = (tonight.length ? tonight : FIRST.filter((b) => b.weekday === 5)).map((b) => <li key={b.start} className="flex items-center gap-3"><SubjectIcon icon={SUBJECTS[b.goal]!.icon} color={b.goal} size={40} solid /><div className="min-w-0"><p className="font-semibold">{SUBJECTS[b.goal]!.name}</p><p className="text-sm text-muted">{clock(b.start)}, {NOTES[b.goal]}</p></div></li>);
  return (
    <div role="img" aria-label="Màn hình lịch tuần của Mỗi Tối: tám buổi học tiếng Anh, lập trình, thiết kế nằm vào các buổi tối và cuối tuần" className="mx-auto overflow-hidden rounded-xl bg-panel shadow-[0_0_0_1px_rgb(22_24_27/.12),0_30px_60px_-20px_rgb(60_40_0/.45)]">
      <div className="grid lg:grid-cols-[1fr_17rem]">
        <div className="hidden min-w-0 md:block"><div className="flex items-baseline justify-between px-5 pb-1 pt-4"><p className="text-lg font-semibold tracking-tight">Tuần này</p><p className="text-sm text-muted">8 buổi, 12 giờ</p></div>
          <WeekGrid days={Array.from({ length: 7 }, (_, i) => ({ date: addDays(monday, i) }))} today={wd} items={items} buffers={[{ day: 4, start: 1230, end: 1320 }]} /></div>
        <div className="grid content-start gap-6 border-line p-5 md:border-t lg:border-l lg:border-t-0">
          <div><p className="mb-3 font-semibold">{tonight.length ? "Hôm nay" : "Thứ Bảy"}</p><ul className="grid gap-3">{list}</ul><span aria-hidden className="mt-4 flex h-11 items-center justify-center gap-2 rounded-lg bg-brand font-medium text-on-brand"><PlayIcon size={16} weight="fill" />Bắt đầu học</span></div>
          <div><p className="mb-3 font-semibold">Tuần này</p><ul className="grid gap-3">{SUBJECTS.map((s, g) => <li key={s.name}><div className="mb-1.5 flex justify-between text-sm"><span className="flex items-center gap-2"><Dot color={s.color} />{s.name}</span><span className="tabular-nums text-muted">{hours(done[g]!)} / {hours(s.minutes)}</span></div><Bar value={done[g]!} max={s.minutes} color={`var(--s${s.color})`} /></li>)}</ul></div>
        </div>
      </div>
    </div>
  );
}

export function PlannerDemo() {
  const [free, setFree] = useState([true, true, true, true, false, true, true]), [want, setWant] = useState(SUBJECTS.map((s) => s.minutes)), [blocks, setBlocks] = useState(FIRST), [error, setError] = useState("");
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!touched) return;
    let live = true;
    const id = setTimeout(async () => {
      try {
        const slots = free.flatMap((on, d) => (on ? [{ weekday: d, ...(FREE[d] ?? EVE) }] : []));
        const r = await api<{ blocks: Block[] }>("POST", "/plan/preview", { slots, goals: want.map((minutes) => ({ minutes })) });
        if (live) { setBlocks(r.blocks); setError(""); }
      } catch (e) { if (live) setError(message(e)); }
    }, 120);
    return () => { live = false; clearTimeout(id); };
  }, [free, want, touched]);
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] overflow-hidden rounded-2xl border border-line bg-panel lg:grid-cols-[19rem_minmax(0,1fr)]">
      <div className="grid content-start gap-7 border-line p-5 max-lg:border-b sm:p-6 lg:border-r">
        <fieldset><legend className="mb-3 font-semibold">Những ngày bạn rảnh</legend><div className="grid grid-cols-7 gap-1">{SHORT.map((d, i) => <button key={d} type="button" aria-pressed={free[i]} onClick={() => { setTouched(true); setFree((f) => f.map((x, k) => (k === i ? !x : x))); }} className="h-11 rounded-lg border border-line-strong text-sm font-medium text-muted hover:border-faint aria-pressed:border-transparent aria-pressed:bg-lamp aria-pressed:text-[#16181b]"><span aria-hidden>{d}</span><span className="sr-only">{WEEKDAYS[i]}</span></button>)}</div></fieldset>
        <div><p className="mb-3 font-semibold">Số giờ mỗi tuần</p><ul className="grid gap-3">{SUBJECTS.map((s, i) => <li key={s.name} className="flex items-center justify-between gap-3"><span className="flex items-center gap-2"><Dot color={s.color} />{s.name}</span><Stepper label={`giờ ${s.name}`} value={want[i]!} step={60} min={60} max={900} format={hours} onChange={(v) => { setTouched(true); setWant((w) => w.map((x, k) => (k === i ? v : x))); }} /></li>)}</ul></div>
      </div>
      <div className="min-w-0" aria-live="polite">{error ? <p className="px-6 py-20 text-center text-muted">{error}</p> : <><WeekList className="md:hidden" items={blocks.map((b, i) => item(b, i))} /><WeekGrid className="max-md:hidden" days={SHORT.map(() => ({}))} items={blocks.map((b, i) => item(b, i, { note: undefined }))} /></>}</div>
    </div>
  );
}

const NIGHT = [
  { time: "20:30", name: "Mở lên là biết học gì", text: "Môn, chủ đề và thời lượng đã có sẵn. Bấm Bắt đầu học." },
  { time: "21:12", name: "Đồng hồ chạy, bạn học", text: "Tạm dừng lúc nào cũng được. Khoá máy hay tải lại trang vẫn đếm đúng." },
  { time: "22:00", name: "Ghi lại rồi nghỉ", text: "Đánh dấu chủ đề đã nắm. Chủ đề tiếp theo tự vào buổi sau." },
];
function Phone({ children, time }: { children: ReactNode; time: string }) {
  return <div className="mx-auto w-full max-w-[19rem] rounded-[2.75rem] bg-[#16181b] p-2 shadow-[0_24px_48px_-20px_rgb(16_20_24/.5)]"><div className="flex h-[34rem] flex-col overflow-hidden rounded-[2.3rem] bg-canvas px-5 pb-6 pt-4"><p className="text-sm font-semibold tabular-nums">{time}</p>{children}</div></div>;
}
export function NightDemo() {
  const [step, setStep] = useState(0), r = 88, len = 2 * Math.PI * r;
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-center gap-10 lg:grid-cols-[minmax(0,1fr)_24rem] lg:gap-20">
      <ol className="grid gap-2">{NIGHT.map((n, i) => <li key={n.time}><button type="button" aria-pressed={i === step} onClick={() => setStep(i)} className="grid w-full grid-cols-[4.5rem_1fr] gap-x-5 rounded-2xl p-5 text-left transition-colors hover:bg-canvas aria-pressed:bg-canvas"><span className="text-xl font-semibold tabular-nums">{n.time}</span><span><span className="block text-xl font-semibold tracking-tight">{n.name}</span><span className="mt-1 block text-muted">{n.text}</span></span></button></li>)}</ol>
      <div aria-live="polite" className="rounded-3xl bg-lamp px-4 py-10"><Phone time={NIGHT[step]!.time}>
        {step === 0 && <div className="flex flex-1 flex-col"><p className="mt-6 text-xl font-semibold tracking-tight">Thứ Tư, 30 tháng 12</p><div className="mt-5 rounded-xl border border-line bg-panel p-4"><SubjectIcon icon="ma" color={1} size={48} solid /><p className="mt-4 text-lg font-semibold">Lập trình</p><p className="text-muted">Đọc ghi tệp, 1 giờ 30 phút</p></div><span className="mt-auto flex h-12 items-center justify-center gap-2 rounded-lg bg-brand font-medium text-on-brand"><PlayIcon size={17} weight="fill" aria-hidden />Bắt đầu học</span></div>}
        {step === 1 && <div className="grid flex-1 content-center justify-items-center gap-6 text-center"><div><p className="text-lg font-semibold">Lập trình</p><p className="text-muted">Đọc ghi tệp</p></div><div className="relative grid size-52 place-items-center"><svg viewBox="0 0 200 200" className="absolute inset-0 -rotate-90" aria-hidden><circle cx="100" cy="100" r={r} fill="none" stroke="var(--line)" strokeWidth="9" /><circle cx="100" cy="100" r={r} fill="none" stroke="var(--lamp)" strokeWidth="9" strokeLinecap="round" strokeDasharray={len} strokeDashoffset={len * (1 - 42 / 90)} /></svg><div><p className="text-4xl font-semibold tabular-nums tracking-tight">42:10</p><p className="mt-1 text-sm text-muted">mục tiêu 1 giờ 30 phút</p></div></div></div>}
        {step === 2 && <div className="grid flex-1 content-center justify-items-center gap-4 text-center"><CheckCircleIcon size={64} weight="fill" className="text-lamp" aria-hidden /><div><p className="text-xl font-semibold tracking-tight">Xong buổi học hôm nay</p><p className="mt-1 text-muted">Bạn đã học 1 giờ 30 phút</p></div><div className="mt-4 w-full rounded-xl border border-line bg-panel p-4 text-left"><p className="text-sm text-muted">Ngày mai</p><p className="flex items-center gap-2 font-semibold"><Dot color={0} />Tiếng Anh, 20:30</p></div></div>}
      </Phone></div>
    </div>
  );
}

export function MissDemo() {
  const [kind, setKind] = useState<"mot" | "ba">("mot"), one = kind === "mot";
  const items = FIRST.map((b, i) => item(b, i, { note: undefined, state: (one ? b.weekday === 2 : b.weekday >= 1 && b.weekday <= 3) ? "missed" : b.weekday < 4 ? "done" : "planned" }));
  const spare = one ? [] : [{ day: 4, start: 1230, end: 1320 }];
  if (one) items.push({ id: "bu", day: 4, start: 1230, minutes: 90, title: "Lập trình", color: 1 });
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4">
      <Segmented label="Số buổi lỡ" value={kind} onChange={setKind} options={[{ value: "mot", label: "Lỡ một buổi" }, { value: "ba", label: "Lỡ ba buổi" }]} />
      <div aria-live="polite"><Notice>{one ? <><b className="font-semibold">Bạn lỡ buổi Lập trình thứ Tư.</b> Đã xếp bù vào khung dự phòng thứ Sáu.</> : <><b className="font-semibold">Tuần này lỡ 3 buổi.</b> Cho qua rồi học tiếp từ thứ Bảy. Tuần sau không dày thêm.</>}</Notice></div>
      <div className="overflow-hidden rounded-2xl border border-line bg-panel"><WeekList className="md:hidden" items={items} buffers={spare} /><WeekGrid compact className="max-md:hidden" days={SHORT.map(() => ({}))} items={items} buffers={spare} /></div>
      {one && <p className="flex items-center gap-2 text-sm text-muted"><LifebuoyIcon size={16} aria-hidden />Mỗi tuần nên có một khung dự phòng.</p>}
    </div>
  );
}

export function ScoreDemo() {
  const [scores, setScores] = useState([70, 85]), mean = (scores[0]! + scores[1]!) / 2, v = verdict({ target: 80, ready: { n: 2, mean, ready: Math.min(...scores) >= 80 } })!;
  return (
    <div className="rounded-2xl border border-line bg-panel p-6 sm:p-8">
      <div aria-live="polite"><p data-verdict className="text-3xl font-semibold tracking-tight">{v.title}</p><p className="mt-2 text-muted">{v.text}</p></div>
      <ul className="mt-7 grid gap-4">{["Đề trước", "Đề vừa rồi"].map((name, i) => <li key={name} className="flex flex-wrap items-center justify-between gap-3"><span className="font-medium">{name}</span><Stepper label={`điểm ${name.toLowerCase()}`} value={scores[i]!} step={5} min={0} max={100} format={num} onChange={(x) => setScores((s) => s.map((y, k) => (k === i ? x : y)))} /></li>)}</ul>
      <p className="mt-5 border-t border-line pt-4 text-sm text-muted">Mục tiêu trong ví dụ là 80.</p>
    </div>
  );
}

export function CertDemo() {
  const today = useToday() ?? "2026-12-30", [got, setGot] = useState<string | null>(null), [kind, setKind] = useState<"24" | "36">("24"), day = got ?? today, months = Number(kind);
  return (
    <div className="grid gap-9">
      <div className="flex flex-wrap items-end gap-x-6 gap-y-4"><Segmented label="Thời hạn chứng chỉ" value={kind} onChange={setKind} options={[{ value: "24", label: "2 năm" }, { value: "36", label: "3 năm" }]} /><Field label="Ngày thi đạt" className="w-44">{(id) => <DatePicker id={id} value={day} onChange={setGot} />}</Field></div>
      <div id="chung-chi" aria-live="polite" className="text-lg"><CertLine steps={[{ name: "Thi đạt", date: day, past: true }, { name: "Bắt đầu ôn lại", date: addMonths(day, Math.round((months * 2) / 3)), past: false }, { name: "Nên thi lại", date: addMonths(day, Math.round(months * 0.75)), past: false }, { name: "Hết hạn", date: addMonths(day, months), past: false }]} /></div>
    </div>
  );
}

export function TetDemo({ tet, days }: { tet: string; days: { date: string; lunar: Lunar }[] }) {
  const [on, setOn] = useState(true), off = (d: string) => on && d >= addDays(tet, -3) && d <= addDays(tet, 6);
  return (
    <div>
      <Button look={on ? "outline" : "primary"} onClick={() => setOn(!on)}>{on ? "Bỏ kỳ nghỉ Tết" : "Nghỉ Tết"}</Button>
      <ol id="tet" className="mt-5 grid grid-cols-7 gap-1.5 lg:grid-cols-14">{days.map((d) => { const wd = weekday(d.date), b = FIRST.filter((x) => x.weekday === wd); return (
        <li key={d.date} className={cn("grid min-h-28 content-start justify-items-center gap-1 rounded-xl border border-line bg-panel px-1 py-2.5 text-center", off(d.date) && "hatch", d.date === tet && "border-ink")}><span className="text-xs text-muted">{SHORT[wd]}</span><span className="text-xl font-semibold leading-none tabular-nums">{parts(d.date)[2]}</span><span className="text-xs tabular-nums text-muted">{d.lunar.day}/{d.lunar.month}</span><span className="mt-1 flex gap-1">{off(d.date) ? <span className="text-xs">Nghỉ</span> : b.map((x) => <Dot key={x.start} color={SUBJECTS[x.goal]!.color} />)}<span className="sr-only">{!off(d.date) && (b.length ? `${b.length} buổi học` : "không có buổi")}</span></span></li>); })}</ol>
    </div>
  );
}
