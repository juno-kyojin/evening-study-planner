import { useMemo } from "react";
import { Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { cn } from "@/lib/cn";
import { addDays, dm, dmy, hours, num, SHORT, WEEKDAYS, weekday } from "@/lib/date";
import type { DayState, Goal, GoalProgress, Progress } from "@/lib/types";
import { Dot } from "./subject";

const axis = { tick: { fill: "var(--muted)", fontSize: 12.5 }, tickLine: false, axisLine: false } as const;
const box = "rounded-lg border border-line bg-panel px-3 py-2 text-sm shadow-pop";

export function WeeklyHours({ weeks, goals, height = 240 }: { weeks: Progress["weeks"]; goals: Goal[]; height?: number }) {
  const used = goals.filter((g) => weeks.some((w) => w.done[g.id]));
  const data = weeks.map((w) => ({ monday: w.monday, planned: w.planned / 60, ...Object.fromEntries(used.map((g) => [g.id, (w.done[g.id] ?? 0) / 60])) }));
  const top = Math.max(2, ...weeks.map((w) => Math.max(w.planned, Object.values(w.done).reduce((a, b) => a + b, 0)) / 60));
  const usual = weeks.at(-2)?.planned ?? weeks.at(-1)?.planned ?? 0;
  return (
    <figure>
      <ul className="mb-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">{used.map((g) => <li key={g.id} className="flex items-center gap-2"><Dot color={g.color} />{g.name}</li>)}<li className="flex items-center gap-2"><span aria-hidden className="w-5 border-t-2 border-dashed border-faint" />Giờ đã xếp</li></ul>
      <div aria-hidden style={{ height }}>
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 600, height }}>
          <BarChart data={data} margin={{ top: 6, right: 0, bottom: 0, left: -22 }} barCategoryGap="34%" accessibilityLayer={false}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="monday" tickFormatter={dm} {...axis} minTickGap={16} /><YAxis {...axis} allowDecimals={false} domain={[0, Math.ceil(top / 3) * 3]} tickCount={5} />
            <Tooltip cursor={{ fill: "var(--sunken)" }} isAnimationActive={false} content={({ active, payload }) => {
              const w = active ? weeks.find((x) => x.monday === payload?.[0]?.payload.monday) : null;
              return w ? <div className={box}><p className="font-semibold">Tuần {dm(w.monday)} đến {dm(addDays(w.monday, 6))}</p>{used.filter((g) => w.done[g.id]).map((g) => <p key={g.id} className="flex items-center gap-2"><Dot color={g.color} />{g.name}: {hours(w.done[g.id]!)}</p>)}<p className="text-muted">Đã xếp: {hours(w.planned)}</p></div> : null;
            }} />
            {usual > 0 && <ReferenceLine y={usual / 60} stroke="var(--faint)" strokeDasharray="6 4" strokeWidth={1.5} />}
            {used.map((g, i) => <Bar key={g.id} dataKey={String(g.id)} stackId="a" fill={`var(--s${g.color})`} maxBarSize={26} stroke="var(--panel)" strokeWidth={1.5} radius={i === used.length - 1 ? [4, 4, 0, 0] : 0} isAnimationActive={false} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>
      <details className="mt-2 text-sm"><summary className="inline-flex min-h-9 items-center font-medium text-muted hover:text-ink">Xem dạng bảng</summary>
        <div className="relative max-w-full overflow-x-auto" tabIndex={0} role="region" aria-label="Bảng số giờ mỗi tuần"><table className="w-full border-collapse whitespace-nowrap"><thead><tr className="text-left text-muted"><th scope="col" className="py-2 pr-4 font-medium">Tuần</th>{used.map((g) => <th key={g.id} scope="col" className="py-2 pr-4 text-right font-medium">{g.name}</th>)}<th scope="col" className="py-2 text-right font-medium">Đã xếp</th></tr></thead>
          <tbody>{weeks.map((w) => <tr key={w.monday} className="border-t border-line tabular-nums"><th scope="row" className="py-2 pr-4 text-left font-medium">{dm(w.monday)}</th>{used.map((g) => <td key={g.id} className="py-2 pr-4 text-right">{hours(w.done[g.id] ?? 0)}</td>)}<td className="py-2 text-right">{hours(w.planned)}</td></tr>)}</tbody></table></div>
      </details>
    </figure>
  );
}

export function ScoreChart({ goal, height = 220 }: { goal: GoalProgress; height?: number }) {
  const data = goal.scores.map((s) => ({ ...s, at: Date.parse(s.date) + s.id / 1e6 }));
  const ticks = useMemo<number[]>(() => {
    const v = [...goal.scores.map((s) => s.score), ...(goal.target !== null ? [goal.target] : [])];
    const lo = Math.min(...v), hi = Math.max(...v), step = [0.5, 1, 2, 5, 10, 20, 25, 50, 100].find((x) => (hi - lo) / x <= 4) ?? 200;
    const from = Math.max(0, Math.floor(lo / step) * step - (lo === hi ? step : 0)), to = Math.ceil(hi / step) * step + (lo === hi ? step : 0);
    return Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);
  }, [goal]);
  if (!data.length) return null;
  const last = data.length - 1;
  return (
    <figure aria-label={`Điểm ${goal.name} qua ${data.length} đề, đề gần nhất ${num(data[last]!.score)}`}>
      <div aria-hidden style={{ height }}>
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 600, height }}>
          <LineChart data={data} margin={{ top: 20, right: 34, bottom: 0, left: -10 }} accessibilityLayer={false}>
            <CartesianGrid vertical={false} stroke="var(--line)" />
            <XAxis dataKey="at" type="number" scale="time" domain={data.length > 1 ? ["dataMin", "dataMax"] : [data[0]!.at - 864e5 * 7, data[0]!.at + 864e5 * 7]} ticks={data.map((d) => d.at)} tickFormatter={(t: number) => dm(new Date(t).toISOString().slice(0, 10))} {...axis} minTickGap={24} />
            <YAxis domain={[ticks[0]!, ticks.at(-1)!]} ticks={ticks} interval={0} tickFormatter={num} {...axis} width={52} />
            <Tooltip isAnimationActive={false} cursor={{ stroke: "var(--line-strong)" }} content={({ active, payload }) => { const s = active ? payload?.[0]?.payload : null; return s ? <div className={box}><p className="font-semibold">{num(s.score)}</p><p className="text-muted">{dmy(s.date)}{s.note && `, ${s.note}`}</p></div> : null; }} />
            {goal.target !== null && <ReferenceLine y={goal.target} stroke="var(--faint)" strokeDasharray="6 4" strokeWidth={1.5} label={{ value: `Mục tiêu ${num(goal.target)}`, position: "insideBottomLeft", fill: "var(--muted)", fontSize: 12.5 }} />}
            <Line dataKey="score" stroke={`var(--s${goal.color})`} strokeWidth={2.5} dot={{ r: 4.5, fill: `var(--s${goal.color})`, stroke: "var(--panel)", strokeWidth: 2 }} activeDot={{ r: 6 }} isAnimationActive={false}
              label={({ x, y, value, index }) => (index === last ? <text x={Number(x) + 9} y={Number(y) + 4} fill="var(--ink)" fontSize={13} fontWeight={600}>{num(Number(value))}</text> : <g />)} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

export const STATE: Record<DayState, string> = { done: "Học đủ", partial: "Học một phần", missed: "Lỡ buổi", todo: "Chưa tới", rest: "Không có buổi", break: "Kỳ nghỉ", before: "Chưa bắt đầu" };
const cell: Record<DayState, string> = { done: "bg-ink", partial: "bg-[linear-gradient(135deg,var(--ink)_50%,var(--line)_50%)]", missed: "border-[1.5px] border-faint", todo: "border border-line", rest: "bg-sunken", break: "bg-sunken", before: "" };
export function Consistency({ days }: { days: Progress["days"] }) {
  const count = (s: DayState) => days.filter((d) => d.state === s).length;
  return (
    <figure>
      <div className="grid grid-cols-[1.75rem_1fr] gap-2">
        <div aria-hidden className="grid grid-rows-7 gap-1 text-xs text-muted">{SHORT.map((s, i) => <span key={s} className="flex items-center">{i % 2 ? "" : s}</span>)}</div>
        <div role="img" aria-label={`${count("done")} ngày học đủ, ${count("partial")} ngày học một phần, ${count("missed")} ngày lỡ`} className="grid auto-cols-[minmax(4px,1.75rem)] grid-flow-col grid-rows-7 gap-1">
          {days.map((d) => <span key={d.date} title={`${WEEKDAYS[weekday(d.date)]} ${dm(d.date)}: ${STATE[d.state]}${d.minutes ? `, ${hours(d.minutes)}` : ""}`} className={cn("h-5.5 rounded-[5px]", cell[d.state])} />)}
        </div>
      </div>
      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-sm text-muted">{(["done", "partial", "missed", "rest"] as const).map((s) => <li key={s} className="flex items-center gap-2"><span aria-hidden className={cn("size-3.5 rounded-[4px]", cell[s])} />{STATE[s]}</li>)}</ul>
    </figure>
  );
}
