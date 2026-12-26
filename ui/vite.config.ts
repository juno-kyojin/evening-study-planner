import { fileURLToPath } from "node:url";
import tailwind from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

const api = { target: "http://127.0.0.1:8600", changeOrigin: false };

export default defineConfig(({ isSsrBuild }) => ({
  // Máy chủ Python phục vụ thư mục moi_toi/web tại /static.
  base: "/static/",
  plugins: [react(), tailwind()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  publicDir: isSsrBuild ? false : "public",
  build: {
    outDir: "../moi_toi/web",
    emptyOutDir: true,
    chunkSizeWarningLimit: 800,
    assetsInlineLimit: 0, // CSP không cho phông chữ dạng data:
    rollupOptions: isSsrBuild ? {} : { input: ["index.html", "app.html"] },
  },
  server: { proxy: { "/api": api, "/cal": api } },
  test: { include: ["src/**/*.test.ts"] },
}));
