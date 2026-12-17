import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 편집기를 혼자 띄워 보는 놀이터 (npm run dev)
export default defineConfig({
  root: "playground",
  plugins: [react()],
  css: { preprocessorOptions: { scss: { api: "modern" } } },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    rollupOptions: {
      // 편집기 본체의 "use client"(Next.js용) 지시문은 Vite에서 쓰지 않으므로 경고를 숨긴다
      onwarn(warning, warn) {
        if (warning.code === "MODULE_LEVEL_DIRECTIVE" && warning.message.includes("use client")) return;
        warn(warning);
      },
    },
  },
});
