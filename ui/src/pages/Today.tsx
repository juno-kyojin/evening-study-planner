import { ArrowRightIcon, CheckCircleIcon, CoffeeIcon, PauseIcon, PlayIcon, PlusIcon } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { PageHead } from "@/components/Shell";
import { AddDialog, FinishForm } from "@/components/dialogs";
import { Dot, SubjectIcon, tint } from "@/components/subject";
import { Bar, Button, Card, Dialog, Failed, Heading, Loading, Notice } from "@/components/ui";
import { get, message } from "@/lib/api";
import { cn } from "@/lib/cn";
import { missed, useChange, useDay, useUser, useWeek } from "@/lib/data";
import { clock, daysBetween, hours, longDay, lunarText, parts, relative, SHORT } from "@/lib/date";
import { elapsed, mmss, type Timer, timer, useSeconds, useTimer } from "@/lib/timer";
import type { CatchUp, DayView, Goal, Session, Week } from "@/lib/types";

/** Tìm buổi mà đồng hồ đang đo: có thể nằm ở hôm trước, hoặc có mã mới sau khi xếp lại lịch. */
function useRunning(day: DayView | undefined): { late: Session | null; lost: Timer | null } {
  const t = useTimer();
  const [found, setFound] = useState<{ late: Session | null; lost: Timer | null }>({ late: null, lost: null });
  useEffect(() => {
    if (!day || !t) return setFound({ late: null, lost: null });
    let live = true;
    void (async () => {
      const same = t.date === day.date;
      const list = same ? day.sessions : await get<DayView>(`/day?on=${t.date}`).then((d) => d.sessions, () => []);
      if (!live) return;
      const exact = list.find((x) => x.id === t.id && x.goal_id === t.goal);
      if (exact && exact.status !== "planned") return timer.stop(); // đã ghi ở máy khác
      const hit = exact ?? list.find((x) => x.status === "planned" && x.goal_id === t.goal);
      if (hit) timer.follow(hit.id);
      setFound({ late: hit && !same ? hit : null, lost: hit ? null : t });
    })();
    return () => { live = false; };
  }, [day, t]);
  return found;
}

function Focus({ session, goal, onFinish }: { session: Session; goal: Goal; onFinish: () => void }) {
  const t = useTimer(), sec = useSeconds(t), goalSec = session.minutes * 60, r = 88, len = 2 * Math.PI * r;
  const full = sec >= goalSec;
  return (
    <Card className="grid justify-items-center gap-5 py-8 text-center" aria-label="Đang học">
      <div><p className="text-lg font-semibold">{goal.name}</p><p className="text-muted">{session.topic ?? session.suggest?.title ?? "Tập trung vào một việc"}</p></div>
      <div className="relative grid size-56 place-items-center">
        <svg viewBox="0 0 200 200" className="absolute inset-0 -rotate-90" aria-hidden><circle cx="100" cy="100" r={r} fill="none" stroke="var(--sunken)" strokeWidth="9" /><circle cx="100" cy="100" r={r} fill="none" stroke="var(--lamp)" strokeWidth="9" strokeLinecap="round" strokeDasharray={len} strokeDashoffset={len * (1 - Math.min(1, sec / goalSec))} className="transition-[stroke-dashoffset] duration-700" /></svg>
        <div><p role="timer" aria-label="Thời gian đã học" className="text-[2.75rem] font-semibold leading-none tracking-tight tabular-nums">{mmss(sec)}</p><p className="mt-2 text-sm text-muted">{!t?.since ? "Đang tạm dừng" : full ? "Đủ giờ rồi" : `mục tiêu ${hours(session.minutes)}`}</p></div>
      </div>
      <div className="flex gap-2"><Button size="lg" onClick={() => timer.toggle()}>{t?.since ? <><PauseIcon size={18} weight="fill" />Tạm dừng</> : <><PlayIcon size={18} weight="fill" />Học tiếp</>}</Button><Button size="lg" look="primary" onClick={onFinish}><CheckCircleIcon size={19} />Học xong</Button></div>
    </Card>
  );
}

function Row({ session, goal, lead, last, onStart, onFinish }: { session: Session; goal: Goal; lead: boolean; last: boolean; onStart: () => void; onFinish: () => void }) {
  const t = useTimer(), done = session.status === "done", skipped = session.status === "skipped", running = t?.id === session.id;
  const about = session.topic ?? session.suggest?.title, kind = { plan: "", makeup: "Buổi học bù", extra: "Buổi học thêm" }[session.kind];
  return (
    <li className="relative grid grid-cols-[3.25rem_2.75rem_minmax(0,1fr)] gap-x-3 @max-[13rem]:grid-cols-1 @max-[13rem]:gap-y-2" style={tint(goal.color)}>
      <span className="pt-2.5 text-right text-sm tabular-nums text-muted @max-[13rem]:text-left">{clock(session.start)}</span>
      <span className="relative grid justify-items-center @max-[13rem]:justify-items-start"><SubjectIcon icon={goal.icon} color={goal.color} size={44} solid={lead || done} />{!last && <span aria-hidden className="absolute bottom-0 top-12 w-0.5 rounded-full bg-line @max-[13rem]:hidden" />}</span>
      <div className="min-w-0 pb-8">
        <p className={cn("pt-0.5 font-semibold", skipped && "text-muted line-through", lead && "text-lg leading-snug")}>{goal.name}</p>
        <p className="text-muted">{done ? `Đã học ${hours(session.actual ?? 0)}${session.topic ? `, ${session.topic}` : ""}` : skipped ? "Đã bỏ qua" : [kind, about, hours(session.minutes)].filter(Boolean).join(", ")}</p>
        {!done && !skipped && !running && (
          <div className="mt-3 flex flex-wrap gap-2">
            {lead && !t && <Button look="primary" size="lg" onClick={onStart}><PlayIcon size={17} weight="fill" />Bắt đầu học</Button>}
            <Button look={lead ? "outline" : "ghost"} size={lead ? "lg" : "sm"} onClick={onFinish}>Đã học rồi</Button>
          </div>
        )}
        {running && <p className="mt-1 text-sm font-medium">Đang học</p>}
      </div>
    </li>
  );
}

function CatchUpNotice({ c, goals, today }: { c: CatchUp; goals: Goal[]; today: string }) {
  const { fire, busy } = useChange(), first = c.missed[0];
  if (c.action === "none" || !first) return null;
  const name = goals.find((g) => g.id === first.goal_id)?.name;
  if (c.action === "makeup" && c.slot) return (
    <Notice actions={<><Button size="sm" look="primary" disabled={busy} onClick={() => fire("POST", "/catch-up", undefined, "Đã xếp buổi bù")}>Học bù buổi này</Button><Button size="sm" look="ghost" disabled={busy} onClick={() => fire("POST", "/let-go", undefined, "Đã bỏ qua")}>Bỏ qua buổi này</Button></>}>
      <b className="font-semibold">Bạn lỡ buổi {name} {relative(first.date, today)}.</b> Khung dự phòng {clock(c.slot.start)} {relative(c.slot.date, today)} còn trống.
    </Notice>
  );
  return (
    <Notice actions={<Button size="sm" look="primary" disabled={busy} onClick={() => fire("POST", "/let-go", undefined, "Đã cho qua")}>Cho qua tuần này</Button>}>
      <b className="font-semibold">{c.missed.length === 1 ? `Bạn lỡ buổi ${name} ${relative(first.date, today)}.` : `Tuần này lỡ ${c.missed.length} buổi.`}</b> Đừng dồn thêm. Cho qua rồi học tiếp từ buổi tới.
    </Notice>
  );
}

function WeekStrip({ week }: { week: Week }) {
  const color = Object.fromEntries(week.goals.map((g) => [g.id, g.color]));
  return (
    <ol className="mb-6 grid grid-cols-7 gap-1 sm:gap-2" aria-label="Các ngày trong tuần">
      {week.days.map((d, i) => {
        const done = d.sessions.filter((s) => s.status === "done").length, now = d.date === week.today;
        return (
          <li key={d.date} aria-current={now ? "date" : undefined} className={cn("grid grid-cols-1 justify-items-center gap-1 overflow-hidden rounded-xl py-2 text-center", now && "bg-panel shadow-[0_0_0_1px_var(--line)]")}>
            <span className="text-xs text-muted">{SHORT[i]}</span><span className={cn("grid size-8 max-w-full place-items-center rounded-full font-semibold tabular-nums", now && "bg-lamp text-[#16181b]")}>{parts(d.date)[2]}</span>
            <span className="flex h-2 max-w-full gap-1 overflow-hidden" aria-hidden>{d.sessions.map((s) => <span key={s.id} className={cn("size-2 rounded-full border-[1.5px]", missed(s, week.today) || s.status === "skipped" ? "border-line-strong" : "border-(--c)", s.status === "done" && "bg-(--c)")} style={tint(color[s.goal_id] ?? 0)} />)}</span>
            <span className="sr-only">{d.sessions.length ? `${done} trên ${d.sessions.length} buổi đã học` : "không có buổi học"}</span>
          </li>
        );
      })}
    </ol>
  );
}

function WeekHours({ week }: { week: Week }) {
  const rows = week.goals.filter((g) => g.status === "active").map((g) => ({
    g, done: week.days.flatMap((d) => d.sessions).filter((s) => s.goal_id === g.id && s.status === "done").reduce((a, s) => a + (s.actual ?? 0), 0),
    plan: week.blocks.filter((b) => b.goal_id === g.id).reduce((a, b) => a + b.minutes, 0),
  }));
  const done = rows.reduce((a, r) => a + r.done, 0), plan = rows.reduce((a, r) => a + r.plan, 0);
  return (
    <Card>
      <Heading>Tuần này</Heading>
      <p className="mt-1 text-2xl font-semibold tracking-tight tabular-nums">{hours(done)} <span className="text-base font-normal tracking-normal text-muted">trên {hours(plan)}</span></p>
      <ul className="mt-4 grid gap-3.5">
        {rows.map(({ g, done, plan }) => <li key={g.id}><div className="mb-1.5 flex justify-between gap-3 text-sm"><span className="flex min-w-0 items-center gap-2 font-medium"><Dot color={g.color} /><span className="truncate">{g.name}</span></span><span className="shrink-0 tabular-nums text-muted">{hours(done)} / {hours(plan)}</span></div><Bar value={done} max={plan} color={`var(--s${g.color})`} /></li>)}
      </ul>
    </Card>
  );
}

function Lost({ t, day }: { t: Timer; day: DayView }) {
  const { send, busy } = useChange(), minutes = Math.max(5, Math.min(360, Math.round(elapsed(t) / 60)));
  const ok = day.goals.some((g) => g.id === t.goal && g.status === "active");
  const save = async () => {
    try {
      await send("POST", "/study", { goal_id: t.goal, date: t.date, start: Math.min(t.start, 1440 - minutes), minutes, done: true }, "Đã ghi buổi học");
      timer.stop();
    } catch (e) { toast.error(message(e)); }
  };
  return <Notice actions={<>{ok && <Button size="sm" look="primary" busy={busy} onClick={save}>Ghi thành buổi học thêm</Button>}<Button size="sm" look="ghost" onClick={() => timer.stop()}>Bỏ thời gian này</Button></>}><b className="font-semibold">Đồng hồ đã đo {hours(minutes)} cho {t.name},</b> nhưng buổi này không còn trong lịch.</Notice>;
}

export default function Today() {
  const q = useDay(), w = useWeek(), user = useUser(), t = useTimer(), client = useQueryClient();
  const day = q.data, { late, lost } = useRunning(day);
  const [finish, setFinish] = useState<Session | null>(null), [adding, setAdding] = useState(false);
  const next = useDay(day?.next ?? undefined);
  useEffect(() => { // mở lại sau nửa đêm thì phải thấy ngày mới
    const seen = new Date().toDateString();
    const f = () => { if (!document.hidden && new Date().toDateString() !== seen) void client.invalidateQueries(); };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, [client]);
  if (!day || !w.data) return q.error || w.error ? <Failed error={q.error ?? w.error} retry={() => { void q.refetch(); void w.refetch(); }} /> : <Loading />;
  const goal = (id: number) => day.goals.find((g) => g.id === id)!;
  const todo = day.sessions.filter((s) => s.status === "planned"), lead = todo.find((s) => s.id === t?.id) ?? todo[0];
  const running = late ?? day.sessions.find((s) => s.id === t?.id && s.status === "planned");
  const complete = day.sessions.length > 0 && !todo.length && day.sessions.some((s) => s.status === "done");
  const total = day.sessions.reduce((a, s) => a + (s.actual ?? 0), 0);
  const exams = day.goals.filter((g) => g.exam_date && g.exam_date >= day.date).sort((a, b) => a.exam_date!.localeCompare(b.exam_date!));
  return (
    <>
      <PageHead title={longDay(day.date)} sub={lunarText(day.lunar)}><Button onClick={() => setAdding(true)}><PlusIcon size={16} weight="bold" />Thêm buổi học</Button></PageHead>
      <div className="mb-5 grid gap-3 empty:hidden">
        {lost && <Lost t={lost} day={day} />}
        {!late && day.catch_up && <CatchUpNotice c={day.catch_up} goals={day.goals} today={day.date} />}
      </div>
      <WeekStrip week={w.data} />
      <div className="grid items-start gap-5 lg:grid-cols-[1fr_21rem]">
        <div className="grid min-w-0 gap-5">
          {running && t && (
            <div className="grid gap-2">{late && <p className="font-medium">Buổi học {relative(late.date, day.date)} chưa ghi</p>}<Focus session={running} goal={goal(running.goal_id)} onFinish={() => setFinish(running)} /></div>
          )}
          {complete && (
            <Card className="flex flex-wrap items-center gap-4 bg-lamp-soft border-transparent text-lamp-ink"><CheckCircleIcon size={36} weight="fill" className="shrink-0" aria-hidden /><div className="flex-1 basis-60"><p className="text-lg font-semibold">Xong buổi học hôm nay</p><p>Bạn đã học {hours(total)}. Nghỉ thôi.</p></div></Card>
          )}
          {!(running && !late && day.sessions.length === 1) && <Card className="pb-1">
            <Heading className="mb-5">{day.sessions.length ? "Lịch hôm nay" : day.break ? `Nghỉ: ${day.break}` : "Hôm nay nghỉ"}</Heading>
            {day.sessions.length ? (
              <ol className="@container">{day.sessions.map((s, i) => <Row key={s.id} session={s} goal={goal(s.goal_id)} lead={s === lead} last={i === day.sessions.length - 1} onStart={() => timer.start(s, goal(s.goal_id))} onFinish={() => setFinish(s)} />)}</ol>
            ) : <div className="flex items-center gap-4 pb-5 text-muted"><span className="grid size-11 shrink-0 place-items-center rounded-xl bg-sunken"><CoffeeIcon size={24} aria-hidden /></span><p>{day.next ? `Buổi tới là ${relative(day.next, day.date)}.` : "Chưa có buổi nào sắp tới."} Muốn học thêm thì cứ thêm một buổi ngắn.</p></div>}
          </Card>}
        </div>
        <div className="grid min-w-0 gap-5">
          <WeekHours week={w.data} />
          {exams.length > 0 && <Card><Heading>Kỳ thi sắp tới</Heading><ul className="mt-3 grid gap-3">{exams.map((g) => { const n = daysBetween(day.date, g.exam_date!); return <li key={g.id} className="flex items-center gap-3"><SubjectIcon icon={g.icon} color={g.color} /><div><p className="font-medium">{g.name}</p><p className="text-sm text-muted">{n === 0 ? "Thi hôm nay" : `Còn ${n} ngày, thi ${relative(g.exam_date!, day.date)}`}</p></div></li>; })}</ul></Card>}
          {day.next && next.data && (
            <Card><div className="flex items-center justify-between"><Heading>Buổi tới</Heading><Link to="/tuan" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-muted hover:text-ink sm:min-h-9">Xem lịch tuần<ArrowRightIcon size={14} aria-hidden /></Link></div>
              <p className="text-sm text-muted">{relative(day.next, day.date)}</p>
              <ul className="mt-3 grid gap-3">{next.data.sessions.map((s) => { const g = next.data!.goals.find((x) => x.id === s.goal_id)!; return <li key={s.id} className="flex items-center gap-3"><SubjectIcon icon={g.icon} color={g.color} /><div className="min-w-0"><p className="truncate font-medium">{g.name}</p><p className="text-sm tabular-nums text-muted">{clock(s.start)}, {hours(s.minutes)}</p></div></li>; })}</ul>
            </Card>
          )}
          {user.guest && !user.demo && <Card className="text-sm"><p>Lịch này chỉ mở được trên trình duyệt này.</p><Button asChild size="sm" className="mt-3"><Link to="/dang-nhap/luu">Lưu bằng email</Link></Button></Card>}
        </div>
      </div>
      {finish && <Dialog open onOpenChange={(o) => !o && setFinish(null)} title="Ghi buổi học" description={goal(finish.goal_id).name}><FinishForm session={finish} onDone={() => setFinish(null)} onCancel={() => setFinish(null)} /></Dialog>}
      {adding && <AddDialog goals={day.goals} date={day.date} today={day.date} onClose={() => setAdding(false)} />}
    </>
  );
}
