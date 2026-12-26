import { CaretLeftIcon, CaretRightIcon, PlusIcon, SlidersHorizontalIcon } from "@phosphor-icons/react";
import { useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { PageHead } from "@/components/Shell";
import { AddDialog, SessionDialog } from "@/components/dialogs";
import { Dot, SubjectIcon, tint } from "@/components/subject";
import { Button, Failed, Loading, Switch, Tip } from "@/components/ui";
import { type GridItem, WeekGrid } from "@/components/WeekGrid";
import { cn } from "@/lib/cn";
import { missed, useChange, useWeek } from "@/lib/data";
import { addDays, clock, daysBetween, dm, hours, longDay, weekday } from "@/lib/date";
import type { Session, Week } from "@/lib/types";

const nowMinute = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
const label = (s: Session, today: string) => s.status === "done" ? `Đã học ${hours(s.actual ?? 0)}` : s.status === "skipped" ? "Đã bỏ qua" : s.made_done ? "Đã học bù" : s.made_up ? "Đã xếp buổi bù" : missed(s, today) ? "Đã lỡ" : hours(s.minutes);

function Agenda({ week, open }: { week: Week; open: (id: number) => void }) {
  return (
    <ol className="grid gap-5 md:hidden">
      {week.days.map((d) => {
        const spare = week.slots.find((s) => s.buffer && s.weekday === weekday(d.date)), now = d.date === week.today;
        return (
          <li key={d.date}>
            <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">{longDay(d.date)}{now && <span className="rounded-full bg-lamp px-2 py-0.5 text-xs text-[#16181b]">Hôm nay</span>}<span className="ml-auto text-xs font-normal text-muted">{d.lunar.day}/{d.lunar.month} âm</span></h2>
            {d.sessions.length ? <ul className="overflow-hidden rounded-xl border border-line bg-panel">{d.sessions.map((s) => {
              const g = week.goals.find((x) => x.id === s.goal_id)!;
              return <li key={s.id} className="border-t border-line first:border-0"><button type="button" onClick={() => open(s.id)} style={tint(g.color)} className="flex w-full items-center gap-3 px-3 py-2.5 text-left hover:bg-sunken"><SubjectIcon icon={g.icon} color={g.color} /><span className="min-w-0 flex-1"><span className={cn("block truncate font-medium", s.status === "skipped" && "text-muted line-through")}>{g.name}</span><span className="block text-sm text-muted">{label(s, week.today)}</span></span><span className="text-sm tabular-nums text-muted">{clock(s.start)}</span></button></li>;
            })}</ul> : <p className="text-sm text-muted">{d.break ? `Nghỉ: ${d.break}` : spare ? `Dự phòng lúc ${clock(spare.start)}` : "Không có buổi học"}</p>}
          </li>
        );
      })}
    </ol>
  );
}

export default function WeekPage() {
  const { on } = useParams(), go = useNavigate(), q = useWeek(on), { fire } = useChange();
  const [open, setOpen] = useState<number | null>(null), [adding, setAdding] = useState(false), [full, setFull] = useState(false);
  const week = q.data;
  const items = useMemo<GridItem[]>(() => week?.days.flatMap((d, day) => d.sessions.map((s) => {
    const g = week.goals.find((x) => x.id === s.goal_id)!, lost = missed(s, week.today);
    return { id: String(s.id), day, start: s.start, minutes: s.minutes, title: g.name, color: g.color, state: lost ? "missed" as const : s.status, note: s.topic ?? s.suggest?.title, movable: s.status === "planned" && !s.made_up && !lost && g.status === "active" };
  })) ?? [], [week]);
  if (!week) return q.error ? <Failed error={q.error} retry={() => q.refetch()} /> : <Loading />;
  const here = daysBetween(week.monday, week.today) >= 0 && daysBetween(week.monday, week.today) < 7;
  const all = week.days.flatMap((d) => d.sessions), chosen = all.find((s) => s.id === open), used = week.goals.filter((g) => all.some((s) => s.goal_id === g.id));
  const buffers = week.slots.filter((s) => s.buffer && !week.days[s.weekday]?.break && !all.some((x) => weekday(x.date) === s.weekday && x.start < s.end && s.start < x.start + x.minutes)).map((s) => ({ day: s.weekday, start: s.start, end: s.end }));
  return (
    <>
      <PageHead title={here ? "Tuần này" : `Tuần ${dm(week.monday)} đến ${dm(addDays(week.monday, 6))}`} sub={here ? `${dm(week.monday)} đến ${dm(addDays(week.monday, 6))}` : undefined}>
        <div className="flex items-center gap-1">
          <Button look="ghost" size="icon" aria-label="Tuần trước" onClick={() => go(`/tuan/${addDays(week.monday, -7)}`)}><CaretLeftIcon size={18} /></Button>
          {!here && <Button size="sm" onClick={() => go("/tuan")}>Tuần này</Button>}
          <Button look="ghost" size="icon" aria-label="Tuần sau" onClick={() => go(`/tuan/${addDays(week.monday, 7)}`)}><CaretRightIcon size={18} /></Button>
        </div>
        <Button asChild><Link to="/xep-lich"><SlidersHorizontalIcon size={17} />Xếp lại lịch</Link></Button>
        <Button look="primary" onClick={() => setAdding(true)}><PlusIcon size={16} weight="bold" />Thêm buổi</Button>
      </PageHead>
      <div className={cn("hidden overflow-hidden rounded-xl border border-line bg-panel transition-opacity md:block", q.isPlaceholderData && "opacity-60")}>
        <WeekGrid full={full} days={week.days.map((d) => ({ date: d.date, lunar: `${d.lunar.day}/${d.lunar.month}`, note: d.break ? `Nghỉ: ${d.break}` : undefined }))} items={items} buffers={buffers}
          today={here ? weekday(week.today) : -1} now={here ? nowMinute() : null} onOpen={(id) => setOpen(Number(id))} onMove={(id, day, start) => fire("PATCH", `/study/${id}`, { date: addDays(week.monday, day), start }, "Đã dời buổi học")} />
      </div>
      <div className="mt-3 hidden flex-wrap items-center justify-between gap-4 md:flex">
        <ul className="flex flex-wrap gap-x-5 gap-y-1 text-sm">{used.map((g) => <li key={g.id} className="flex items-center gap-2"><Dot color={g.color} />{g.name}</li>)}</ul>
        <div className="flex items-center gap-4 text-sm text-muted"><Tip text="Kéo một buổi sang ngày hoặc giờ khác để dời. Bấm vào buổi để xem chi tiết."><button type="button" className="min-h-9 underline decoration-dotted underline-offset-4">Kéo để dời buổi học</button></Tip><Switch checked={full} onChange={setFull}>Hiện cả ngày</Switch></div>
      </div>
      <Agenda week={week} open={setOpen} />
      {chosen && <SessionDialog session={chosen} goal={week.goals.find((g) => g.id === chosen.goal_id)!} goals={week.goals} blocks={week.blocks} today={week.today} onClose={() => setOpen(null)} />}
      {adding && <AddDialog goals={week.goals} date={here || week.monday < week.today ? week.today : week.monday} today={week.today} onClose={() => setAdding(false)} />}
    </>
  );
}
