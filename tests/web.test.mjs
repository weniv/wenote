// 웹판(web/)에서 브라우저 없이 검사할 수 있는 부분: node:path·Buffer 대용, 단축키, 이미지 주소, 폴더 손잡이 위의 파일 읽고 쓰기
import assert from "node:assert/strict";
import fs from "node:fs";
import nodePath from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createRequire } from "node:module";
import path from "../web/src/node/path.js";
import { Buffer as WebBuffer } from "../web/src/node/buffer.js";
import { matchShortcut } from "../web/src/shell/keys.js";
import { assetBaseUrl, assetUrlToPath, noFolderBaseUrl, restoreAssetUrls, toAssetUrl, toLinkUrl, ASSET_PATH } from "../web/src/renderer/assetPaths.js";
import { ANALYTICS_ORIGIN, WEB_CONTENT_SECURITY_POLICY } from "../web/csp.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

const require = createRequire(import.meta.url);

test("웹판 path: Node의 POSIX path와 같게 푼다", () => {
  const cases = [
    ["join", ["/노트", "하위", "../그림", "a.png"]],
    ["join", ["/a/", "/b"]],
    ["resolve", ["/노트/하위", "../a.md"]],
    ["resolve", ["/노트", "/다른/a.md"]],
    ["normalize", ["/a/./b/../c/"]],
    ["dirname", ["/노트/a.md"]],
    ["dirname", ["/a.md"]],
    ["basename", ["/노트/보고서.md", ".md"]],
    ["extname", ["/노트/보고서.tar.gz"]],
    ["extname", ["/노트/.hidden"]],
    ["relative", ["/노트/하위", "/노트/그림/a.png"]],
    ["relative", ["/노트", "/노트/하위/a.md"]],
    ["isAbsolute", ["노트/a.md"]],
  ];
  for (const [name, args] of cases) assert.equal(path[name](...args), nodePath.posix[name](...args), `${name}(${args.join(", ")})`);
  assert.equal(path.posix, path);
  assert.equal(path.sep, "/");
});

test("웹판 Buffer: 글자·base64·UTF-16 바꾸기가 Node와 같다", () => {
  const text = "안녕 wenote\r\n줄바꿈 ✓";
  assert.deepEqual([...WebBuffer.from(text)], [...Buffer.from(text)]);
  assert.deepEqual([...WebBuffer.from(text, "utf16le")], [...Buffer.from(text, "utf16le")]);
  assert.deepEqual([...WebBuffer.from(text, "utf16le").swap16()], [...Buffer.from(text, "utf16le").swap16()]);
  assert.equal(WebBuffer.from(text).toString("base64"), Buffer.from(text).toString("base64"));
  assert.equal(WebBuffer.from(Buffer.from(text).toString("base64"), "base64").toString(), text);
  // 다른 화면에서 온 바이트(Uint8Array)도 받는다
  assert.equal(WebBuffer.from(new Uint8Array([0xea, 0xb0, 0x80])).toString(), "가");
  assert.equal(WebBuffer.from(text).subarray(0, 3).toString(), "안");
});

test("웹판 단축키: 메뉴와 같은 명령, 브라우저가 가져가는 키는 Alt 조합", () => {
  const key = (code, mods = {}) => ({ code, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods });
  assert.equal(matchShortcut(key("KeyS", { ctrlKey: true }), false), "send:save");
  assert.equal(matchShortcut(key("KeyS", { ctrlKey: true, shiftKey: true }), false), "send:saveAs");
  assert.equal(matchShortcut(key("KeyS", { metaKey: true }), true), "send:save");
  assert.equal(matchShortcut(key("KeyS", { ctrlKey: true }), true), null);
  assert.equal(matchShortcut(key("Digit2", { ctrlKey: true }), false), "send:mode:markdown");
  assert.equal(matchShortcut(key("KeyO", { ctrlKey: true, shiftKey: true }), false), "send:view:outline");
  assert.equal(matchShortcut(key("Backslash", { ctrlKey: true }), false), "toggleSidebar");
  assert.equal(matchShortcut(key("KeyN", { altKey: true }), false), "newDocument");
  assert.equal(matchShortcut(key("KeyW", { altKey: true }), false), "closeTab");
  assert.equal(matchShortcut(key("PageDown", { altKey: true }), false), "nextTab");
  assert.equal(matchShortcut(key("F7"), false), "send:page:setup");
  // 편집기 서식 키와 AltGr(Ctrl+Alt) 글자는 건드리지 않는다
  assert.equal(matchShortcut(key("KeyB", { ctrlKey: true }), false), null);
  assert.equal(matchShortcut(key("KeyZ", { ctrlKey: true }), false), null);
  assert.equal(matchShortcut(key("KeyQ", { ctrlKey: true, altKey: true }), false), null);
});

// 서비스 워커가 화면을 맡고 있는지 흉내 낸다 (navigator.serviceWorker.controller)
const withServiceWorker = (controlled, run) => {
  const before = Object.getOwnPropertyDescriptor(globalThis.navigator, "serviceWorker");
  Object.defineProperty(globalThis.navigator, "serviceWorker", { value: { controller: controlled ? {} : null }, configurable: true });
  try {
    return run();
  } finally {
    if (before) Object.defineProperty(globalThis.navigator, "serviceWorker", before);
    else delete globalThis.navigator.serviceWorker;
  }
};

test("웹판 이미지 주소: 문서 기준 상대 경로 ↔ 서비스 워커 주소", () => withServiceWorker(true, () => {
  const dir = "/노트/회의록";
  const url = toAssetUrl("images/a b.png", dir);
  assert.equal(url, `${ASSET_PATH}${encodeURIComponent("노트")}/${encodeURIComponent("회의록")}/images/a%20b.png`);
  assert.equal(assetUrlToPath(`http://localhost${url}`), "/노트/회의록/images/a b.png");
  assert.equal(toAssetUrl("../그림/c.png", dir), `${ASSET_PATH}${encodeURIComponent("노트")}/${encodeURIComponent("그림")}/c.png`);
  // "/"로 시작하면 문서가 든 폴더(뿌리) 기준
  assert.equal(toAssetUrl("/images/d.png", dir), `${ASSET_PATH}${encodeURIComponent("노트")}/images/d.png`);
  assert.equal(toAssetUrl("https://example.com/a.png", dir), "https://example.com/a.png");
  assert.equal(toAssetUrl("data:image/png;base64,AA", dir), "data:image/png;base64,AA");
  assert.equal(toLinkUrl("하위/b.md#제목", dir), `${ASSET_PATH}${encodeURIComponent("노트")}/${encodeURIComponent("회의록")}/${encodeURIComponent("하위")}/b.md#제목`);
  assert.equal(toLinkUrl("#제목", dir), "#제목");
  // 본문에 들어온 화면용 주소는 저장할 때 상대 경로로 되돌린다
  assert.equal(restoreAssetUrls(`![a](${url})`, dir), "![a](images/a%20b.png)");
  assert.equal(restoreAssetUrls(`![c](${toAssetUrl("../그림/c.png", dir)})`, dir), "![c](../그림/c.png)");
}));

test("웹판 이미지 주소: 문서 옆 파일 이름이 서버로 가는 주소를 만들지 않는다", () => {
  const dir = "/노트/회의록";
  // 폴더 없이 연 파일: 상대 주소가 화면 주소(doc.html) 기준으로 풀려 서버에 /images/a.png를 묻지 않게 한다
  for (const empty of ["", "/"]) {
    const url = toAssetUrl("images/견적 (최종).png", empty);
    assert.ok(url.startsWith("wenote-no-folder:"), url);
    assert.ok(!url.includes("/images"), "화면 주소 기준으로 풀릴 수 있는 모양이 아니다");
    // 본문에 들어와도 원래 주소로 되돌린다
    assert.equal(restoreAssetUrls(`![a](${url})`, empty), "![a](images/견적%20(최종).png)");
  }
  // 서비스 워커가 화면을 맡지 않았으면(처음 띄우는 중·서비스 워커를 막은 브라우저) /__wenote/ 주소도 만들지 않는다
  withServiceWorker(false, () => {
    const url = toAssetUrl("images/a.png", dir);
    assert.ok(url.startsWith("wenote-no-folder:/"), url);
    assert.ok(assetBaseUrl(dir).startsWith("wenote-no-folder:/"));
    assert.equal(restoreAssetUrls(`![a](${url})`, dir), "![a](images/a.png)");
    // 링크는 누를 때 바깥 틀이 열므로 그대로 서비스 워커 주소다 (브라우저가 미리 불러오지 않는다)
    assert.ok(toLinkUrl("b.md", dir).startsWith(ASSET_PATH));
  });
  // 인터넷 주소는 사용자가 넣은 것이라 그대로 둔다
  assert.equal(toAssetUrl("https://example.com/a.png", ""), "https://example.com/a.png");
  assert.equal(noFolderBaseUrl(), "wenote-no-folder:/");
});

test("웹판 보안 정책: 데이터를 보낼 수 있는 곳은 이 사이트와 접속 통계뿐이고, nginx 헤더와 화면 <meta>가 같다", () => {
  const directives = Object.fromEntries(WEB_CONTENT_SECURITY_POLICY.split(/;\s*/).map((part) => {
    const [name, ...values] = part.trim().split(/\s+/);
    return [name, values];
  }));
  assert.deepEqual(directives["connect-src"], ["'self'", ANALYTICS_ORIGIN]);
  assert.deepEqual(directives["script-src"], ["'self'"]);
  assert.deepEqual(directives["form-action"], ["'none'"]);
  assert.deepEqual(directives["object-src"], ["'none'"]);
  assert.ok(directives["base-uri"].includes("wenote-no-folder:"), "폴더 없이 연 HTML 문서의 <base>");
  const nginx = fs.readFileSync(nodePath.join(root, "web/nginx.conf"), "utf8");
  const headers = [...nginx.matchAll(/add_header Content-Security-Policy "([^"]+)" always;/g)].map((match) => match[1]);
  // server와 location마다 (nginx는 location에 add_header가 있으면 server 것을 물려주지 않는다)
  assert.equal(headers.length, (nginx.match(/^\s*location /gm) || []).length - 2 + 1, "healthz·__wenote를 뺀 location마다 있다");
  assert.ok(headers.every((value) => value === WEB_CONTENT_SECURITY_POLICY));
  assert.match(nginx, /location \/__wenote\/ \{[^}]*access_log off;[^}]*return 404;/);
  assert.match(fs.readFileSync(nodePath.join(root, "vite.web.config.js"), "utf8"), /WEB_CONTENT_SECURITY_POLICY/);
});

// ── 폴더 손잡이(File System Access) 흉내 ─────────────────────────────

const notFound = () => Object.assign(new Error("A requested file or directory could not be found"), { name: "NotFoundError", code: 8 });
const mismatch = () => Object.assign(new Error("type mismatch"), { name: "TypeMismatchError", code: 11 });

class FakeFile {
  constructor(name, parent) {
    this.kind = "file";
    this.name = name;
    this.parent = parent;
    this.bytes = new Uint8Array();
    this.lastModified = Date.now();
  }
  async getFile() {
    const { bytes, lastModified } = this;
    return { size: bytes.length, lastModified, arrayBuffer: async () => bytes.slice().buffer };
  }
  async createWritable() {
    const chunks = [];
    return {
      write: async (data) => chunks.push(typeof data === "string" ? new TextEncoder().encode(data) : new Uint8Array(data.buffer ? data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) : data)),
      close: async () => {
        const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
        this.bytes = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
          this.bytes.set(chunk, offset);
          offset += chunk.length;
        }
        this.lastModified = Date.now() + Math.random();
      },
      abort: async () => {},
    };
  }
  async isSameEntry(other) {
    return other === this;
  }
  async queryPermission() {
    return "granted";
  }
}

class FakeDir {
  constructor(name, parent = null) {
    this.kind = "directory";
    this.name = name;
    this.parent = parent;
    this.children = new Map();
  }
  async getDirectoryHandle(name, { create = false } = {}) {
    const found = this.children.get(name);
    if (found) {
      if (found.kind !== "directory") throw mismatch();
      return found;
    }
    if (!create) throw notFound();
    const dir = new FakeDir(name, this);
    this.children.set(name, dir);
    return dir;
  }
  async getFileHandle(name, { create = false } = {}) {
    const found = this.children.get(name);
    if (found) {
      if (found.kind !== "file") throw mismatch();
      return found;
    }
    if (!create) throw notFound();
    const file = new FakeFile(name, this);
    this.children.set(name, file);
    return file;
  }
  async removeEntry(name, { recursive = false } = {}) {
    const found = this.children.get(name);
    if (!found) throw notFound();
    if (found.kind === "directory" && found.children.size && !recursive) throw Object.assign(new Error("not empty"), { name: "InvalidModificationError" });
    this.children.delete(name);
  }
  async *entries() {
    for (const entry of this.children) yield entry;
  }
  async isSameEntry(other) {
    return other === this;
  }
  async resolve(other) {
    const parts = [];
    for (let node = other; node; node = node.parent) {
      if (node === this) return parts.reverse();
      parts.push(node.name);
    }
    return null;
  }
  async queryPermission() {
    return "granted";
  }
}

const setupFakeFolder = async () => {
  const quiet = console.error;
  console.error = () => {};
  const vfs = await import("../web/src/shell/vfs.js");
  const { default: fs } = await import("../web/src/node/fs.js");
  const root = new FakeDir("노트");
  const dir = await vfs.registerNamedDirectory("노트", root);
  console.error = quiet;
  return { vfs, fs, root, dir };
};

test("웹판 fs: 고른 폴더 위에서 쓰고 읽고 이름을 바꾸고 지운다", async () => {
  const { fs, root, dir } = await setupFakeFolder();
  assert.equal(dir, "/노트");
  await fs.promises.writeFile("/노트/a.md", "# 가\n");
  assert.equal(await fs.promises.readFile("/노트/a.md", "utf8"), "# 가\n");
  assert.equal((await fs.promises.stat("/노트/a.md")).size, Buffer.byteLength("# 가\n"));
  assert.ok((await fs.promises.stat("/노트")).isDirectory());
  // 없는 파일은 Node처럼 ENOENT (브라우저 오류의 숫자 code를 그대로 넘기지 않는다)
  await assert.rejects(fs.promises.readFile("/노트/없음.md"), { code: "ENOENT" });
  await assert.rejects(fs.promises.stat("/모르는 폴더/a.md"), { code: "ENOENT" });
  // wx: 있는 파일은 덮어쓰지 않는다
  await assert.rejects(fs.promises.writeFile("/노트/a.md", "x", { flag: "wx" }), { code: "EEXIST" });
  await fs.promises.mkdir("/노트/하위/그림", { recursive: true });
  await fs.promises.writeFile("/노트/하위/b.md", "b");
  const names = (await fs.promises.readdir("/노트", { withFileTypes: true })).map((entry) => `${entry.name}:${entry.isDirectory() ? "d" : "f"}`);
  assert.deepEqual(names.sort(), ["a.md:f", "하위:d"]);
  // 폴더 이름 바꾸기 (브라우저가 옮기기를 못 하면 복사한 뒤 지운다)
  await fs.promises.rename("/노트/하위", "/노트/아래");
  assert.equal(await fs.promises.readFile("/노트/아래/b.md", "utf8"), "b");
  await assert.rejects(fs.promises.access("/노트/하위"), { code: "ENOENT" });
  await fs.promises.rename("/노트/a.md", "/노트/c.md");
  assert.ok(!root.children.has("a.md") && root.children.has("c.md"));
  await fs.promises.rm("/노트/아래", { recursive: true });
  await fs.promises.rm("/노트/없음", { force: true });
  assert.deepEqual([...root.children.keys()], ["c.md"]);
  // 맨 위(뿌리들의 가상 폴더)에는 쓸 수 없다
  await assert.rejects(fs.promises.writeFile("/새.md", "x"), { code: "EACCES" });
});

test("웹판 fs: 데스크톱 textFile.cjs의 저장 규칙(임시 파일 → 바꿔 넣기)을 사용자 폴더에 임시 파일 없이 따른다", async () => {
  const { fs, root } = await setupFakeFolder();
  const { decodeBytes, encodeBytes } = require("../desktop/main/textFile.cjs");
  const target = "/노트/윈도.md";
  const format = { eol: "\r\n", bom: true, encoding: "utf-16le" };
  // textFile.cjs의 writeTextFile과 같은 순서
  const temp = "/노트/.윈도.md.wenote-1-abc.tmp";
  const handle = await fs.promises.open(temp, "w");
  await handle.writeFile(WebBuffer.from(encodeBytes("가\n나", format)));
  await handle.sync();
  await handle.close();
  assert.ok(![...root.children.keys()].some((name) => name.endsWith(".tmp")), "임시 파일은 폴더에 만들지 않는다");
  await fs.promises.rename(temp, target);
  const bytes = await fs.promises.readFile(target);
  assert.deepEqual([...bytes], [...encodeBytes("가\n나", format)]);
  const decoded = decodeBytes(bytes);
  assert.equal(decoded.content, "가\n나");
  assert.deepEqual(decoded.format, format);
  assert.deepEqual([...root.children.keys()], ["윈도.md"]);
});

test("웹판 문서 화면 정책: 이 사이트에서는 앱 글꼴·서비스 워커 주소만, 문서가 가리키는 인터넷 주소는 그 사이트만", async () => {
  const { documentFramePolicy, prependToDocument } = await import("../web/src/renderer/documentPolicy.js");
  const { buildPageShell } = await import("../desktop/renderer/html/pageShell.js");
  const { fromHtml } = await import("hast-util-from-html");
  const source = `<!doctype html><html><head><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Noto"><link rel="stylesheet" href="style.css"></head><body><img src="https://cdn.example.com/a.png"><img src="images/b.png"><p>https://{s}.tile.example.com/{z}.png</p></body></html>`;
  const policy = documentFramePolicy(source, { selfOrigin: "https://wenote.example", assetPath: "/__wenote/3/" });
  const directive = (name) => policy.split("; ").find((part) => part.startsWith(`${name} `)).split(" ").slice(1);
  assert.deepEqual(directive("img-src"), ["data:", "blob:", "https://wenote.example/__wenote/3/", "https://fonts.googleapis.com", "https://cdn.example.com", "https://fonts.gstatic.com"]);
  assert.ok(directive("font-src").includes("https://wenote.example/assets/"));
  assert.ok(!policy.includes("'self'"), "이 사이트의 다른 주소(/images/b.png, /style.css)는 읽지 않는다");
  assert.ok(!policy.includes("{s}"), "보안 정책에 쓸 수 없는 본보기 주소는 뺀다");
  assert.ok(policy.startsWith("default-src 'none'"));
  // 폴더 없이 연 문서는 서비스 워커 주소도 없다
  assert.ok(!documentFramePolicy(source, { selfOrigin: "https://wenote.example" }).includes("__wenote"));
  assert.equal(prependToDocument("<!DOCTYPE html>\n<html>", "<meta>"), "<!DOCTYPE html><meta>\n<html>");
  assert.equal(prependToDocument("{% load %}\n<html>", "<meta>"), "<meta>{% load %}\n<html>");
  // <head> 앞에 글이 있는 템플릿 문서도 정책과 <base>가 <head>에 들어간다 (그러지 않으면 파서가 무시한다)
  const shell = buildPageShell(`{% load static %}\n<!DOCTYPE html>\n<html>\n<head><link rel="stylesheet" href="x.css"></head><body><p>글</p></body></html>`, {
    baseUrl: "wenote-no-folder:/",
    head: '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'">',
  });
  const head = fromHtml(shell).children.find((node) => node.tagName === "html").children.find((node) => node.tagName === "head");
  assert.deepEqual(head.children.filter((node) => node.type === "element").slice(0, 2).map((node) => node.tagName), ["meta", "base"]);
});
