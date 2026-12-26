// Ghi sẵn nội dung các trang công khai vào HTML, để mở nhanh và máy tìm kiếm đọc được.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { pages } from "./.ssr/prerender.js";

const out = "../moi_toi/web/", template = readFileSync(out + "index.html", "utf8");
const esc = (s) => s.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
for (const p of pages) {
  const head = `<title>${esc(p.title)}</title><meta name="description" content="${esc(p.about)}"><meta property="og:title" content="${esc(p.title)}"><meta property="og:description" content="${esc(p.about)}">`;
  writeFileSync(out + p.file, template.replace("<!--head-->", () => head).replace("<!--app-->", () => p.html));
}
rmSync(".ssr", { recursive: true });
console.log("Đã ghi sẵn:", pages.map((p) => p.file).join(", "));
