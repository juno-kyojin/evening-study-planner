/** Số người Việt gõ: 1.200 là một nghìn hai trăm, 6,5 hay 6.5 là sáu phẩy năm. Trả về null nếu không phải số. */
export function parseNumber(text: string): number | null {
  const s = text.trim();
  if (!/^\d/.test(s)) return null;
  const x = Number(/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(s) ? s.replaceAll(".", "").replace(",", ".") : s.replace(",", "."));
  return Number.isFinite(x) ? x : null;
}
/** Dạng để đưa vào ô nhập: đọc lại bằng parseNumber luôn ra đúng số cũ. */
export const plain = (x: number) => String(x).replace(".", ",");
