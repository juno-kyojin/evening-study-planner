import "./index.css";
import { QueryClientProvider } from "@tanstack/react-query";
import { lazy, StrictMode, Suspense, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter, Navigate, Route, Routes, useLocation } from "react-router";
import { Toaster } from "sonner";
import { Shell } from "./components/Shell";
import { Failed, Loading } from "./components/ui";
import { client, useMe } from "./lib/data";
import { watchTheme } from "./lib/theme";
import { Forgot, Reset, SignIn } from "./pages/Account";
import Planner from "./pages/Planner";
import Today from "./pages/Today";
import WeekPage from "./pages/WeekPage";

const LATER = { progress: () => import("./pages/ProgressPage"), subjects: () => import("./pages/Subjects"), settings: () => import("./pages/Settings") };
const ProgressPage = lazy(LATER.progress), Subjects = lazy(LATER.subjects), Settings = lazy(LATER.settings);
// Tải trước lúc rảnh, để chuyển trang không phải chờ.
setTimeout(() => { for (const load of Object.values(LATER)) void load().catch(() => {}); }, 1500);
const TITLES: Record<string, string> = { "": "Hôm nay", tuan: "Lịch tuần", "tien-do": "Tiến độ", "muc-tieu": "Môn học", "cai-dat": "Cài đặt", "xep-lich": "Xếp lịch", "dang-nhap": "Đăng nhập", "quen-mat-khau": "Quên mật khẩu", "dat-lai": "Đặt lại mật khẩu" };

function Pages() {
  const me = useMe(), { pathname } = useLocation(), name = pathname.split("/")[1] ?? "";
  useEffect(() => { document.title = `${TITLES[name] ?? "Mỗi Tối"} | Mỗi Tối`; scrollTo(0, 0); }, [name]);
  if (me.error) return <div className="p-4"><Failed error={me.error} retry={() => me.refetch()} /></div>;
  if (!me.data) return <div className="mx-auto max-w-3xl p-6"><Loading /></div>;
  const user = me.data.user;
  const inside = (page: React.ReactNode) => !user ? <Navigate to="/dang-nhap" replace /> : !user.onboarded ? <Navigate to="/xep-lich" replace /> : <Shell><Suspense fallback={<Loading />}>{page}</Suspense></Shell>;
  return (
    <Routes>
      <Route path="/" element={inside(<Today />)} /><Route path="/tuan/:on?" element={inside(<WeekPage />)} /><Route path="/tien-do" element={inside(<ProgressPage />)} />
      <Route path="/muc-tieu/:id?" element={inside(<Subjects />)} /><Route path="/cai-dat" element={inside(<Settings />)} />
      <Route path="/xep-lich" element={<Planner key={user?.onboarded && !user.demo ? "edit" : "new"} />} />
      <Route path="/dang-nhap/:mode?" element={<SignIn />} /><Route path="/quen-mat-khau" element={<Forgot />} /><Route path="/dat-lai/:token" element={<Reset />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
watchTheme();
createRoot(document.getElementById("root")!).render(
  <StrictMode><QueryClientProvider client={client}><HashRouter><Pages /></HashRouter><Toaster position="bottom-center" offset={24} mobileOffset={84} toastOptions={{ style: { background: "var(--brand)", color: "var(--on-brand)", border: 0, borderRadius: 10, fontFamily: "var(--font-sans)", fontSize: 15 } }} /></QueryClientProvider></StrictMode>,
);
if ("serviceWorker" in navigator && import.meta.env.PROD) void navigator.serviceWorker.register("/sw.js");
