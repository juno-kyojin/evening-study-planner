// Các hộp thoại về buổi học: chi tiết, ghi kết quả, dời, thêm.
import { CheckCircleIcon, ClockIcon, TrashIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { missed, useChange, useTopics } from "@/lib/data";
import { addDays, clock, hours, longDay, lower, WEEKDAYS, weekday } from "@/lib/date";
import { elapsed, timer } from "@/lib/timer";
import type { Block, Goal, Session } from "@/lib/types";
import { Dot, SubjectIcon } from "./subject";
import { Button, Check, DatePicker, Dialog, Field, Form, Input, Select, Stepper, TimeSelect } from "./ui";

export function FinishForm({ session, onDone, onCancel }: { session: Session; onDone: () => void; onCancel: () => void }) {
  const t = timer.get(), mine = t?.id === session.id, ran = mine ? Math.max(1, Math.round(elapsed(t) / 60)) : null;
  const first = ran ? Math.min(ran, session.minutes * 2, 720) : session.minutes;
  const [minutes, setMinutes] = useState(String(first));
  const [topic, setTopic] = useState(String(session.topic_id ?? session.suggest?.id ?? ""));
  const [learned, setLearned] = useState(false), [note, setNote] = useState(session.note), [bad, setBad] = useState("");
  const topics = useTopics(session.goal_id).data?.topics.filter((x) => !x.done || x.id === session.topic_id) ?? [];
  const { send } = useChange();
  return (
    <Form onSubmit={async () => {
      const n = Number(minutes);
      if (!Number.isInteger(n) || n < 1 || n > 720) { setBad("Nhập số phút từ 1 đến 720."); return; }
      const id = topic ? Number(topic) : null;
      if (id && learned) await send("PATCH", `/topics/${id}`, { done: true });
      await send("PATCH", `/study/${session.id}`, { status: "done", actual: n, note, topic_id: id }, "Đã ghi buổi học");
      if (mine) timer.stop();
      onDone();
    }}>
      {(busy) => (
        <>
          <Field label="Số phút đã học" error={bad} hint={ran && ran > first ? `Đồng hồ chạy ${hours(ran)}. Sửa lại nếu bạn quên dừng.` : undefined}>
            {(id, note) => <Input id={id} aria-describedby={note} aria-invalid={!!bad || undefined} inputMode="numeric" value={minutes} onChange={(e) => { setMinutes(e.target.value); setBad(""); }} />}
          </Field>
          {topics.length > 0 && (
            <div>
              <Field label="Chủ đề">{(id) => <Select id={id} value={topic || "0"} onChange={(v) => setTopic(v === "0" ? "" : v)} options={[{ value: "0", label: "Không chọn" }, ...topics.map((x) => ({ value: String(x.id), label: x.title }))]} />}</Field>
              {topic && <Check checked={learned} onChange={setLearned}>Tôi đã nắm chủ đề này</Check>}
            </div>
          )}
          <Field label="Ghi chú">{(id) => <Input id={id} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Chỗ còn vướng" />}</Field>
          <div className="flex flex-wrap gap-2"><Button look="primary" type="submit" busy={busy} className="flex-1">Ghi buổi học</Button><Button onClick={onCancel}>Quay lại</Button></div>
        </>
      )}
    </Form>
  );
}

type Mode = "view" | "finish" | "move";
export function SessionDialog({ session, goal, goals, blocks, today, onClose }: { session: Session; goal: Goal; goals: Goal[]; blocks: Block[]; today: string; onClose: () => void }) {
  const [mode, setMode] = useState<Mode>("view");
  const [date, setDate] = useState(session.date < today ? today : session.date), [start, setStart] = useState(session.start);
  const { send, fire } = useChange();
  const act = (body: unknown, done: string) => { fire("PATCH", `/study/${session.id}`, body, done); onClose(); };
  const block = blocks.find((b) => session.kind === "plan" && b.weekday === weekday(session.date) && b.start === session.start && b.goal_id === session.goal_id);
  const active = goals.filter((g) => g.status === "active");
  const lost = missed(session, today), open = session.status === "planned";
  const state = session.status === "done" ? `Đã học ${hours(session.actual ?? 0)}` : session.status === "skipped" ? "Đã bỏ qua" : session.made_done ? "Đã học bù" : session.made_up ? "Đã xếp buổi bù" : lost ? "Đã lỡ" : null;
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={mode === "finish" ? "Ghi buổi học" : mode === "move" ? "Dời buổi học" : goal.name} description={mode === "view" ? undefined : `${goal.name}, ${lower(longDay(session.date))}`}>
      {mode === "finish" ? <FinishForm session={session} onDone={onClose} onCancel={() => setMode("view")} /> : mode === "move" ? (
        <Form onSubmit={async () => { await send("PATCH", `/study/${session.id}`, { date, start }, "Đã dời buổi học"); onClose(); }}>
          {(busy) => (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Ngày">{(id) => <DatePicker id={id} value={date} min={today} max={addDays(today, 180)} onChange={(v) => v && setDate(v)} />}</Field>
                <Field label="Bắt đầu">{(id) => <TimeSelect id={id} value={start} onChange={setStart} from={300} to={1440 - session.minutes} />}</Field>
              </div>
              <div className="flex flex-wrap gap-2"><Button look="primary" type="submit" busy={busy} className="flex-1">Dời buổi học</Button><Button onClick={() => setMode("view")}>Quay lại</Button></div>
            </>
          )}
        </Form>
      ) : (
        <div className="grid gap-5">
          <div className="flex gap-3">
            <SubjectIcon icon={goal.icon} color={goal.color} size={42} />
            <div className="min-w-0">
              <p className="font-medium">{longDay(session.date)}</p>
              <p className="flex items-center gap-1.5 text-muted"><ClockIcon size={15} aria-hidden />{clock(session.start)} đến {clock(session.start + session.minutes)}, {hours(session.minutes)}</p>
              {(session.topic || session.suggest) && <p className="text-muted">{session.topic ?? `Gợi ý: ${session.suggest!.title}`}</p>}
              {session.note && <p className="mt-1">{session.note}</p>}
              {state && <p className="mt-1 font-medium">{state}</p>}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {session.date <= today && session.status !== "done" && !session.made_done && <Button look="primary" onClick={() => setMode("finish")}><CheckCircleIcon size={18} />Ghi là đã học</Button>}
            {open && !session.made_up && goal.status === "active" && <Button onClick={() => setMode("move")}>Dời buổi này</Button>}
            {open && <Button look="ghost" onClick={() => act({ status: "skipped" }, "Đã bỏ qua buổi học")}>Bỏ qua buổi này</Button>}
            {session.status === "done" && <Button onClick={() => act({ status: "planned" }, "Đã đánh dấu chưa học")}>Đánh dấu chưa học</Button>}
            {session.status === "skipped" && <Button onClick={() => act({ status: "planned" }, "Đã đưa lại vào lịch")}>Đưa lại vào lịch</Button>}
            {session.kind !== "plan" && <Button look="danger" onClick={() => { fire("DELETE", `/study/${session.id}`, undefined, "Đã xoá buổi học"); onClose(); }}><TrashIcon size={16} />Xoá buổi này</Button>}
          </div>
          {block && active.length > 1 && session.date >= today && (
            <Field label={`Môn cố định vào ${lower(WEEKDAYS[block.weekday]!)} lúc ${clock(block.start)}`} hint="Đổi ở đây thì mọi tuần sau cũng đổi." className="border-t border-line pt-4">
              {(id, note) => <Select id={id} describedBy={note} value={String(session.goal_id)} onChange={(v) => { fire("PATCH", `/blocks/${block.id}`, { goal_id: Number(v) }, "Đã đổi môn"); onClose(); }} options={active.map((g) => ({ value: String(g.id), label: g.name, icon: <Dot color={g.color} /> }))} />}
            </Field>
          )}
        </div>
      )}
    </Dialog>
  );
}

export function AddDialog({ goals, date: first, today, start: at = 1170, onClose }: { goals: Goal[]; date: string; today: string; start?: number; onClose: () => void }) {
  const active = goals.filter((g) => g.status === "active");
  const [goal, setGoal] = useState(String(active[0]?.id ?? "")), [date, setDate] = useState(first), [start, setStart] = useState(at), [minutes, setMinutes] = useState(45);
  const { send } = useChange();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Thêm buổi học" description="Buổi này chỉ có một lần, không đổi lịch cố định.">
      <Form onSubmit={async () => { await send("POST", "/study", { goal_id: Number(goal), date, start, minutes }, "Đã thêm buổi học"); onClose(); }}>
        {(busy) => (
          <>
            <Field label="Môn">{(id) => <Select id={id} value={goal} onChange={setGoal} options={active.map((g) => ({ value: String(g.id), label: g.name, icon: <Dot color={g.color} /> }))} />}</Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Ngày">{(id) => <DatePicker id={id} value={date} min={addDays(today, -31)} max={addDays(today, 180)} onChange={(v) => v && setDate(v)} />}</Field>
              <Field label="Bắt đầu">{(id) => <TimeSelect id={id} value={start} onChange={setStart} from={300} to={1425} />}</Field>
            </div>
            <div className="grid gap-1.5"><span className="text-sm font-medium">Thời lượng</span><div><Stepper label="thời lượng" value={minutes} onChange={setMinutes} step={15} min={15} max={240} format={hours} /></div></div>
            <Button look="primary" type="submit" busy={busy}>Thêm buổi học</Button>
          </>
        )}
      </Form>
    </Dialog>
  );
}
