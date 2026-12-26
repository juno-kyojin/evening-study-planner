import { PencilSimpleIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { PageHead } from "@/components/Shell";
import { ScoreChart } from "@/components/charts";
import { IconPicker, SubjectIcon } from "@/components/subject";
import { Bar, Button, Card, Check, Confirm, DatePicker, Dialog, Failed, Field, Form, Heading, Input, Loading, TabList, TabPanel, Tabs, Textarea } from "@/components/ui";
import { verdict } from "@/lib/advice";
import { cn } from "@/lib/cn";
import { useChange, useProgress, useTopics } from "@/lib/data";
import { dmy, hours, num } from "@/lib/date";
import { parseNumber as parse, plain } from "@/lib/number";
import { lines } from "@/lib/text";
import type { Cert, GoalProgress } from "@/lib/types";

function ScoreDialog({ g, today, onClose }: { g: GoalProgress; today: string; onClose: () => void }) {
  const [date, setDate] = useState(today), [score, setScore] = useState(""), [note, setNote] = useState(""), [bad, setBad] = useState("");
  const { send } = useChange();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Ghi điểm đề thử" description={g.name}>
      <Form onSubmit={async () => {
        const n = parse(score);
        if (n === null) { setBad("Nhập điểm bằng số."); return; }
        await send("POST", `/goals/${g.id}/scores`, { date, score: n, note }, "Đã ghi điểm");
        onClose();
      }}>
        {(busy) => <>
          <div className="grid grid-cols-2 gap-3"><Field label="Điểm" error={bad}>{(id, n) => <Input id={id} aria-describedby={n} aria-invalid={!!bad || undefined} inputMode="decimal" autoFocus value={score} onChange={(e) => { setScore(e.target.value); setBad(""); }} />}</Field><Field label="Ngày làm đề">{(id) => <DatePicker id={id} value={date} max={today} onChange={(v) => v && setDate(v)} />}</Field></div>
          <Field label="Ghi chú">{(id) => <Input id={id} maxLength={200} placeholder="Tên đề" value={note} onChange={(e) => setNote(e.target.value)} />}</Field>
          <Button look="primary" type="submit" busy={busy}>Ghi điểm</Button>
        </>}
      </Form>
    </Dialog>
  );
}

function Scores({ g, today }: { g: GoalProgress; today: string }) {
  const [adding, setAdding] = useState(false), { fire } = useChange(), v = verdict(g);
  return (
    <div className="grid gap-5">
      <Card>
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3"><div className="min-w-0 flex-1 basis-64"><h2 className="text-lg font-semibold tracking-tight">{v?.title ?? "Điểm đề thử"}</h2>{v && <p className="text-muted">{v.text}</p>}</div><Button look="primary" onClick={() => setAdding(true)}><PlusIcon size={16} weight="bold" />Ghi điểm</Button></div>
        <ScoreChart goal={g} height={260} />
      </Card>
      {g.scores.length > 0 && <Card className="relative overflow-x-auto p-0"><table className="w-full"><caption className="sr-only">Các đề đã làm</caption><thead><tr className="text-left text-sm text-muted"><th scope="col" className="px-5 py-3 font-medium">Ngày</th><th scope="col" className="py-3 text-right font-medium">Điểm</th><th scope="col" className="px-5 py-3 font-medium">Ghi chú</th><th className="w-14"><span className="sr-only">Xoá</span></th></tr></thead>
        <tbody>{[...g.scores].reverse().map((s) => <tr key={s.id} className="border-t border-line"><td className="px-5 py-2 tabular-nums">{dmy(s.date)}</td><td className="py-2 text-right font-semibold tabular-nums">{num(s.score)}</td><td className="break-words px-5 py-2 text-muted">{s.note}</td><td className="pr-2"><Button look="ghost" size="icon" aria-label={`Xoá điểm ngày ${dmy(s.date)}`} onClick={() => fire("DELETE", `/scores/${s.id}`, undefined, "Đã xoá điểm")}><TrashIcon size={16} /></Button></td></tr>)}</tbody></table></Card>}
      {adding && <ScoreDialog g={g} today={today} onClose={() => setAdding(false)} />}
    </div>
  );
}

function Topics({ g }: { g: GoalProgress }) {
  const q = useTopics(g.id), { fire, send } = useChange(), [text, setText] = useState(""), [section, setSection] = useState(""), [drop, setDrop] = useState<{ id: number; title: string } | null>(null);
  if (!q.data) return q.error ? <Failed error={q.error} retry={() => q.refetch()} /> : <Loading />;
  const topics = q.data.topics, titles = lines(text), sections = [...new Set(topics.map((t) => t.section))];
  return (
    <div className="grid gap-5">
      {!topics.length && <Card><p className="text-muted">Chưa có chủ đề. Thêm những phần bạn cần học, Mỗi Tối sẽ gợi ý từng phần vào các buổi.</p></Card>}
      <div className="grid items-start gap-5 md:grid-cols-2">
        {sections.map((name) => { const list = topics.filter((t) => t.section === name); return (
          <Card key={name} className="p-0"><div className="flex items-center justify-between gap-3 px-5 pb-1 pt-4"><Heading>{name}</Heading><span className="text-sm tabular-nums text-muted">{list.filter((t) => t.done).length} / {list.length}</span></div>
            <ul className="px-5 pb-3">{list.map((t) => <li key={t.id} className="group flex items-center"><Check className="min-w-0 flex-1" checked={!!t.done} onChange={(done) => fire("PATCH", `/topics/${t.id}`, { done })}><span className={cn("break-words", t.done && "text-muted")}>{t.title}</span></Check><Button look="ghost" size="icon" className="opacity-60 focus-visible:opacity-100 group-hover:opacity-100" aria-label={`Xoá chủ đề ${t.title}`} onClick={() => setDrop(t)}><TrashIcon size={15} /></Button></li>)}</ul></Card>); })}
      </div>
      <Card><Form onSubmit={async () => { if (!titles.length) return; await send("POST", `/goals/${g.id}/topics`, { titles, section: section.trim() || sections.at(-1) || "" }, titles.length > 1 ? `Đã thêm ${titles.length} chủ đề` : "Đã thêm chủ đề"); setText(""); }}>
        {(busy) => <><Field label="Chủ đề mới" hint="Mỗi dòng một chủ đề. Dán cả mục lục sách hay khoá học cũng được.">{(id, n) => <Textarea id={id} aria-describedby={n} rows={4} value={text} onChange={(e) => setText(e.target.value)} />}</Field>
          <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]"><Field label="Nhóm">{(id) => <Input id={id} maxLength={60} placeholder={sections.at(-1) ?? "Chủ đề"} value={section} onChange={(e) => setSection(e.target.value)} />}</Field><Button type="submit" busy={busy} disabled={!titles.length}>{titles.length > 1 ? `Thêm ${titles.length} chủ đề` : "Thêm chủ đề"}</Button></div></>}
      </Form></Card>
      <Confirm open={!!drop} onOpenChange={(o) => !o && setDrop(null)} title="Xoá chủ đề?" text={`“${drop?.title}” sẽ mất khỏi danh sách.`} action="Xoá chủ đề" onConfirm={() => send("DELETE", `/topics/${drop!.id}`, undefined, "Đã xoá chủ đề")} />
    </div>
  );
}

const PHASE: Record<Cert["phase"], (c: Cert) => string> = {
  valid: (c) => `Còn hạn ${c.days_left} ngày. Bắt đầu ôn lại từ ${dmy(c.review)}.`, review: (c) => `Tới lúc ôn lại. Còn ${c.days_left} ngày là hết hạn.`,
  retake: (c) => `Nên đăng ký thi lại ngay, để còn thời gian thi thêm lần nữa. Hết hạn sau ${c.days_left} ngày.`, expired: (c) => `Đã hết hạn từ ${dmy(c.expires)}.`,
};
export function CertLine({ steps }: { steps: { name: string; date: string; past: boolean }[] }) {
  return <ol className="grid gap-y-5 sm:grid-cols-4">{steps.map((s, i) => <li key={s.name} className="relative pl-6 sm:pl-0 sm:pt-6"><span aria-hidden className={cn("absolute left-1 top-1.5 size-3 rounded-full border-2 sm:left-0 sm:top-0", s.past ? "border-ink bg-ink" : "border-faint bg-panel")} />{i < steps.length - 1 && <span aria-hidden className="absolute bottom-[-1.4rem] left-[.56rem] top-5 w-0.5 bg-line sm:bottom-auto sm:left-4 sm:right-1 sm:top-[5px] sm:h-0.5 sm:w-auto" />}<p className="text-sm text-muted">{s.name}</p><p className="font-semibold tabular-nums">{dmy(s.date)}</p></li>)}</ol>;
}
function Exam({ g }: { g: GoalProgress }) {
  const [exam, setExam] = useState(g.exam_date), [cert, setCert] = useState(g.cert_date), [target, setTarget] = useState(g.target === null ? "" : plain(g.target)), [valid, setValid] = useState(g.valid_months ? String(g.valid_months) : ""), [bad, setBad] = useState("");
  const { send } = useChange(), c = g.cert;
  return (
    <div className="grid gap-5">
      {c && <Card><p className="mb-6 text-lg font-semibold tracking-tight">{PHASE[c.phase](c)}</p><CertLine steps={[{ name: "Thi đạt", date: c.got, past: true }, { name: "Bắt đầu ôn lại", date: c.review, past: c.phase !== "valid" }, { name: "Nên thi lại", date: c.retake, past: c.phase === "retake" || c.phase === "expired" }, { name: "Hết hạn", date: c.expires, past: c.phase === "expired" }]} /></Card>}
      <Card><Form onSubmit={async () => {
        const t = target.trim() ? parse(target) : null, v = valid.trim() ? parse(valid) : null;
        if ((target.trim() && t === null) || (valid.trim() && (v === null || !Number.isInteger(v) || v < 1 || v > 240))) { setBad("Kiểm tra lại điểm mục tiêu và số tháng hiệu lực."); return; }
        await send("PATCH", `/goals/${g.id}`, { exam_date: exam, cert_date: cert, target: t, valid_months: v }, "Đã lưu kỳ thi");
      }}>
        {(busy) => <><div className="grid gap-4 sm:grid-cols-2">
          <Field label="Ngày thi sắp tới">{(id) => <DatePicker id={id} value={exam} onChange={setExam} clearable />}</Field>
          <Field label="Điểm mục tiêu">{(id) => <Input id={id} inputMode="decimal" value={target} onChange={(e) => { setTarget(e.target.value); setBad(""); }} />}</Field>
          <Field label="Ngày thi đạt">{(id) => <DatePicker id={id} value={cert} onChange={setCert} clearable />}</Field>
          <Field label="Hiệu lực (tháng)" hint="Bỏ trống nếu chứng chỉ không có hạn.">{(id, n) => <Input id={id} aria-describedby={n} inputMode="numeric" value={valid} onChange={(e) => { setValid(e.target.value); setBad(""); }} />}</Field>
        </div>{bad && <p className="text-sm font-medium text-bad">{bad}</p>}<div><Button look="primary" type="submit" busy={busy}>Lưu kỳ thi</Button></div></>}
      </Form></Card>
    </div>
  );
}

function EditDialog({ g, onClose }: { g: GoalProgress; onClose: () => void }) {
  const [name, setName] = useState(g.name), [icon, setIcon] = useState(g.icon), { send } = useChange();
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title="Sửa môn học" description={g.name}>
      <Form onSubmit={async () => { await send("PATCH", `/goals/${g.id}`, { name: name.trim(), icon }, "Đã lưu môn học"); onClose(); }}>
        {(busy) => <><div className="flex items-end gap-3"><IconPicker icon={icon} color={g.color} name={g.name} onChange={setIcon} /><Field label="Tên môn học" className="flex-1">{(id) => <Input id={id} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />}</Field></div><Button look="primary" type="submit" busy={busy} disabled={!name.trim()}>Lưu môn học</Button></>}
      </Form>
    </Dialog>
  );
}

export default function Subjects() {
  const { id } = useParams(), q = useProgress(), go = useNavigate(), [drop, setDrop] = useState(false), [editing, setEditing] = useState(false), { send } = useChange();
  if (!q.data) return q.error ? <Failed error={q.error} retry={() => q.refetch()} /> : <Loading />;
  const p = q.data, g = p.goals.find((x) => x.id === Number(id)) ?? p.goals[0];
  if (!g) return <Card>Chưa có môn nào.</Card>;
  return (
    <>
      <PageHead title="Môn học"><Button asChild><Link to="/xep-lich">Thêm hoặc bớt môn</Link></Button></PageHead>
      <div className="grid items-start gap-5 lg:grid-cols-[15.5rem_1fr]">
        <nav aria-label="Các môn" className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 lg:mx-0 lg:grid lg:px-0">
          {p.goals.map((x) => <Link key={x.id} to={`/muc-tieu/${x.id}`} aria-current={x.id === g.id ? "page" : undefined} className={cn("flex shrink-0 items-center gap-3 rounded-xl border border-transparent p-2.5 pr-4 hover:bg-sunken", x.id === g.id && "border-line bg-panel hover:bg-panel")}><SubjectIcon icon={x.icon} color={x.color} /><span className="min-w-0"><span className="block max-w-44 truncate font-medium">{x.name}</span><span className="block text-sm text-muted">{x.status === "paused" ? "Tạm dừng" : `${hours(x.minutes)} mỗi tuần`}</span></span></Link>)}
        </nav>
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-x-2 gap-y-1"><h2 className="min-w-0 truncate text-xl font-semibold tracking-tight">{g.name}</h2><Button look="ghost" size="icon" aria-label={`Sửa ${g.name}`} onClick={() => setEditing(true)}><PencilSimpleIcon size={17} /></Button><span className="ml-auto text-sm text-muted">Đã học {hours(g.spent)}</span></div>
          {g.topics > 0 && <div className="mb-4 flex items-center gap-3 text-sm text-muted"><Bar className="flex-1" value={g.topics_done} max={g.topics} color={`var(--s${g.color})`} /><span className="tabular-nums">{g.topics_done} / {g.topics} chủ đề</span></div>}
          <Tabs key={g.id} defaultValue={g.scores.length ? "diem" : "chu-de"}>
            <TabList label={g.name} tabs={[{ value: "chu-de", label: "Chủ đề" }, { value: "diem", label: "Điểm thử" }, { value: "thi", label: "Kỳ thi và chứng chỉ" }]} />
            <TabPanel value="diem" className="pt-5"><Scores g={g} today={p.today} /></TabPanel><TabPanel value="chu-de" className="pt-5"><Topics g={g} /></TabPanel><TabPanel value="thi" className="pt-5"><Exam g={g} /></TabPanel>
          </Tabs>
          {editing && <EditDialog g={g} onClose={() => setEditing(false)} />}
          {g.status === "paused" && <Button look="danger" className="mt-6" onClick={() => setDrop(true)}><TrashIcon size={16} />Xoá môn này</Button>}
          <Confirm open={drop} onOpenChange={setDrop} title={`Xoá ${g.name}?`} text="Mọi buổi học, điểm và chủ đề của môn này sẽ mất. Không khôi phục được." action="Xoá môn học" onConfirm={async () => { await send("DELETE", `/goals/${g.id}`, undefined, "Đã xoá môn học"); go("/muc-tieu"); }} />
        </div>
      </div>
    </>
  );
}
