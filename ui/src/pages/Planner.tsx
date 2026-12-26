// Xếp lịch: chọn môn, khai giờ rảnh, xem một tuần rồi lưu. Dùng cho người mới và khi sửa lịch.
import { ArrowLeftIcon, ArrowRightIcon, CheckIcon, LifebuoyIcon, PlusIcon, TrashIcon, XIcon } from "@phosphor-icons/react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router";
import { toast } from "sonner";
import { Logo } from "@/components/Shell";
import { Dot, IconPicker, SubjectIcon } from "@/components/subject";
import { Button, Card, Failed, Heading, Input, Loading, Stepper, Switch, TimeSelect } from "@/components/ui";
import { WeekGrid, WeekList } from "@/components/WeekGrid";
import { ApiError, api, message } from "@/lib/api";
import { cn } from "@/lib/cn";
import { personal, useDefaults, useMe, usePlan } from "@/lib/data";
import { hours, WEEKDAYS } from "@/lib/date";
import type { IconName, Slot, User } from "@/lib/types";

interface Pick { uid: number; id?: number; ref?: string; icon: IconName; name: string; minutes: number; color: number }
interface SlotRow extends Slot { uid: number }
const MIX = [420, 180, 120, 120, 90, 90], STEPS = ["Môn học", "Giờ rảnh", "Xem lịch"];
let counter = 0;
const uid = () => ++counter;
const blank = (minutes: number, color: number): Pick => ({ uid: uid(), ref: crypto.randomUUID?.() ?? `m-${Date.now()}-${Math.random()}`.slice(0, 40), icon: "sach", name: "", minutes, color });
const timezone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || "Asia/Ho_Chi_Minh";

export default function Planner() {
  const me = useMe().data?.user ?? null, fresh = !me?.onboarded || me.demo;
  const defaults = useDefaults(), plan = usePlan(!fresh, true), go = useNavigate(), client = useQueryClient();
  const [step, setStep] = useState(0), [picks, setPicks] = useState<Pick[]>([]), [paused, setPaused] = useState<Pick[]>([]), [slots, setSlots] = useState<SlotRow[]>([]);
  const [ready, setReady] = useState(false), [seen, setSeen] = useState<number[] | undefined>(), [saving, setSaving] = useState(false), [error, setError] = useState<{ text: string; stale?: boolean } | null>(null);
  useEffect(() => {
    if (ready || !defaults.data || (!fresh && (!plan.data || plan.isFetching))) return; // luôn xếp từ bản mới nhất
    const of = (list: Slot[]) => list.map((s) => ({ ...s, uid: uid() }));
    if (fresh) { setSlots(of(defaults.data.slots)); setPicks([blank(MIX[0]!, 0)]); }
    else {
      setSlots(of(plan.data!.slots));
      const all = plan.data!.goals.map((g) => ({ uid: uid(), id: g.id, icon: g.icon, name: g.name, minutes: g.minutes, color: g.color, active: g.status === "active" }));
      setPicks(all.filter((g) => g.active));
      setSeen(all.filter((g) => g.active).map((g) => g.id));
      setPaused(all.filter((g) => !g.active));
    }
    setReady(true);
  }, [ready, defaults.data, plan.data, plan.isFetching, fresh]);

  const body = useMemo(() => ({
    slots: slots.map(({ weekday, start, end, buffer }) => ({ weekday, start, end, buffer })),
    goals: picks.map((p) => (p.id ? { id: p.id, minutes: p.minutes } : { icon: p.icon, name: p.name.trim(), minutes: p.minutes, ref: p.ref })),
    ...(seen && { seen }),
  }), [slots, picks, seen]);
  const shape = JSON.stringify([body.slots, picks.map((p) => p.minutes)]);
  const preview = useQuery({
    queryKey: ["defaults", "preview", shape], enabled: ready && picks.length > 0 && slots.length > 0, retry: false, placeholderData: (old) => old,
    queryFn: () => api<{ blocks: { weekday: number; start: number; minutes: number; goal: number }[] }>("POST", "/plan/preview", { slots: body.slots, goals: body.goals }),
  });
  if (!ready && (defaults.error || plan.error)) return <Failed error={defaults.error ?? plan.error} retry={() => { void defaults.refetch(); void plan.refetch(); }} />;
  if (!ready || !defaults.data) return <div className="mx-auto max-w-5xl p-6"><Loading /></div>;

  const max = defaults.data.max_goals, count = picks.length + paused.length;
  const freeColor = () => [0, 1, 2, 3, 4, 5].find((c) => ![...picks, ...paused].some((p) => p.color === c)) ?? 5;
  const add = () => setPicks((l) => [...l, blank(MIX[l.length] ?? 90, freeColor())]);
  const edit = (id: number, change: Partial<Pick>) => setPicks((l) => l.map((p) => (p.uid === id ? { ...p, ...change } : p)));
  const drop = (p: Pick) => { setPicks((l) => l.filter((x) => x.uid !== p.uid)); if (p.id) setPaused((l) => [...l, p]); };
  const slot = (id: number, change: Partial<Slot>) => setSlots((l) => l.map((s) => (s.uid === id ? { ...s, ...change } : s)));
  const free = slots.filter((s) => !s.buffer).reduce((a, s) => a + Math.max(0, s.end - s.start), 0), want = picks.reduce((a, p) => a + p.minutes, 0);
  const unnamed = picks.some((p) => !p.name.trim());
  const problem = !picks.length ? "Thêm ít nhất một môn." : unnamed ? "Đặt tên cho mọi môn học." : !slots.length ? "Thêm ít nhất một khung giờ rảnh." : preview.error ? message(preview.error) : null;
  const blocks = picks.length && slots.length && !preview.error ? (preview.data?.blocks ?? []).filter((b) => picks[b.goal]) : [];
  const spare = slots.filter((s) => s.buffer).map((s) => ({ day: s.weekday, start: s.start, end: s.end }));
  const items = blocks.map((b, i) => ({ id: String(i), day: b.weekday, start: b.start, minutes: b.minutes, title: picks[b.goal]!.name || "Môn mới", color: picks[b.goal]!.color }));

  async function save() {
    setSaving(true);
    setError(null);
    try {
      if (!me || me.demo) client.setQueryData(["me"], await api<{ user: User }>("POST", "/guest", { tz: timezone() }));
      await api("PUT", "/plan", body);
      await client.invalidateQueries({ predicate: personal });
      toast.success(fresh ? "Lịch đã sẵn sàng" : "Đã lưu lịch");
      go(fresh ? "/" : "/tuan");
    } catch (e) {
      setError({ text: message(e), stale: e instanceof ApiError && e.code === "stale" });
      setSaving(false);
    }
  }
  const blocked = step === 0 ? !picks.length || unnamed : !!problem;
  return (
    <div className="min-h-dvh bg-canvas pb-28">
      <header className="border-b border-line bg-panel">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3 sm:px-6">
          <a href="/"><Logo /></a>
          <ol className="order-last flex w-full flex-wrap gap-1 sm:order-none sm:w-auto" aria-label="Các bước">
            {STEPS.map((s, i) => <li key={s} className="flex-1 sm:flex-none"><button type="button" aria-current={i === step ? "step" : undefined} disabled={i > step && blocked} onClick={() => setStep(i)} className={cn("flex min-h-11 w-full items-center justify-center gap-2 rounded-lg px-2 text-sm font-medium text-muted disabled:opacity-60 sm:min-h-10 sm:px-3", i === step ? "bg-sunken text-ink" : "hover:text-ink")}><span aria-hidden className={cn("grid size-5 place-items-center rounded-full border border-line-strong text-xs", i < step && "border-transparent bg-lamp text-[#16181b]", i === step && "border-ink")}>{i < step ? <CheckIcon size={11} weight="bold" /> : i + 1}</span>{s}</button></li>)}
          </ol>
          {fresh ? (!me || me.guest) && <Link to="/dang-nhap" className="inline-flex min-h-11 items-center font-medium underline decoration-line-strong underline-offset-4">Đăng nhập</Link> : <Button asChild look="ghost"><Link to="/tuan"><XIcon size={16} />Đóng</Link></Button>}
        </div>
      </header>
      <main id="chinh" className={cn("mx-auto grid grid-cols-[minmax(0,1fr)] items-start gap-6 px-4 py-6 sm:px-6 lg:py-10", step === 2 ? "max-w-4xl" : "max-w-6xl lg:grid-cols-[minmax(0,1fr)_27rem]")}>
        {step === 0 && (
          <div className="grid min-w-0 gap-5">
            <div><h1 className="text-2xl font-semibold tracking-tight">Bạn đang học gì?</h1><p className="mt-1 text-muted">Đặt tên từng môn và số giờ mong muốn mỗi tuần. Môn chính nên có nhiều giờ nhất.</p></div>
            {picks.length > 0 && (
              <Card className="p-0"><ul>
                {picks.map((p) => (
                  <li key={p.uid} className="flex flex-wrap items-center gap-3 border-t border-line p-4 first:border-0" data-pick>
                    {p.id ? <SubjectIcon icon={p.icon} color={p.color} size={44} /> : <IconPicker icon={p.icon} color={p.color} name={p.name.trim() || "môn mới"} onChange={(icon) => edit(p.uid, { icon })} />}
                    <div className="min-w-0 flex-1 basis-40">{p.id ? <span className="font-medium">{p.name}</span> : <Input aria-label="Tên môn học" placeholder="Tên môn học" maxLength={60} value={p.name} autoFocus={!p.name} onChange={(e) => edit(p.uid, { name: e.target.value })} />}</div>
                    <Stepper label={`giờ ${p.name.trim() || "môn mới"}`} value={p.minutes} step={30} min={30} max={1800} onChange={(minutes) => edit(p.uid, { minutes })} format={hours} />
                    <Button look="ghost" size="icon" aria-label={`${p.id ? "Tạm dừng" : "Bỏ"} ${p.name.trim() || "môn mới"}`} onClick={() => drop(p)}><XIcon size={17} /></Button>
                  </li>
                ))}
              </ul></Card>
            )}
            <div>{count >= max ? <p className="text-sm text-muted">Bạn đã có đủ {max} môn.</p> : <Button onClick={add}><PlusIcon size={16} weight="bold" />Thêm môn</Button>}</div>
            {paused.length > 0 && <ul className="grid gap-2.5 sm:grid-cols-2">
              {paused.map((p) => <li key={p.uid}><button type="button" onClick={() => { setPaused((l) => l.filter((x) => x.uid !== p.uid)); setPicks((l) => [...l, p]); }} className="flex h-full w-full items-center gap-3 rounded-xl border border-line bg-panel p-3.5 text-left hover:border-line-strong"><SubjectIcon icon={p.icon} color={p.color} /><span><span className="block font-medium">Học lại {p.name}</span><span className="block text-sm text-muted">Đang tạm dừng</span></span></button></li>)}
            </ul>}
          </div>
        )}
        {step === 1 && (
          <div className="grid min-w-0 gap-5">
            <div><h1 className="text-2xl font-semibold tracking-tight">Bạn rảnh lúc nào?</h1><p className="mt-1 text-muted">Mỗi buổi tối giữ một môn. Khung từ 2 giờ 30 phút được chia cho hai môn. Bật Dự phòng cho một khung để có chỗ bù khi lỡ buổi.</p></div>
            <Card className="p-0"><ul>
              {WEEKDAYS.map((name, wd) => {
                const mine = slots.filter((s) => s.weekday === wd).sort((a, b) => a.start - b.start), last = mine.at(-1);
                const more = () => { const start = last ? Math.min(last.end + 60, 1380) : wd < 5 ? 1230 : 510; setSlots((l) => [...l, { uid: uid(), weekday: wd, start, end: Math.min(start + 90, 1440), buffer: false }]); };
                return (
                  <li key={name} className="grid gap-x-5 gap-y-2 border-t border-line p-4 first:border-0 sm:grid-cols-[6rem_1fr]" aria-label={name}>
                    <span className={cn("flex min-h-9 items-center font-medium", !mine.length && "text-muted")}>{name}</span>
                    <div className="grid gap-2">
                      {mine.map((s) => (
                        <div key={s.uid} className="flex flex-wrap items-center gap-2">
                          <TimeSelect className="w-24" label={`Bắt đầu ${name}`} value={s.start} from={300} to={1420} onChange={(start) => slot(s.uid, { start, end: s.end <= start ? Math.min(1440, start + 90) : s.end })} /><span className="text-muted">đến</span>
                          <TimeSelect className="w-24" label={`Kết thúc ${name}`} value={s.end} from={s.start + 30} to={Math.min(1440, s.start + 360)} onChange={(end) => slot(s.uid, { end })} />
                          <span className="ml-1"><Switch checked={s.buffer} onChange={(buffer) => slot(s.uid, { buffer })}>Dự phòng</Switch></span>
                          <Button look="ghost" size="icon" className="ml-auto" aria-label={`Bỏ khung giờ ${name}`} onClick={() => setSlots((l) => l.filter((x) => x.uid !== s.uid))}><TrashIcon size={17} /></Button>
                        </div>
                      ))}
                      <div><Button look="ghost" size="sm" className="-ml-3" aria-label={`Thêm khung giờ ${name}`} onClick={more}><PlusIcon size={14} weight="bold" />{mine.length ? "Thêm khung giờ" : "Tôi rảnh ngày này"}</Button></div>
                    </div>
                  </li>
                );
              })}
            </ul></Card>
          </div>
        )}
        {step === 2 && <div><h1 className="text-2xl font-semibold tracking-tight">Một tuần của bạn</h1><p className="mt-1 text-muted">{fresh ? "Sau khi lưu, bạn vẫn kéo thả từng buổi và đổi lịch bất cứ lúc nào." : "Buổi đã học giữ nguyên. Lịch mới áp dụng từ hôm nay."}</p></div>}
        <Card className={cn("min-w-0 p-0", step < 2 && "hidden lg:sticky lg:top-6 lg:block")} aria-label="Xem trước lịch tuần">
          {step < 2 && <Heading className="border-b border-line px-4 py-3">Xem trước</Heading>}
          <div aria-live="polite">{blocks.length ? <><WeekList className="md:hidden" items={items} buffers={spare} /><WeekGrid className="max-md:hidden" compact={step < 2} days={WEEKDAYS.map(() => ({}))} items={items} buffers={spare} /></> : <p className="px-4 py-14 text-center text-muted">{problem ?? "Đang xếp lịch"}</p>}</div>
          {blocks.length > 0 && <ul className="flex flex-wrap gap-x-5 gap-y-1 border-t border-line px-4 py-3 text-sm">{picks.map((p, i) => <li key={p.uid} className="flex items-center gap-2"><Dot color={p.color} />{p.name || "Môn mới"} <span className="tabular-nums text-muted">{hours(blocks.filter((b) => b.goal === i).reduce((a, b) => a + b.minutes, 0))}</span></li>)}</ul>}
          {blocks.length > 0 && want !== free && <p className="border-t border-line px-4 py-3 text-sm text-muted">Bạn rảnh {hours(free)} và đặt {hours(want)}. Lịch chia theo tỉ lệ.</p>}
          {step === 2 && !slots.some((s) => s.buffer) && <p className="flex items-center gap-2 border-t border-line px-4 py-3 text-sm text-muted"><LifebuoyIcon size={16} aria-hidden />Chưa có khung dự phòng, nên lỡ buổi sẽ không có chỗ bù.</p>}
        </Card>
      </main>
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)]">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          {step > 0 ? <Button look="ghost" onClick={() => setStep(step - 1)}><ArrowLeftIcon size={16} />Quay lại</Button> : <span />}
          <p role="alert" className={cn("order-first w-full text-sm font-medium text-bad sm:order-none sm:w-auto sm:flex-1 sm:text-right", !(error || (step > 0 && problem)) && "sr-only")}>{error?.text ?? (step > 0 ? problem : "")} {error?.stale && <button type="button" className="underline" onClick={() => void plan.refetch().then(() => { setError(null); setStep(0); setReady(false); })}>Tải bản mới</button>}</p>
          {step < 2 ? <Button look="primary" size="lg" disabled={blocked} onClick={() => { setStep(step + 1); scrollTo(0, 0); }}>Tiếp tục<ArrowRightIcon size={16} /></Button> : <Button look="primary" size="lg" busy={saving} disabled={!!problem} onClick={save}>{fresh ? "Dùng lịch này" : "Lưu lịch"}</Button>}
        </div>
      </div>
    </div>
  );
}
