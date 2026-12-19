import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { WEB_CONTENT_SECURITY_POLICY, WEB_REFERRER_POLICY } from "./web/csp.mjs";

// 웹판 빌드 (npm run web, npm run web:build). Docker로 올린다 (web/README.md).
//
// 데스크톱 앱의 화면(desktop/renderer)을 그대로 쓴다. Electron 메인 프로세스가 하던 일(탭·파일 읽고 쓰기)은
// web/src/shell이 브라우저에서 하고, 메인 프로세스의 파일 모듈(desktop/main/*.cjs)은 고치지 않고
// node:fs·node:path를 브라우저용(web/src/node)으로 바꿔 끼워 그대로 쓴다.
const root = path.dirname(fileURLToPath(import.meta.url));
const webDir = path.join(root, "web");
const editorDir = path.join(root, "editor") + path.sep;
const rendererDir = path.join(root, "desktop/renderer") + path.sep;
const mainDir = path.join(root, "desktop/main") + path.sep;
const normalize = (file) => {
  const normalized = path.normalize(file.split("?")[0]);
  return process.platform === "win32" ? normalized.toLowerCase() : normalized;
};

// 편집기 본체의 host.js 두 파일은 데스크톱과 같은 것을 쓰고, 화면 파일 몇 개만 웹용으로 바꿔 끼운다. 본체·데스크톱 화면은 고치지 않는다.
const REPLACEMENTS = new Map([
  [normalize(path.join(root, "editor/lib/host.js")), path.join(root, "desktop/renderer/host/libHost.js")],
  [normalize(path.join(root, "editor/components/host.js")), path.join(root, "desktop/renderer/host/componentsHost.js")],
  // 이미지·링크 주소: wenote-asset:// 대신 서비스 워커가 읽어 주는 주소
  [normalize(path.join(root, "desktop/renderer/assetPaths.js")), path.join(webDir, "src/renderer/assetPaths.js")],
  // 단축키 목록: 브라우저가 먼저 가져가는 키(Ctrl+N·W·Tab·1~3)를 웹판 키로
  [normalize(path.join(root, "desktop/renderer/ShortcutsDialog.jsx")), path.join(webDir, "src/renderer/ShortcutsDialog.jsx")],
]);
const isReplaceable = (importer) => {
  const from = normalize(importer);
  return from.startsWith(normalize(editorDir)) || from.startsWith(normalize(rendererDir));
};
const webReplacements = {
  name: "wenote-web-replacements",
  enforce: "pre",
  async resolveId(source, importer, options) {
    if (!importer || !isReplaceable(importer) || !/(host|assetPaths|ShortcutsDialog)(\.jsx?)?$/.test(source)) return null;
    const resolved = await this.resolve(source, importer, { ...options, skipSelf: true });
    const replacement = resolved && REPLACEMENTS.get(normalize(resolved.id));
    // 바꿔 끼운 파일이 다시 원래 이름을 부르면(componentsHost.js → editor/components/host.js) 원래 파일을 준다
    if (!replacement || normalize(replacement) === normalize(importer)) return null;
    return replacement;
  },
};

// desktop/main/*.cjs (CommonJS)를 ES 모듈로 바꿔 브라우저에서 읽는다.
// require("x")는 맨 위 import로, module.exports는 기본 내보내기로 바꾼다. Buffer·process는 브라우저용을 넣는다.
const CJS_PREFIX = "\0wenote-cjs:";
const NODE_SHIMS = {
  "node:fs": "web/src/node/fs.js",
  "node:path": "web/src/node/path.js",
  "node:crypto": "web/src/node/crypto.js",
  "node:child_process": "web/src/node/child_process.js",
  "node:os": "web/src/node/os.js",
  "node:url": "web/src/node/url.js",
  electron: "web/src/node/electron.js",
};
const shimPath = (name) => path.join(root, NODE_SHIMS[name]).replace(/\\/g, "/");
const mainCommonJs = {
  name: "wenote-main-commonjs",
  enforce: "pre",
  async resolveId(source, importer) {
    if (NODE_SHIMS[source] && importer && (importer.startsWith(CJS_PREFIX) || normalize(importer).startsWith(normalize(webDir)))) {
      return shimPath(source);
    }
    if (!source.endsWith(".cjs")) return null;
    const base = importer?.startsWith(CJS_PREFIX) ? importer.slice(CJS_PREFIX.length) : importer;
    if (!base) return null;
    const file = path.resolve(path.dirname(base), source);
    return normalize(file).startsWith(normalize(mainDir)) ? CJS_PREFIX + file : null;
  },
  load(id) {
    if (!id.startsWith(CJS_PREFIX)) return null;
    const file = id.slice(CJS_PREFIX.length);
    const code = fs.readFileSync(file, "utf8");
    this.addWatchFile(file);
    const requires = [...new Set([...code.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)].map((match) => match[1]))];
    const imports = requires.map((name, index) => `import * as __require${index} from ${JSON.stringify(name)};`);
    const table = requires.map((name, index) => `${JSON.stringify(name)}: __require${index}`).join(", ");
    const globals = [
      /\bBuffer\b/.test(code) && `import { Buffer } from ${JSON.stringify(path.join(root, "web/src/node/buffer.js").replace(/\\/g, "/"))};`,
      /\bprocess\./.test(code) && `import process from ${JSON.stringify(path.join(root, "web/src/node/process.js").replace(/\\/g, "/"))};`,
    ].filter(Boolean);
    return [
      ...imports,
      ...globals,
      `const __modules = { ${table} };`,
      "const require = (name) => { const found = __modules[name]; return found && found.default !== undefined ? found.default : found; };",
      "const module = { exports: {} };",
      "let exports = module.exports;",
      code,
      "export default module.exports;",
    ].join("\n");
  },
};

// 처음 받는 문서(사용 안내)와 그 그림, 라이선스를 웹판에 함께 넣는다 (web/src/shell/main.js가 읽는다)
const BUNDLED = [
  ["guide.md", "desktop/guide.md"],
  ["LICENSE.txt", "LICENSE"],
  ["THIRD-PARTY-NOTICES.txt", "THIRD-PARTY-NOTICES.txt"],
];
const SAMPLE_IMAGES = path.join(root, "desktop/samples/images");
const sampleImages = () => (fs.existsSync(SAMPLE_IMAGES) ? fs.readdirSync(SAMPLE_IMAGES).filter((name) => !name.startsWith(".")) : []);
const bundledFiles = {
  name: "wenote-web-bundled",
  configureServer(server) {
    server.middlewares.use((request, response, next) => {
      const url = decodeURIComponent((request.url || "").split("?")[0]);
      if (url === "/bundled/images.json") {
        response.setHeader("Content-Type", "application/json");
        response.end(JSON.stringify(sampleImages()));
        return undefined;
      }
      const found = BUNDLED.find(([name]) => url === `/bundled/${name}`);
      const image = /^\/bundled\/images\/([^/]+)$/.exec(url);
      const file = found ? path.join(root, found[1]) : image ? path.join(SAMPLE_IMAGES, image[1]) : null;
      if (!file || !fs.existsSync(file)) return next();
      response.setHeader("Cache-Control", "no-store");
      fs.createReadStream(file).pipe(response);
    });
  },
  generateBundle() {
    for (const [name, source] of BUNDLED) {
      const file = path.join(root, source);
      if (fs.existsSync(file)) this.emitFile({ type: "asset", fileName: `bundled/${name}`, source: fs.readFileSync(file) });
    }
    const names = sampleImages();
    for (const name of names) {
      this.emitFile({ type: "asset", fileName: `bundled/images/${name}`, source: fs.readFileSync(path.join(SAMPLE_IMAGES, name)) });
    }
    this.emitFile({ type: "asset", fileName: "bundled/images.json", source: JSON.stringify(names) });
  },
};

// 화면 파일마다 보안 정책과 Referer 정책을 넣는다 (web/csp.mjs, nginx.conf도 같은 값). 개발 서버(HMR)는 인라인 스크립트를 쓰므로 빌드에만.
const contentSecurityPolicy = {
  name: "wenote-web-csp",
  apply: "build",
  transformIndexHtml: () => [
    { tag: "meta", attrs: { "http-equiv": "Content-Security-Policy", content: WEB_CONTENT_SECURITY_POLICY }, injectTo: "head-prepend" },
    { tag: "meta", attrs: { name: "referrer", content: WEB_REFERRER_POLICY }, injectTo: "head-prepend" },
  ],
};

export default defineConfig({
  root: "web",
  base: "/",
  publicDir: "public",
  plugins: [webReplacements, mainCommonJs, bundledFiles, contentSecurityPolicy, react()],
  css: { preprocessorOptions: { scss: { api: "modern" } } },
  server: { port: 5175, strictPort: false, fs: { allow: [root] } },
  build: {
    outDir: "../dist-web",
    emptyOutDir: true,
    // File System Access API를 쓰는 Chrome·Edge가 대상이다
    target: "chrome110",
    chunkSizeWarningLimit: 4000,
    rollupOptions: {
      // 바깥 틀(index.html), 문서 화면(doc.html), 탭 줄(tabs.html), 사이드바(sidebar.html)
      input: {
        index: path.join(webDir, "index.html"),
        doc: path.join(webDir, "doc.html"),
        tabs: path.join(webDir, "tabs.html"),
        sidebar: path.join(webDir, "sidebar.html"),
      },
      onwarn(warning, warn) {
        if (warning.code === "MODULE_LEVEL_DIRECTIVE" && warning.message.includes("use client")) return;
        warn(warning);
      },
    },
  },
});
