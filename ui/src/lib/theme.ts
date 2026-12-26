export type Theme = "auto" | "light" | "dark";
const system = () => matchMedia("(prefers-color-scheme: dark)");
export const getTheme = () => (localStorage.getItem("theme") as Theme | null) ?? "auto";
export function applyTheme() {
  const t = getTheme();
  document.documentElement.dataset.theme = t === "auto" ? (system().matches ? "dark" : "light") : t;
}
export function setTheme(t: Theme) {
  if (t === "auto") localStorage.removeItem("theme"); else localStorage.setItem("theme", t);
  applyTheme();
}
export function watchTheme() { applyTheme(); system().addEventListener("change", applyTheme); }
