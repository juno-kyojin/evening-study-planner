import { CalendarDotsIcon, ChartBarIcon, GearSixIcon, MoonStarsIcon, SunHorizonIcon, TargetIcon } from "@phosphor-icons/react";
import type { ReactNode } from "react";
import { Link, NavLink, useLocation } from "react-router";
import { usePlan, useUser } from "@/lib/data";
import { brief } from "@/lib/date";
import { mmss, useSeconds, useTimer } from "@/lib/timer";
import { cn } from "@/lib/cn";
import { Dot } from "./subject";
import { Button, Notice } from "./ui";

const NAV = [
  { to: "/", label: "Hôm nay", icon: SunHorizonIcon }, { to: "/tuan", label: "Lịch tuần", icon: CalendarDotsIcon },
  { to: "/tien-do", label: "Tiến độ", icon: ChartBarIcon }, { to: "/muc-tieu", label: "Môn học", icon: TargetIcon }, { to: "/cai-dat", label: "Cài đặt", icon: GearSixIcon },
];
export const Logo = ({ className }: { className?: string }) => (
  <span className={cn("inline-flex min-h-11 items-center gap-2.5 text-[1.0625rem] font-semibold tracking-tight", className)}>
    <span aria-hidden className="grid size-7 place-items-center rounded-lg bg-lamp text-[#16181b]"><MoonStarsIcon size={17} weight="fill" /></span>Mỗi Tối
  </span>
);

function Running() {
  const t = useTimer(), sec = useSeconds(t), { pathname } = useLocation();
  if (!t || pathname === "/") return null;
  return <Link to="/" className="flex items-center justify-between gap-2 rounded-lg bg-lamp px-3 py-2 text-sm font-medium text-[#16181b]"><span className="truncate">{t.since ? "Đang học" : "Tạm dừng"} {t.name}</span><span className="tabular-nums">{mmss(sec)}</span></Link>;
}

export function Shell({ children }: { children: ReactNode }) {
  const user = useUser(), plan = usePlan();
  const goals = plan.data?.goals.filter((g) => g.status === "active") ?? [];
  return (
    <div className="lg:grid lg:min-h-dvh lg:grid-cols-[15.5rem_1fr]">
      <a href="#chinh" className="sr-only z-60 rounded-lg bg-brand px-3 py-2 text-on-brand focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Tới nội dung chính</a>
      <aside className="sticky top-0 hidden h-dvh flex-col gap-6 border-r border-line bg-panel px-3 py-5 lg:flex">
        <Link to="/" className="px-2"><Logo /></Link>
        <nav aria-label="Chính" className="grid gap-0.5">
          {NAV.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => cn("flex h-10 items-center gap-3 rounded-lg px-2.5 font-medium text-muted hover:bg-sunken hover:text-ink", isActive && "bg-sunken text-ink")}>
              {({ isActive }) => <><Icon size={20} weight={isActive ? "fill" : "regular"} aria-hidden />{label}</>}
            </NavLink>
          ))}
        </nav>
        {goals.length > 0 && (
          <div>
            <p className="px-2.5 pb-1.5 text-sm font-medium text-muted">Đang học</p>
            <ul className="grid gap-0.5">
              {goals.map((g) => <li key={g.id}><Link to={`/muc-tieu/${g.id}`} className="flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm hover:bg-sunken"><Dot color={g.color} /><span className="min-w-0 flex-1 truncate">{g.name}</span><span className="tabular-nums text-muted" title="Mỗi tuần">{brief(g.minutes)}</span></Link></li>)}
            </ul>
          </div>
        )}
        <div className="mt-auto grid gap-3">
          <Running />
          <Link to={user.guest ? "/dang-nhap/luu" : "/cai-dat"} className="flex items-center gap-2.5 rounded-lg p-2 text-sm hover:bg-sunken">
            <span aria-hidden className="grid size-8 place-items-center rounded-full bg-sunken font-semibold uppercase">{(user.name || user.email || "K")[0]}</span>
            <span className="min-w-0"><span className="block truncate font-medium">{user.name || user.email || "Khách dùng thử"}</span><span className="block truncate text-muted">{user.demo ? "Tài khoản mẫu" : user.guest ? "Lưu bằng email" : "Cài đặt"}</span></span>
          </Link>
        </div>
      </aside>
      <div className="min-w-0 pb-24 lg:pb-10">
        <header className="flex items-center justify-between px-4 pt-2 lg:hidden"><Link to="/"><Logo /></Link><div className="max-w-52"><Running /></div></header>
        {user.demo && <aside aria-label="Lịch mẫu" className="mx-auto max-w-6xl px-4 pt-4 sm:px-6 lg:px-8"><Notice actions={<Button asChild size="sm" look="primary"><Link to="/xep-lich">Xếp lịch của tôi</Link></Button>}>Đây là lịch mẫu. Bấm thử thoải mái, số liệu không phải của bạn.</Notice></aside>}
        <main id="chinh" className="mx-auto max-w-6xl px-4 py-5 sm:px-6 lg:px-8 lg:py-8">{children}</main>
      </div>
      <nav aria-label="Chính" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] lg:hidden">
        {NAV.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) => cn("grid min-w-0 justify-items-center gap-0.5 px-0.5 pb-1.5 pt-2 text-center text-[clamp(.6875rem,3.1vw,.75rem)] font-medium leading-tight text-muted", isActive && "text-ink")}>
            {({ isActive }) => <><span className={cn("grid h-7 w-12 max-w-full place-items-center rounded-full", isActive && "bg-lamp text-[#16181b]")}><Icon size={20} weight={isActive ? "fill" : "regular"} aria-hidden /></span>{label}</>}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
      <div className="min-w-0"><h1 className="text-2xl font-semibold tracking-tight">{title}</h1>{sub && <p className="mt-0.5 text-muted">{sub}</p>}</div>
      {children && <div className="flex flex-wrap items-center gap-2">{children}</div>}
    </div>
  );
}
