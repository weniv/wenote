// 웹판 사생활 검사: 문서 내용·파일 이름이 어떤 형태로도 서버(이 사이트·다른 사이트)로 가지 않는지 본다.
//
// Chromium·Firefox·WebKit에서 폴더·파일 열기 → 글 입력 → 붙여넣기(글·그림) → 저장 → 미리보기 → HTML 내보내기 →
// 인쇄(PDF) → HTML 문서 열기를 하면서 브라우저가 낸 모든 요청과, 미리보기 서버에 실제로 닿은 모든 요청을 적는다.
// 그리고 다음을 단언한다.
// - 이 사이트로 가는 요청은 화면 파일을 받는 GET뿐이다 (/, *.html, /sw.js, /assets/…, /bundled/…). 본문·쿼리가 없다.
// - 다른 사이트로 가는 요청은 접속 통계 POST(본문이 {"url": 사이트 주소 + 경로}뿐)와, 문서가 직접 가리키는
//   인터넷 그림(사용자가 넣은 주소) GET뿐이다. 인터넷 그림 요청에는 Referer가 없다.
// - 어떤 요청의 주소·헤더·본문에도 문서 글자·파일 이름·폴더 이름이 없다.
// 실행: npm run web:build && npm run web:privacy (WENOTE_PRIVACY_PORT로 포트를 정할 수 있다)
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { preview } from "vite";
import { chromium, firefox, webkit } from "playwright";
import { ANALYTICS_ORIGIN } from "../web/csp.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const PORT = Number(process.env.WENOTE_PRIVACY_PORT) || 5158;
const BASE = (process.env.WEB_PRIVACY_BASE || "").replace(/\/+$/, "");
// 이 사이트가 localhost가 아니어야 접속 통계를 보낸다 (analytics.js). 가짜 이름을 127.0.0.1로 잇는다.
const HOST = "wenote.privacy.test";

// 문서 글자·이름에 넣어 두는 표식. 요청 어디에서든 보이면 샌 것이다.
const SECRET = "기밀본문QX7";
const TYPED = "입력비밀MN5";
const PASTED = "붙임비밀RW2";
const FILE = "기밀문서ZK9";
const FOLDER = "기밀폴더PL3";
const IMAGE = "기밀그림HT4";
const MARKERS = [SECRET, TYPED, PASTED, FILE, FOLDER, IMAGE];
// 문서가 직접 가리키는 인터넷 그림 (사용자가 넣은 주소라 막지 않는다. 테스트에서는 바깥으로 나가지 않고 여기서 답한다)
const REMOTE_IMAGE = "https://images.example.invalid/remote-photo.png";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");

const MARKDOWN = `# 보고서 ${SECRET}\n\n본문 ${SECRET} 입니다. [하위 문서](하위-${FILE}.md)\n\n![로컬 그림](images/${IMAGE}.png)\n\n![인터넷 그림](${REMOTE_IMAGE})\n\n| 구분 | 내용 |\n|---|---|\n| 비밀 | ${SECRET} |\n`;
const HTML = `<!doctype html>\n<html lang="ko">\n<head>\n<meta charset="utf-8">\n<title>${SECRET}</title>\n<link rel="stylesheet" href="${IMAGE}.css">\n<style>@media print { body { color: #000; } } h1 { color: #333; }</style>\n</head>\n<body>\n<h1>보고 ${SECRET}</h1>\n<p>본문 ${SECRET}</p>\n<p><img src="images/${IMAGE}.png" alt="${IMAGE}"></p>\n<p><img src="${REMOTE_IMAGE}" alt="인터넷"></p>\n</body>\n</html>\n`;

// 표식이 그대로, 또는 주소 인코딩·JSON 이스케이프 꼴로 들어 있는지
const leaks = (text) => {
  if (!text) return [];
  const forms = (marker) => [marker, encodeURIComponent(marker), JSON.stringify(marker).slice(1, -1), encodeURIComponent(marker).toLowerCase()];
  let decoded = text;
  try {
    decoded = decodeURIComponent(text);
  } catch {
    // 그대로 본다
  }
  return MARKERS.filter((marker) => forms(marker).some((form) => text.includes(form) || decoded.includes(form)));
};

// 화면 파일 (vite 빌드 결과)
const STATIC_PATH = /^\/(?:|index\.html|doc\.html|tabs\.html|sidebar\.html|sw\.js|favicon\.svg|assets\/[\w.-]+|bundled\/[^/?#]+|bundled\/images\/[^/?#]+)$/;

const temp = fs.mkdtempSync(path.join(os.tmpdir(), "wenote-privacy-"));
const folder = path.join(temp, FOLDER);
fs.mkdirSync(path.join(folder, "images"), { recursive: true });
fs.writeFileSync(path.join(folder, `${FILE}.md`), MARKDOWN);
fs.writeFileSync(path.join(folder, `${FILE}-보고.html`), HTML);
fs.writeFileSync(path.join(folder, "images", `${IMAGE}.png`), PNG);
fs.writeFileSync(path.join(folder, `${IMAGE}.css`), "p { color: #222; }\n");

const serverLog = [];
const server = await preview({
  configFile: path.join(root, "vite.web.config.js"),
  preview: { host: "127.0.0.1", port: PORT, strictPort: true, open: false, allowedHosts: [HOST] },
  plugins: [
    {
      name: "wenote-privacy-log",
      // 미리보기 서버에 실제로 닿은 요청 (트래픽을 떠 보는 자리)
      configurePreviewServer(previewServer) {
        previewServer.middlewares.use((request, _response, next) => {
          const entry = { method: request.method, url: request.url, headers: request.headers, body: "" };
          serverLog.push(entry);
          request.on("data", (chunk) => {
            entry.body += chunk;
          });
          next();
        });
      },
    },
  ],
});

const problems = [];
const report = { requests: 0, server: 0, analytics: 0, remoteImages: 0, cspBlocked: [] };

const run = async (kind, engine) => {
  const fakeHost = kind !== "webkit";
  const origin = BASE || (fakeHost ? `http://${HOST}:${PORT}` : `http://127.0.0.1:${PORT}`);
  const launchOptions =
    kind === "chromium"
      ? // 가짜 이름을 안전한 출처로 보게 하는 설정은 headless shell이 아닌 Chromium에서만 듣는다
        { channel: "chromium", args: [`--host-resolver-rules=MAP ${HOST} 127.0.0.1`, `--unsafely-treat-insecure-origin-as-secure=${origin}`] }
      : kind === "firefox"
        ? { firefoxUserPrefs: { "network.dns.localDomains": HOST, "dom.securecontext.allowlist": HOST, "security.mixed_content.upgrade_display_content": false } }
        : {};
  const browser = await engine.launch(launchOptions);
  const context = await browser.newContext({ acceptDownloads: true, viewport: { width: 1400, height: 1000 } });
  const seen = [];
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = request.url();
    const entry = { kind, method: request.method(), url, headers: await request.allHeaders(), body: request.postData() || "", type: request.resourceType() };
    seen.push(entry);
    if (url.startsWith(`${origin}/`)) return route.continue();
    if (url.startsWith(`${ANALYTICS_ORIGIN}/`)) {
      const cors = { "access-control-allow-origin": origin, "access-control-allow-headers": "content-type, session-id", "access-control-allow-methods": "POST" };
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      return route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: '{"session_id":"privacy-test"}' });
    }
    if (url === REMOTE_IMAGE) return route.fulfill({ status: 200, contentType: "image/png", body: PNG });
    return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    const text = message.text();
    if (text.startsWith("[privacy-csp]")) report.cspBlocked.push(`${kind}: ${text.slice(14)}`);
  });
  const chromiumFolder = kind === "chromium";
  await page.addInitScript(
    ({ chromiumFolder, files }) => {
      document.addEventListener("securitypolicyviolation", (event) => console.log(`[privacy-csp] ${event.violatedDirective} ${event.blockedURI}`));
      if (window.top !== window) return;
      // 인쇄 창은 열지 않고, 인쇄할 화면(iframe)이 다 그려질 때까지는 둔다
      const descriptor = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "srcdoc");
      Object.defineProperty(HTMLIFrameElement.prototype, "srcdoc", {
        set(value) {
          if (this.classList.contains("print-frame")) {
            window.__printed = (window.__printed || 0) + 1;
            this.addEventListener("load", () => {
              try {
                this.contentWindow.print = () => {
                  window.__printCalled = true;
                  const printWindow = this.contentWindow;
                  setTimeout(() => printWindow.dispatchEvent(new Event("afterprint")), 0);
                };
              } catch {
                // 그대로 둔다
              }
            }, { once: true });
          }
          descriptor.set.call(this, value);
        },
        get() {
          return descriptor.get.call(this);
        },
      });
      if (!chromiumFolder) {
        // Firefox·Safari처럼 폴더를 열 수 없는 브라우저 (내려받기로 저장)
        delete window.showOpenFilePicker;
        delete window.showSaveFilePicker;
        delete window.showDirectoryPicker;
        return;
      }
      // Chrome의 폴더 열기: 시험에서는 고르는 창 대신 브라우저 안 저장소(OPFS)의 폴더를 준다. 읽고 쓰는 길은 실제와 같다.
      const folderHandle = async () => {
        const opfs = await navigator.storage.getDirectory();
        const dir = await opfs.getDirectoryHandle(files.folder, { create: true });
        if (!window.__privacyFilled) {
          window.__privacyFilled = true;
          const write = async (handle, data) => {
            const writable = await handle.createWritable();
            await writable.write(data);
            await writable.close();
          };
          for (const [name, data] of files.entries) {
            const parts = name.split("/");
            let target = dir;
            for (const part of parts.slice(0, -1)) target = await target.getDirectoryHandle(part, { create: true });
            await write(await target.getFileHandle(parts.at(-1), { create: true }), typeof data === "string" ? data : new Uint8Array(data));
          }
        }
        return dir;
      };
      window.showDirectoryPicker = async () => folderHandle();
      window.showOpenFilePicker = async () => [await (await folderHandle()).getFileHandle(`${files.file}.md`)];
      window.showSaveFilePicker = async ({ suggestedName } = {}) => {
        const opfs = await navigator.storage.getDirectory();
        const exports = await opfs.getDirectoryHandle("privacy-exports", { create: true });
        return exports.getFileHandle(suggestedName || "export.html", { create: true });
      };
    },
    {
      chromiumFolder,
      files: {
        folder: FOLDER,
        file: FILE,
        entries: [
          [`${FILE}.md`, MARKDOWN],
          [`${FILE}-보고.html`, HTML],
          [`images/${IMAGE}.png`, [...PNG]],
          [`${IMAGE}.css`, "p { color: #222; }\n"],
        ],
      },
    }
  );
  const mod = process.platform === "darwin" ? "Meta" : "Control";
  const activeFrame = async () => (await page.locator("iframe.doc-frame.is-active").elementHandle()).contentFrame();
  const menu = async (top, item, sub) => {
    await page.getByRole("button", { name: top, exact: true }).click();
    if (sub) await page.getByText(sub, { exact: true }).hover();
    await page.getByText(item, { exact: true }).click();
  };
  const settle = (ms = 1200) => page.waitForTimeout(ms);
  try {
    await page.goto(`${origin}/`);
    await page.getByRole("button", { name: "파일", exact: true }).waitFor();
    await settle();

    // 1. 열기
    if (chromiumFolder) {
      await menu("파일", "폴더 열기…");
      const sidebar = page.frameLocator("iframe.sidebar-frame");
      await sidebar.getByText(`${FILE}.md`).first().click();
    } else {
      const chooser = page.waitForEvent("filechooser");
      await menu("파일", "열기…");
      await (await chooser).setFiles(path.join(folder, `${FILE}.md`));
    }
    await page.waitForFunction((name) => document.title.includes(name), FILE);
    let frame = await activeFrame();
    await frame.locator(".ProseMirror").waitFor();
    await settle();
    // 폴더로 연 문서의 옆 그림은 서비스 워커가 브라우저 안에서 보여 준다 (막은 것이 아니다)
    if (chromiumFolder) {
      await frame.waitForFunction(() => [...document.querySelectorAll(".ProseMirror img")].some((image) => image.src.includes("/__wenote/") && image.naturalWidth > 0), null, { timeout: 15000 });
    }

    // 2. 입력
    await frame.locator(".ProseMirror").focus();
    await page.keyboard.press(`${mod}+End`);
    await page.keyboard.insertText(` ${TYPED}`);

    // 3. 붙여넣기: 마크다운 글과 그림 파일
    await frame.evaluate(
      ({ pasted, image, png }) => {
        const editor = document.querySelector(".ProseMirror");
        const paste = (data) => {
          const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true });
          editor.dispatchEvent(event);
        };
        const text = new DataTransfer();
        text.setData("text/plain", `- ${pasted} 목록\n- 둘째`);
        text.setData("text/html", `<ul><li>${pasted} 목록</li><li>둘째</li></ul>`);
        paste(text);
        const picture = new DataTransfer();
        picture.items.add(new File([new Uint8Array(png)], `${image}-붙임.png`, { type: "image/png" }));
        paste(picture);
      },
      { pasted: PASTED, image: IMAGE, png: [...PNG] }
    );
    await settle();

    // 4. 저장
    const download = chromiumFolder ? null : page.waitForEvent("download");
    await page.keyboard.press(`${mod}+s`);
    if (download) await (await download).saveAs(path.join(temp, `${kind}-saved.md`));
    await settle();

    // 5. 미리보기 → 편집
    await page.keyboard.press(`${mod}+3`);
    await settle(1500);
    await page.keyboard.press(`${mod}+1`);
    await settle();

    // 6. HTML 내보내기
    const exported = chromiumFolder ? null : page.waitForEvent("download");
    await menu("파일", "HTML (파일 하나로)…", "내보내기");
    if (exported) await (await exported).saveAs(path.join(temp, `${kind}-export.html`));
    await settle();

    // 7. 인쇄 (PDF)
    await page.keyboard.press(`${mod}+p`);
    await page.waitForFunction(() => window.__printed > 0, null, { timeout: 30000 });
    await settle(3500);

    // 8. HTML 문서 (문서 모양 그대로)
    if (chromiumFolder) {
      await page.frameLocator("iframe.sidebar-frame").getByText(`${FILE}-보고.html`).first().click();
    } else {
      const chooser = page.waitForEvent("filechooser");
      await menu("파일", "열기…");
      await (await chooser).setFiles(path.join(folder, `${FILE}-보고.html`));
    }
    await page.waitForFunction((name) => document.title.includes(name), `${FILE}-보고`);
    frame = await activeFrame();
    await frame.locator("iframe").first().waitFor();
    await settle(2500);
    // 문서 모양 그대로 고치고 저장
    const inner = await (await frame.locator("iframe").first().elementHandle()).contentFrame();
    if (chromiumFolder) await inner.waitForFunction(() => [...document.images].some((image) => image.getAttribute("src").startsWith("images/") && image.naturalWidth > 0), null, { timeout: 15000 });
    await inner.locator("h1").click();
    await page.keyboard.press("End");
    await page.keyboard.insertText(` ${TYPED}`);
    const htmlDownload = chromiumFolder ? null : page.waitForEvent("download");
    await menu("파일", "저장");
    if (htmlDownload) await (await htmlDownload).saveAs(path.join(temp, `${kind}-saved.html`));
    await settle(1500);
  } finally {
    await context.close();
    await browser.close();
  }
  if (errors.length) problems.push(`${kind}: 화면 오류 ${errors.join(" / ")}`);

  // ── 단언 ──
  report.requests += seen.length;
  for (const entry of seen) {
    const where = `${kind} ${entry.method} ${entry.url}`;
    const found = [...leaks(entry.url), ...leaks(JSON.stringify(entry.headers)), ...leaks(entry.body)];
    if (found.length) problems.push(`${where}: 문서 내용·이름이 요청에 있다 (${[...new Set(found)].join(", ")})`);
    if (entry.url.startsWith(`${origin}/`)) {
      const url = new URL(entry.url);
      if (!["GET", "HEAD"].includes(entry.method)) problems.push(`${where}: 이 사이트에 GET이 아닌 요청`);
      else if (url.search) problems.push(`${where}: 이 사이트 요청에 쿼리가 있다`);
      else if (!STATIC_PATH.test(url.pathname)) problems.push(`${where}: 화면 파일이 아닌 주소`);
      if (entry.body) problems.push(`${where}: 이 사이트 요청에 본문이 있다`);
    } else if (entry.url.startsWith(`${ANALYTICS_ORIGIN}/`)) {
      if (entry.method === "OPTIONS") continue;
      report.analytics += 1;
      let body = null;
      try {
        body = JSON.parse(entry.body);
      } catch {
        // 아래에서 알린다
      }
      if (entry.method !== "POST" || !body || JSON.stringify(Object.keys(body)) !== '["url"]' || body.url !== `${origin}/`) {
        problems.push(`${where}: 접속 통계 본문이 페이지 주소만이 아니다: ${entry.body}`);
      }
    } else if (entry.url === REMOTE_IMAGE) {
      report.remoteImages += 1;
      if (entry.method !== "GET") problems.push(`${where}: 인터넷 그림 요청이 GET이 아니다`);
      if (entry.headers.referer) problems.push(`${where}: 인터넷 그림 요청에 Referer(${entry.headers.referer})가 있다`);
    } else {
      problems.push(`${where}: 예상하지 않은 바깥 요청`);
    }
  }
  if (kind === "chromium" && !report.analytics) problems.push("chromium: 접속 통계 요청을 보지 못했다 (검사가 제대로 돌지 않았다)");
};

try {
  for (const [kind, engine] of Object.entries({ chromium, firefox, webkit })) {
    await run(kind, engine);
    console.log(`checked ${kind}`);
  }
  // 서버에 실제로 닿은 요청: 화면 파일 GET뿐, 문서 내용·이름 없음
  report.server = serverLog.length;
  for (const entry of serverLog) {
    const where = `server ${entry.method} ${entry.url}`;
    const pathname = (entry.url || "").split("?")[0];
    if (!["GET", "HEAD"].includes(entry.method) || !STATIC_PATH.test(pathname) || (entry.url || "").includes("?")) problems.push(`${where}: 화면 파일 GET이 아닌 요청이 서버에 닿았다`);
    const found = [...leaks(entry.url), ...leaks(JSON.stringify(entry.headers)), ...leaks(entry.body)];
    if (found.length) problems.push(`${where}: 문서 내용·이름이 서버에 닿았다 (${[...new Set(found)].join(", ")})`);
  }
  // 내려받은 파일에는 고친 내용이 들어 있어야 한다 (검사가 실제로 편집·저장을 했는지)
  for (const kind of ["firefox", "webkit"]) {
    const saved = path.join(temp, `${kind}-saved.md`);
    assert.ok(fs.existsSync(saved) && fs.readFileSync(saved, "utf8").includes(TYPED), `${kind}: 저장한 문서에 입력한 글이 있다`);
  }
  console.log(
    `requests ${report.requests}, reached server ${report.server}, analytics ${report.analytics}, remote images ${report.remoteImages}` +
      (report.cspBlocked.length ? `\nCSP가 막은 것 (서버로 가지 않음): ${[...new Set(report.cspBlocked)].join(" | ")}` : "")
  );
  assert.deepEqual(problems, [], problems.join("\n"));
  console.log("PASS web privacy: 문서 내용·파일 이름이 어떤 요청에도 없다");
} finally {
  await server.close();
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
}
