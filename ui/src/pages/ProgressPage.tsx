import { ArrowRightIcon } from "@phosphor-icons/react";
import { Link } from "react-router";
import { PageHead } from "@/components/Shell";
import { Consistency, ScoreChart, WeeklyHours } from "@/components/charts";
import { SubjectIcon } from "@/components/subject";
import { Bar, Button, Card, Failed, Heading, Loading } from "@/components/ui";
import { rhythm, verdict } from "@/lib/advice";
import { useProgress } from "@/lib/data";
import { hours } from "@/lib/date";
import type { Progress } from "@/lib/types";

function Stat({ label, value, note }: { label: string; value: string; note: string }) {
  return <div className="min-w-0 border-line px-5 py-4 not-first:border-t sm:not-first:border-l sm:not-first:border-t-0"><p className="text-sm text-muted">{label}</p><p className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums">{value}</p><p className="mt-0.5 text-sm text-muted">{note}</p></div>;
}
export function Summary({ p }: { p: Progress }) {
  const sum = (w: Progress["weeks"][number] | undefined) => Object.values(w?.done ?? {}).reduce((a, b) => a + b, 0);
  const now = p.weeks.at(-1), last = p.weeks.at(-2), total = p.goals.reduce((a, g) => a + g.spent, 0);
  return (
    <Card className="grid p-0 sm:grid-cols-3">
      <Stat label="Bốn tuần gần nhất" value={p.rhythm.due ? `${p.rhythm.kept} / ${p.rhythm.due} buổi` : "Chưa có buổi nào"} note={rhythm(p.rhythm)} />
      <Stat label="Tuần này" value={hours(sum(now))} note={last ? `Tuần trước học ${hours(sum(last))}, xếp ${hours(last.planned)}` : `Đã xếp ${hours(now?.planned ?? 0)}`} />
      <Stat label="Từ khi bắt đầu" value={hours(total)} note={`${p.goals.reduce((a, g) => a + g.topics_done, 0)} chủ đề đã nắm`} />
    </Card>
  );
}
export default function ProgressPage() {
  const q = useProgress();
  if (!q.data) return q.error ? <Failed error={q.error} retry={() => q.refetch()} /> : <Loading />;
  const p = q.data, studied = p.weeks.some((w) => Object.keys(w.done).length), tested = p.goals.filter((g) => g.scores.length);
  const low = p.rhythm.due >= 4 && p.rhythm.kept / p.rhythm.due < 0.8;
  return (
    <>
      <PageHead title="Tiến độ">{low && <Button asChild><Link to="/xep-lich">Xếp lại lịch</Link></Button>}</PageHead>
      <div className="grid gap-5">
        <Summary p={p} />
        <div className="grid items-start gap-5 lg:grid-cols-[1.6fr_1fr]">
          <Card className="min-w-0"><Heading className="mb-4">Số giờ mỗi tuần</Heading>{studied ? <WeeklyHours weeks={p.weeks} goals={p.goals} /> : <p className="py-10 text-center text-muted">Chưa có giờ học nào. Ghi buổi đầu tiên ở trang Hôm nay.</p>}</Card>
          <Card className="min-w-0"><Heading className="mb-4">Các buổi đã qua</Heading><Consistency days={p.days} /></Card>
        </div>
        {tested.length > 0 && <div className="grid items-start gap-5 lg:grid-cols-2">{tested.map((g) => { const v = verdict(g); return (
          <Card key={g.id} className="min-w-0"><div className="mb-3 flex items-start gap-3"><SubjectIcon icon={g.icon} color={g.color} /><div className="min-w-0"><h2 className="font-semibold">{v?.title ?? `Điểm ${g.name}`}</h2><p className="text-sm text-muted">{g.name}. {v?.text}</p></div></div><ScoreChart goal={g} /></Card>); })}</div>}
        <Card><Heading>Chủ đề đã nắm</Heading><ul className="mt-2">{p.goals.filter((g) => g.topics).map((g) => <li key={g.id} className="border-t border-line first:border-0"><Link to={`/muc-tieu/${g.id}`} className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 py-3 hover:opacity-80"><SubjectIcon icon={g.icon} color={g.color} /><span className="min-w-0"><span className="flex justify-between gap-3"><span className="truncate font-medium">{g.name}</span><span className="shrink-0 text-sm tabular-nums text-muted">{g.topics_done} / {g.topics}</span></span><Bar className="mt-1.5" value={g.topics_done} max={g.topics} color={`var(--s${g.color})`} /></span><ArrowRightIcon size={16} className="text-muted" aria-hidden /></Link></li>)}</ul></Card>
      </div>
    </>
  );
}
