import { num } from "./date";
import type { GoalProgress, Progress } from "./types";

/** Câu kết luận về điểm thử, viết từ số liệu máy chủ trả về. */
export function verdict({ ready: r, target }: Pick<GoalProgress, "ready" | "target">): { title: string; text: string } | null {
  if (!r || target === null) return null;
  if (r.n === 0 || r.mean === null) return { title: "Chưa có điểm thử", text: "Ghi điểm đề đầu tiên để biết còn cách mục tiêu bao xa." };
  const from = r.n === 1 ? "đề vừa rồi" : `${r.n} đề gần nhất`, gap = target - r.mean;
  return {
    title: r.ready ? "Đủ sức đăng ký thi" : gap > 0 ? `Còn thiếu ${num(gap)}` : "Gần đủ, thêm một đề nữa",
    text: `Trung bình ${from} là ${num(r.mean)}. ${r.ready ? "Hai đề gần nhất đều đạt." : "Nên đăng ký khi hai đề liên tiếp đều đạt."}`,
  };
}
export function rhythm({ kept, due }: Progress["rhythm"]): string {
  if (due < 4) return "Học thêm vài buổi nữa để thấy nhịp của bạn.";
  const rate = kept / due;
  return rate >= 0.8 ? "Nhịp này đủ chắc để đi đường dài." : rate >= 0.5 ? "Lịch hơi dày. Thử bớt một buổi mỗi tuần." : "Lịch đang quá sức. Giảm số buổi rồi tăng lại sau.";
}
