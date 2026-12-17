import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// 데스크톱 앱 화면 빌드 (npm run desktop, npm run desktop:build)
const root = path.dirname(fileURLToPath(import.meta.url));
const editorDir = path.join(root, "editor") + path.sep;
const normalize = (file) => {
  const normalized = path.normalize(file.split("?")[0]);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
};

// 편집기 본체가 부르는 host.js 두 파일을 데스크톱용으로 바꿔 끼운다. 본체는 고치지 않는다.
const HOST_REPLACEMENTS = new Map([
  [normalize(path.join(root, "editor/lib/host.js")), path.join(root, "desktop/renderer/host/libHost.js")],
  [normalize(path.join(root, "editor/components/host.js")), path.join(root, "desktop/renderer/host/componentsHost.js")],
]);
const desktopHost = {
  name: "wenote-desktop-host",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (!importer || !/(^|\/)host(\.js)?$/.test(source) || !normalize(importer).startsWith(normalize(editorDir))) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    return (resolved && HOST_REPLACEMENTS.get(normalize(resolved.id))) || null;
  },
};

// 앱 화면은 앱 안의 파일만 읽는다. 개발 서버(HMR)는 인라인 스크립트를 쓰므로 빌드에만 넣는다.
const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  // HTML 문서("문서 모양 그대로")는 문서 옆 CSS·글꼴과 인터넷 글꼴(있으면)을 읽는다. 스크립트는 앱 것만 돈다.
  "style-src 'self' 'unsafe-inline' wenote-asset: https:",
  "img-src 'self' data: blob: wenote-asset: https: http:",
  "font-src 'self' data: wenote-asset: https:",
  "connect-src 'self'",
  "object-src 'none'",
  // HTML 문서 편집 화면은 <base>로 문서 폴더(wenote-asset:)를 가리킨다
  "base-uri 'self' wenote-asset:",
  "form-action 'none'",
].join("; ");
const contentSecurityPolicy = {
  name: "wenote-csp",
  apply: "build",
  transformIndexHtml: () => [
    { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: CONTENT_SECURITY_POLICY }, injectTo: "head-prepend" },
  ],
};

export default defineConfig({
  root: "desktop/renderer",
  base: "./",
  plugins: [desktopHost, contentSecurityPolicy, react()],
  css: { preprocessorOptions: { scss: { api: "modern" } } },
  server: { port: 5174, strictPort: false },
  build: {
    outDir: "../../dist-desktop",
    emptyOutDir: true,
    // Electron(Chromium) 한 가지에서만 돈다
    target: "chrome120",
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      // 문서 화면(index.html), 창 위쪽 탭 줄(tabs.html), 창 왼쪽 사이드바(sidebar.html)
      input: {
        index: path.join(root, "desktop/renderer/index.html"),
        tabs: path.join(root, "desktop/renderer/tabs.html"),
        sidebar: path.join(root, "desktop/renderer/sidebar.html"),
      },
      onwarn(warning, warn) {
        if (warning.code === "MODULE_LEVEL_DIRECTIVE" && warning.message.includes("use client")) return;
        warn(warning);
      },
    },
  },
});
