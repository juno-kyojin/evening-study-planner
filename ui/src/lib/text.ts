/** Tách danh sách dán vào thành từng dòng, bỏ dòng trống và dấu đầu dòng. */
export const lines = (text: string) => text.split(/\r?\n/).map((x) => x.replace(/^\s*[-*•]\s+/, "").trim()).filter(Boolean);
