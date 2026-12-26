import { CopyIcon, DownloadSimpleIcon, SignOutIcon, TrashIcon } from "@phosphor-icons/react";
import { type ReactNode, useState } from "react";
import { Link } from "react-router";
import { toast } from "sonner";
import { PageHead } from "@/components/Shell";
import { Button, Card, Confirm, DatePicker, Failed, Field, Form, Heading, Input, Loading, Segmented } from "@/components/ui";
import { api, message } from "@/lib/api";
import { useChange, usePlan, useUser } from "@/lib/data";
import { addDays, dmy } from "@/lib/date";
import { getTheme, setTheme, type Theme } from "@/lib/theme";
import { timer } from "@/lib/timer";

const leave = () => { timer.stop(); location.assign("/"); }; // tải lại trang là hết mọi dữ liệu cũ
function Section({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return <section className="grid gap-x-8 gap-y-3 border-t border-line py-7 first:border-0 first:pt-0 lg:grid-cols-[15rem_1fr]"><div><Heading>{title}</Heading>{text && <p className="mt-1 text-sm text-muted">{text}</p>}</div><Card className="grid min-w-0 gap-4">{children}</Card></section>;
}

function Breaks() {
  const u = useUser(), plan = usePlan().data, { fire, send } = useChange(), [start, setStart] = useState(u.today), [end, setEnd] = useState(u.today), [label, setLabel] = useState("");
  if (!plan) return null;
  const a = addDays(plan.tet, -3), b = addDays(plan.tet, 6);
  return (
    <Section title="Kỳ nghỉ" text="Những ngày này không có buổi học và không tính là lỡ.">
      {plan.breaks.length > 0 && <ul>{plan.breaks.map((x) => <li key={x.id} data-break className="flex items-center justify-between gap-3 border-t border-line py-2 first:border-0 first:pt-0"><span><span className="font-medium">{x.label}</span> <span className="text-muted">{dmy(x.start)} đến {dmy(x.end)}</span></span><Button look="ghost" size="sm" aria-label={`Bỏ kỳ nghỉ ${x.label}`} onClick={() => fire("DELETE", `/breaks/${x.id}`, undefined, "Đã bỏ kỳ nghỉ")}>Bỏ kỳ nghỉ</Button></li>)}</ul>}
      {!plan.breaks.some((x) => x.start <= plan.tet && plan.tet <= x.end) && <div><Button onClick={() => fire("POST", "/breaks", { start: a, end: b, label: "Tết" }, "Đã thêm kỳ nghỉ")}>Nghỉ Tết {dmy(a)} đến {dmy(b)}</Button></div>}
      <Form onSubmit={async () => { await send("POST", "/breaks", { start, end, label: label.trim() || "Nghỉ" }, "Đã thêm kỳ nghỉ"); setLabel(""); }}>
        {(busy) => <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]"><Field label="Từ ngày">{(id) => <DatePicker id={id} value={start} onChange={(v) => { if (v) { setStart(v); if (end < v) setEnd(v); } }} />}</Field><Field label="Đến ngày">{(id) => <DatePicker id={id} value={end} min={start} onChange={(v) => v && setEnd(v)} />}</Field><Field label="Lý do">{(id) => <Input id={id} maxLength={60} placeholder="Công tác" value={label} onChange={(e) => setLabel(e.target.value)} />}</Field><Button type="submit" busy={busy}>Thêm kỳ nghỉ</Button></div>}
      </Form>
    </Section>
  );
}

function Calendar() {
  const [url, setUrl] = useState(""), [error, setError] = useState("");
  const show = async (renew: boolean) => { try { setUrl(location.origin + (await api<{ path: string }>("POST", "/calendar" + (renew ? "?renew=true" : ""))).path); setError(""); if (renew) toast.success("Đã đổi địa chỉ, địa chỉ cũ không còn dùng được"); } catch (e) { setError(message(e)); } };
  const copy = () => navigator.clipboard.writeText(url).then(() => toast.success("Đã chép địa chỉ"), () => toast.error("Trình duyệt chặn sao chép. Hãy chép tay."));
  return (
    <Section title="Lịch trên điện thoại" text="Buổi học hiện trong ứng dụng lịch và nhắc trước 10 phút.">
      {!url ? <div><Button onClick={() => show(false)}>Lấy địa chỉ lịch</Button></div> : <>
        <Field label="Địa chỉ lịch" hint="Dán vào mục thêm lịch bằng URL của Google Calendar hoặc iPhone. Ai có địa chỉ này đều xem được lịch học của bạn.">{(id, n) => <Input id={id} aria-describedby={n} readOnly value={url} onFocus={(e) => e.target.select()} />}</Field>
        <div className="flex flex-wrap gap-2"><Button onClick={copy}><CopyIcon size={16} />Chép địa chỉ</Button><Button look="ghost" onClick={() => show(true)}>Đổi địa chỉ mới</Button></div>
        {["localhost", "127.0.0.1"].includes(location.hostname) && <p className="text-sm text-muted">Bạn đang chạy trên máy cá nhân nên Google Calendar chưa đọc được địa chỉ này. Dùng được khi web có tên miền.</p>}
      </>}
      {error && <p role="alert" className="text-sm font-medium text-bad">{error}</p>}
    </Section>
  );
}

function Account() {
  const u = useUser(), { send } = useChange(), [name, setName] = useState(u.name), [old, setOld] = useState(""), [fresh, setFresh] = useState(""), [drop, setDrop] = useState(false);
  return (
    <Section title="Tài khoản" text={u.guest ? undefined : (u.email ?? undefined)}>
      {u.demo ? <p>Đây là tài khoản mẫu, tự xoá sau vài ngày.</p> : u.guest ? <div className="grid gap-3"><p>Bạn đang dùng thử, lịch chỉ mở được trên trình duyệt này.</p><div><Button asChild look="primary"><Link to="/dang-nhap/luu">Lưu bằng email</Link></Button></div></div> : <>
        <Form onSubmit={() => send("PATCH", "/me", { name }, "Đã lưu tên")}>{(busy) => <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]"><Field label="Tên gọi">{(id) => <Input id={id} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />}</Field><Button type="submit" busy={busy}>Lưu tên</Button></div>}</Form>
        <Form className="border-t border-line pt-4" onSubmit={async () => { await send("PATCH", "/me", { old_password: old, password: fresh }, "Đã đổi mật khẩu, các máy khác bị đăng xuất"); setOld(""); setFresh(""); }}>{(busy) => <div className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]"><Field label="Mật khẩu hiện tại">{(id) => <Input id={id} type="password" autoComplete="current-password" value={old} onChange={(e) => setOld(e.target.value)} />}</Field><Field label="Mật khẩu mới">{(id) => <Input id={id} type="password" autoComplete="new-password" value={fresh} onChange={(e) => setFresh(e.target.value)} />}</Field><Button type="submit" busy={busy} disabled={!old || !fresh}>Đổi mật khẩu</Button></div>}</Form></>}
      <div className="flex flex-wrap gap-2 border-t border-line pt-4">
        <Button asChild><a href="/api/export" download><DownloadSimpleIcon size={16} />Tải dữ liệu của tôi</a></Button>
        {!u.guest && <Button onClick={async () => { await api("POST", "/logout"); leave(); }}><SignOutIcon size={16} />Đăng xuất</Button>}
        <Button look="danger" onClick={() => setDrop(true)}><TrashIcon size={16} />{u.guest ? "Xoá lịch này" : "Xoá tài khoản"}</Button>
      </div>
      <Confirm open={drop} onOpenChange={setDrop} title={u.guest ? "Xoá lịch này?" : "Xoá tài khoản?"} text="Toàn bộ lịch, điểm và tiến độ sẽ mất ngay. Không khôi phục được." action="Xoá hết" onConfirm={async () => { await api("DELETE", "/me"); leave(); }} />
    </Section>
  );
}

export default function Settings() {
  const plan = usePlan(), [theme, set] = useState<Theme>(getTheme());
  if (!plan.data) return plan.error ? <Failed error={plan.error} retry={() => plan.refetch()} /> : <Loading />;
  return (
    <>
      <PageHead title="Cài đặt" />
      <Breaks /><Calendar />
      <Section title="Giao diện"><div><Segmented<Theme> label="Giao diện" value={theme} onChange={(t) => { set(t); setTheme(t); }} options={[{ value: "auto", label: "Theo máy" }, { value: "light", label: "Sáng" }, { value: "dark", label: "Tối" }]} /></div></Section>
      <Account />
      <p className="text-sm text-muted"><a className="underline underline-offset-4" href="/rieng-tu">Mỗi Tối giữ dữ liệu gì</a></p>
    </>
  );
}
