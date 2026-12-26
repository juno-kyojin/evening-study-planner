import { ArrowRightIcon, PlusIcon } from "@phosphor-icons/react";
import { type ReactNode, useEffect, useState } from "react";
import { Consistency, WeeklyHours } from "@/components/charts";
import { Logo } from "@/components/Shell";
import { Button, Heading } from "@/components/ui";
import { api, get, message } from "@/lib/api";
import { parts } from "@/lib/date";
import type { Info, Lunar, Progress, User } from "@/lib/types";
import { Summary } from "@/pages/ProgressPage";
import { CertDemo, HeroWindow, MissDemo, NightDemo, PlannerDemo, ScoreDemo, TetDemo } from "./Demo";
import first from "./sample.json";

interface Sample { progress: Progress; tet: string; days: { date: string; lunar: Lunar }[] }
const wrap = "mx-auto w-full max-w-6xl px-4 sm:px-6";
function useServer<T>(path: string): T | null {
  const [data, set] = useState<T | null>(null);
  useEffect(() => { get<T>(path).then(set, () => {}); }, [path]);
  return data;
}

export function Frame({ children, user }: { children: ReactNode; user?: User | null }) {
  const mine = user?.onboarded && !user.demo;
  return (
    <>
      <a href="#chinh" className="sr-only z-60 rounded-lg bg-brand px-3 py-2 text-on-brand focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Tới nội dung chính</a>
      <header className={`${wrap} flex h-18 items-center justify-between gap-4`}>
        <a href="/"><Logo /></a>
        <nav aria-label="Chính" className="flex items-center gap-1 sm:gap-2"><Button asChild look="ghost" className="max-sm:hidden"><a href="/#cach-dung">Cách dùng</a></Button><Button asChild><a href={mine ? "/app" : "/app#/dang-nhap"}>{mine ? "Mở lịch của tôi" : "Đăng nhập"}</a></Button></nav>
      </header>
      {children}
      <footer className="border-t border-line"><div className={`${wrap} flex flex-wrap items-center justify-between gap-x-8 gap-y-3 py-8 text-sm text-muted`}><Logo className="text-ink" /><nav aria-label="Chân trang"><a className="inline-flex min-h-11 items-center hover:text-ink" href="/rieng-tu">Riêng tư</a></nav></div></footer>
    </>
  );
}
function Section({ title, text, children, id, side }: { title: string; text?: ReactNode; children: ReactNode; id?: string; side?: boolean }) {
  return <section id={id} className={`${wrap} py-14 lg:py-20 ${side ? "grid grid-cols-[minmax(0,1fr)] items-center gap-x-20 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]" : ""}`}><div className={side ? "" : "mb-10 max-w-2xl"}><h2 className="text-3xl font-semibold tracking-[-.022em] sm:text-4xl">{title}</h2>{text && <p className="mt-3 max-w-[58ch] text-lg text-muted">{text}</p>}</div>{children}</section>;
}

export function Landing() {
  const sample = useServer<Sample>("/sample") ?? (first as unknown as Sample), info = useServer<Info>("/info"), user = useServer<{ user: User | null }>("/me")?.user;
  const [error, setError] = useState(""), [busy, setBusy] = useState(false), p = sample.progress, [year, month, day] = parts(sample.tet);
  async function demo() {
    setError("");
    if (user?.demo) return location.assign("/app");
    if (user?.onboarded) return setError("Trình duyệt này đã có lịch của bạn. Mở lịch đó để không bị ghi đè.");
    setBusy(true);
    try { await api("POST", "/guest", { demo: true, tz: Intl.DateTimeFormat().resolvedOptions().timeZone }); location.assign("/app"); } catch (e) { setError(message(e)); setBusy(false); }
  }
  const faq: [string, string][] = [
    ["Có cần tạo tài khoản không?", "Không. Lịch được giữ trên trình duyệt này. Muốn mở trên máy khác thì lưu bằng email, lịch và tiến độ giữ nguyên."],
    ["Dùng trên điện thoại được không?", "Được. Mở bằng trình duyệt, rồi chọn Thêm vào màn hình chính nếu muốn có biểu tượng riêng."],
    ["Có sẵn bài học hay đề thi không?", "Không. Mỗi Tối xếp lịch và theo dõi tiến độ. Bạn học bằng sách, khoá học và đề thi của mình."],
    ["Môn của tôi không có trong ví dụ thì sao?", "Mọi môn đều do bạn đặt tên. Chủ đề, điểm mục tiêu và ngày thi cũng tự nhập, nên học gì cũng được."],
    ["Quên mật khẩu thì làm sao?", info?.email ? "Bấm Quên mật khẩu ở trang đăng nhập, bạn sẽ nhận liên kết đặt lại qua email." : info?.contact ? `Viết cho ${info.contact} để đặt lại.` : "Nhờ người vận hành đặt lại. Bản này chưa gửi được email tự động."],
  ];
  return (
    <Frame user={user ?? null}>
      <main id="chinh">
        <section>
          <div className={`${wrap} flex flex-wrap items-end justify-between gap-x-12 gap-y-7 pb-10 pt-8 sm:pt-14`}>
            <h1 className="text-[clamp(min(2.4rem,11.5vw),5.4vw,4.1rem)] font-semibold leading-[1.06] tracking-[-.032em]">Lịch học buổi tối{" "}<br />cho người đi làm</h1>
            <div className="max-w-md"><p className="text-lg text-muted">Khai giờ rảnh và những môn đang học. Mỗi Tối xếp sẵn ngày nào học môn nào.</p>
              <div className="mt-5 flex flex-wrap gap-2.5"><Button asChild look="primary" size="lg"><a href="/app#/xep-lich">Xếp lịch của tôi</a></Button><Button size="lg" onClick={demo} busy={busy}>Xem lịch mẫu</Button></div><p role="status" className="mt-2 text-sm font-medium empty:hidden">{error}</p></div>
          </div>
          <div className="sm:px-3"><div className="mx-auto max-w-[96rem] bg-lamp px-4 py-8 sm:rounded-3xl sm:px-8 sm:py-14 lg:px-20"><div className="mx-auto max-w-6xl max-md:max-w-sm"><HeroWindow /></div></div></div>
        </section>
        <Section id="cach-dung" title="Chọn ngày rảnh, lịch tự xếp" text="Mỗi buổi tối giữ một môn, vì đổi môn sau giờ làm rất mệt. Khung dài cuối tuần được chia cho hai môn. Bấm thử để xem lịch đổi theo."><PlannerDemo /></Section>
        <Section title="Một buổi tối với Mỗi Tối"><NightDemo /></Section>
        <Section side title="Lỡ một buổi thì bù. Lỡ nhiều thì thôi." text="Dồn bài sang tuần sau là cách nhanh nhất để bỏ cuộc. Mỗi Tối chỉ đề nghị bù khi bù nổi."><MissDemo /></Section>
        <div data-theme="dark" className="bg-canvas text-ink"><section className={`${wrap} py-16 lg:py-24`}>
          <h2 className="max-w-[18ch] text-[clamp(2.1rem,5vw,3.75rem)] font-semibold leading-[1.08] tracking-[-.03em]">Giữ được {p.rhythm.kept} trên {p.rhythm.due} buổi trong bốn tuần</h2><p className="mb-10 mt-3 text-lg text-muted">Số liệu mẫu của một người học ba môn trong mười tuần.</p>
          <div className="grid gap-5"><Summary p={p} /><div className="grid items-start gap-5 lg:grid-cols-[1.6fr_1fr]"><div className="min-w-0 rounded-xl border border-line bg-panel p-5"><Heading className="mb-4">Số giờ mỗi tuần</Heading><WeeklyHours weeks={p.weeks} goals={p.goals} /></div><div className="min-w-0 rounded-xl border border-line bg-panel p-5"><Heading className="mb-4">Các buổi đã qua</Heading><Consistency days={p.days} /></div></div></div>
        </section></div>
        <Section side title="Biết khi nào nên đăng ký thi" text="Một đề điểm cao có thể do may. Mỗi Tối đợi hai đề liên tiếp cùng đạt mục tiêu rồi mới khuyên bạn đăng ký."><ScoreDemo /></Section>
        <Section title="Có bằng rồi, nhớ ngày thi lại"><CertDemo /></Section>
        <div className="bg-canvas"><Section title={`Tết ${year} vào ngày ${day}/${month}, bấm một nút là nghỉ`} text="Ngày nghỉ không có buổi học và không tính là lỡ."><TetDemo tet={sample.tet} days={sample.days} /></Section></div>
        <Section side title="Trước khi bắt đầu"><div><div className="divide-y divide-line border-y border-line">{faq.map(([q, a]) => <details key={q} className="group"><summary className="flex min-h-14 list-none items-center justify-between gap-4 py-2 text-lg font-medium [&::-webkit-details-marker]:hidden">{q}<PlusIcon size={18} className="shrink-0 text-muted transition-transform group-open:rotate-45" aria-hidden /></summary><p className="max-w-[60ch] pb-5 text-muted">{a}</p></details>)}</div><Button asChild look="primary" size="lg" className="mt-8"><a href="/app#/xep-lich">Xếp lịch của tôi<ArrowRightIcon size={17} aria-hidden /></a></Button></div></Section>
      </main>
    </Frame>
  );
}
