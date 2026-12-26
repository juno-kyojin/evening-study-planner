import { Privacy } from "./Legal";
import { Landing } from "./Site";

export const PAGES = {
  "/": { file: "index.html", view: Landing, title: "Mỗi Tối: lịch học buổi tối cho người đi làm", about: "Khai giờ rảnh và những môn đang học. Mỗi Tối xếp sẵn ngày nào học môn nào, nhắc bù đúng một buổi khi lỡ, và báo khi nào đủ sức đi thi." },
  "/rieng-tu": { file: "rieng-tu.html", view: Privacy, title: "Riêng tư | Mỗi Tối", about: "Mỗi Tối giữ dữ liệu gì và bạn xoá thế nào." },
} as const;
