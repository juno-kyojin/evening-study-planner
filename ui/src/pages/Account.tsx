import { EnvelopeSimpleIcon } from "@phosphor-icons/react";
import { useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { Link, Navigate, useNavigate, useParams } from "react-router";
import { toast } from "sonner";
import { Logo } from "@/components/Shell";
import { Button, Card, Field, Form, Input, Loading } from "@/components/ui";
import { api } from "@/lib/api";
import { personal, useInfo, useMe } from "@/lib/data";
import type { User } from "@/lib/types";

const link = "font-medium text-ink underline decoration-line-strong underline-offset-4 hover:decoration-ink";
function Frame({ title, text, children }: { title: string; text?: string; children: ReactNode }) {
  return <main id="chinh" className="mx-auto grid min-h-dvh max-w-md content-center gap-6 px-4 py-10"><a href="/" className="justify-self-center"><Logo /></a><Card className="p-6 sm:p-8"><h1 className="text-xl font-semibold tracking-tight">{title}</h1>{text && <p className="mt-1 text-muted">{text}</p>}<div className="mt-6">{children}</div></Card></main>;
}
const password = (v: string, set: (v: string) => void, kind: "current" | "new", label = "Mật khẩu") => <Field label={label} hint={kind === "new" ? "Ít nhất 8 ký tự" : undefined}>{(id, n) => <Input id={id} aria-describedby={n} type="password" autoComplete={`${kind}-password`} value={v} onChange={(e) => set(e.target.value)} />}</Field>;
const mail = (v: string, set: (v: string) => void) => <Field label="Email">{(id) => <Input id={id} type="email" autoComplete="email" maxLength={254} value={v} onChange={(e) => set(e.target.value)} />}</Field>;

function useEnter() {
  const client = useQueryClient(), go = useNavigate();
  return async (user: User) => {
    client.removeQueries({ predicate: (q) => q.queryKey[0] !== "me" && personal(q) });
    client.setQueryData(["me"], { user });
    go(user.onboarded ? "/" : "/xep-lich", { replace: true });
  };
}
export function SignIn() {
  const { mode } = useParams(), me = useMe().data?.user ?? null, enter = useEnter(), [email, setEmail] = useState(""), [pw, setPw] = useState(""), [name, setName] = useState("");
  if (me && !me.guest) return <Navigate to="/" replace />;
  if (mode === "luu" && me?.demo) return <Navigate to="/xep-lich" replace />;
  if (mode === "luu") return (
    <Frame title="Lưu lịch bằng email" text="Lịch và tiến độ giữ nguyên. Sau đó bạn mở được trên máy khác.">
      <Form onSubmit={async () => enter((await api<{ user: User }>("POST", "/register", { email, password: pw, name, tz: Intl.DateTimeFormat().resolvedOptions().timeZone })).user)}>
        {(busy) => <><Field label="Tên gọi">{(id) => <Input id={id} autoComplete="given-name" maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />}</Field>{mail(email, setEmail)}{password(pw, setPw, "new")}<Button look="primary" size="lg" type="submit" busy={busy}>Lưu lịch</Button>
          <p className="text-sm text-muted">Mỗi Tối giữ dữ liệu gì: xem <a className={link} href="/rieng-tu">trang riêng tư</a>.</p></>}
      </Form><p className="mt-5 text-sm text-muted">Đã có tài khoản? <Link className={link} to="/dang-nhap">Đăng nhập</Link></p>
    </Frame>
  );
  return (
    <Frame title="Đăng nhập">
      <Form onSubmit={async () => enter((await api<{ user: User }>("POST", "/login", { email, password: pw })).user)}>
        {(busy) => <>{mail(email, setEmail)}{password(pw, setPw, "current")}<Link className={`-my-1 inline-flex min-h-11 items-center justify-self-start text-sm sm:min-h-8 ${link}`} to="/quen-mat-khau">Quên mật khẩu?</Link>{me?.onboarded && !me.demo && <p className="text-sm text-muted">Lịch dùng thử trên trình duyệt này sẽ không gộp vào tài khoản cũ.</p>}<Button look="primary" size="lg" type="submit" busy={busy}>Đăng nhập</Button></>}
      </Form><p className="mt-5 text-sm text-muted">Chưa có tài khoản? {me?.onboarded && !me.demo ? <Link className={link} to="/dang-nhap/luu">Lưu lịch bằng email</Link> : <Link className={link} to="/xep-lich">Xếp lịch trước, tạo sau</Link>}</p>
    </Frame>
  );
}
export function Forgot() {
  const info = useInfo().data, [email, setEmail] = useState(""), [sent, setSent] = useState(false), back = <p className="mt-5 text-sm"><Link className={link} to="/dang-nhap">Quay lại đăng nhập</Link></p>;
  if (!info) return <div className="mx-auto max-w-md p-6"><Loading /></div>;
  if (!info.email) return <Frame title="Quên mật khẩu">{info.contact ? `Viết cho ${info.contact} để đặt lại.` : "Bản này chưa gửi được email. Hãy nhờ người vận hành đặt lại."}{back}</Frame>;
  if (sent) return <Frame title="Kiểm tra hộp thư"><div role="status" className="flex gap-3"><EnvelopeSimpleIcon size={28} className="shrink-0" aria-hidden /><p className="min-w-0 break-words">Nếu {email} đã có tài khoản, liên kết đặt lại mật khẩu sẽ tới trong vài phút. Xem cả mục thư rác.</p></div>{back}</Frame>;
  return <Frame title="Quên mật khẩu" text="Chúng tôi gửi cho bạn một liên kết để đặt mật khẩu mới."><Form onSubmit={async () => { await api("POST", "/forgot", { email }); setSent(true); }}>{(busy) => <>{mail(email, setEmail)}<Button look="primary" size="lg" type="submit" busy={busy} disabled={!email.trim()}>Gửi liên kết</Button></>}</Form>{back}</Frame>;
}
export function Reset() {
  const { token } = useParams(), enter = useEnter(), [pw, setPw] = useState("");
  return <Frame title="Đặt mật khẩu mới"><Form onSubmit={async () => { const { user } = await api<{ user: User }>("POST", "/reset", { token, password: pw }); await enter(user); toast.success("Đã đổi mật khẩu, các máy khác bị đăng xuất"); }}>{(busy) => <>{password(pw, setPw, "new", "Mật khẩu mới")}<Button look="primary" size="lg" type="submit" busy={busy}>Đổi mật khẩu</Button></>}</Form><p className="mt-5 text-sm"><Link className={link} to="/quen-mat-khau">Xin liên kết mới</Link></p></Frame>;
}
