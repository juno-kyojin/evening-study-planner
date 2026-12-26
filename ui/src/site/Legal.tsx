import { type ReactNode, useEffect, useState } from "react";
import { get } from "@/lib/api";
import type { Info } from "@/lib/types";
import { Frame } from "./Site";

function Contact() {
  const [text, set] = useState("");
  useEffect(() => { get<Info>("/info").then((p) => set(p.contact || "Người vận hành chưa điền địa chỉ liên hệ."), () => {}); }, []);
  return <p>{text}</p>;
}
function Article({ title, parts }: { title: string; parts: [string, ReactNode][] }) {
  return <Frame><main id="chinh" className="mx-auto max-w-2xl px-4 pb-20 pt-8 sm:px-6"><h1 className="text-3xl font-semibold tracking-tight">{title}</h1><p className="mt-2 text-muted">Cập nhật ngày 26/12/2026</p>{parts.map(([h, body]) => <section key={h} className="mt-9"><h2 className="mb-2 text-lg font-semibold">{h}</h2>{typeof body === "string" ? <p>{body}</p> : body}</section>)}<section className="mt-9"><h2 className="mb-2 text-lg font-semibold">Liên hệ</h2><Contact /></section></main></Frame>;
}
export const Privacy = () => <Article title="Riêng tư" parts={[
  ["Chúng tôi giữ gì", <ul key="a" className="grid list-disc gap-2 pl-5"><li>Email, tên gọi và mật khẩu đã băm, nếu bạn tạo tài khoản.</li><li>Khung giờ rảnh, môn học, buổi học, ghi chú, điểm và ngày thi bạn nhập.</li></ul>],
  ["Dùng để làm gì", "Chỉ để xếp lịch và hiện tiến độ. Chúng tôi không bán dữ liệu, không gắn quảng cáo và không dùng công cụ theo dõi. Email đặt lại mật khẩu đi qua nhà cung cấp email, nếu người vận hành bật tính năng này."],
  ["Cookie", "Có một cookie để giữ đăng nhập. Đồng hồ học và màu giao diện được lưu ngay trên trình duyệt của bạn."],
  ["Lịch trên điện thoại", "Nếu bạn tạo địa chỉ lịch, ai có địa chỉ đó đều xem được giờ học và tên môn. Bạn đổi địa chỉ bất cứ lúc nào trong Cài đặt."],
  ["Tải về và xoá", "Trong Cài đặt, bạn tải được toàn bộ dữ liệu và xoá tài khoản. Dữ liệu bị xoá ngay khỏi hệ thống đang chạy, và mất khỏi bản sao lưu khi bản đó được thay."],
]} />;
