// 하위 문서(subpages.cjs, 문서 링크 블록)와 Claude 연결(mcp/, claudeConfig.cjs): Electron 없이 검사한다
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { blockItemsFor } from "../editor/lib/blockCatalog.js";
import { isPageHref, pageLinkOf } from "../editor/lib/pageLinks.js";

const require = createRequire(import.meta.url);
const { createSubpage, pageFileStem, pageHref, pageLink, subpageDir } = require("../desktop/main/subpages.cjs");
const { createNotes } = require("../desktop/mcp/notes.cjs");
const { TOOLS } = require("../desktop/mcp/server.cjs");
const claudeConfig = require("../desktop/main/claudeConfig.cjs");

const SERVER = fileURLToPath(new URL("../desktop/mcp/server.cjs", import.meta.url));
const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "wenote-ai-"));

/** 노트 폴더 하나와 사용자 데이터 폴더를 만든다 */
const setup = ({ session } = {}) => {
  const root = tempDir();
  const notesDir = path.join(root, "노트");
  const userDataDir = path.join(root, "userData");
  fs.mkdirSync(notesDir);
  fs.mkdirSync(userDataDir);
  fs.writeFileSync(path.join(userDataDir, "settings.json"), JSON.stringify({ aiFolders: [notesDir] }));
  if (session) fs.writeFileSync(path.join(userDataDir, "ai-session.json"), JSON.stringify({ pid: process.pid, documents: session(notesDir) }));
  return { root, notesDir, userDataDir, notes: createNotes({ userDataDir }) };
};

test("하위 문서 파일 이름: 쓸 수 없는 글자는 바꾸고 빈 제목은 '제목 없음'", () => {
  assert.equal(pageFileStem("회의록: 10/6"), "회의록- 10-6");
  assert.equal(pageFileStem("  ...  "), "제목 없음");
  assert.equal(pageFileStem("CON"), "CON-");
  assert.equal(pageFileStem("CON.txt"), "CON-.txt");
  assert.equal(pageFileStem("a\tb"), "a b");
  assert.equal(pageFileStem("가".repeat(200)).length, 80);
});

test("하위 문서는 위 문서 이름의 폴더에 두고, 링크는 위 문서 기준 상대 주소다", async () => {
  // 만든 문서 경로는 실제 경로로 돌아온다 (CI의 임시 폴더는 Windows 짧은 이름 RUNNER~1, Mac /var → /private/var)
  const dir = fs.realpathSync.native(tempDir());
  const parent = path.join(dir, "노트.md");
  fs.writeFileSync(parent, "# 노트\n");
  assert.equal(subpageDir(parent), path.join(dir, "노트"));

  const first = await createSubpage(parent, "회의 (10월)");
  assert.equal(first.filePath, path.join(dir, "노트", "회의 (10월).md"));
  assert.equal(first.href, "노트/회의%20%2810월%29.md");
  assert.equal(fs.readFileSync(first.filePath, "utf8"), "# 회의 (10월)\n\n");

  // 같은 이름이면 " 2"를 붙인다
  const second = await createSubpage(parent, "회의 (10월)", "본문\r\n");
  assert.equal(path.basename(second.filePath), "회의 (10월) 2.md");
  assert.equal(fs.readFileSync(second.filePath, "utf8"), "# 회의 (10월)\n\n본문\n");

  // 하위 문서의 하위 문서는 그 안에 다시 폴더를 만든다
  const nested = await createSubpage(first.filePath, "안건");
  assert.equal(nested.filePath, path.join(dir, "노트", "회의 (10월)", "안건.md"));
  assert.equal(pageHref(first.filePath, nested.filePath), "회의%20%2810월%29/안건.md");
  assert.equal(pageLink("a[b]", "x.md"), "[a\\[b\\]](x.md)");
});

test("문서 링크 블록: 다른 .md 문서로 가는 링크 하나뿐인 문단", () => {
  assert.ok(isPageHref("노트/회의%20록.md"));
  assert.ok(isPageHref("file:///C:/a/b.MD"));
  assert.ok(isPageHref("C:\\a\\b.md"));
  assert.ok(!isPageHref("https://example.com/README.md"));
  assert.ok(!isPageHref("images/a.png"));

  const schema = getSchema(createEditorExtensions({ openLink: () => {} }));
  const link = schema.marks.link.create({ href: "노트/회의.md" });
  assert.equal(pageLinkOf(schema.nodes.paragraph.create(null, schema.text("회의", [link]))), "노트/회의.md");
  assert.equal(pageLinkOf(schema.nodes.paragraph.create(null, [schema.text("앞 "), schema.text("회의", [link])])), null);
});

test("편집기에 넣은 문서 링크 블록은 마크다운 링크 한 줄로 저장되고 원래 문서는 그대로 남는다", () => {
  const manager = getMarkdownManager({ book: false });
  const schema = getSchema(createEditorExtensions({ openLink: () => {} }));
  const source = "# 노트\n\n본문\n";
  const result = markdownToEditorDoc(source, manager);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  doc.content.push({
    type: "paragraph",
    content: [{ type: "text", text: "회의 (10월)", marks: [{ type: "link", attrs: { href: "노트/회의%20%2810월%29.md" } }] }],
  });
  const output = editorDocToMarkdown(doc, manager, rekeyBaseline(result.baseline, doc));
  assert.equal(output, "# 노트\n\n본문\n\n[회의 (10월)](노트/회의%20%2810월%29.md)\n");
});

test("슬래시 메뉴 '하위 문서'는 하위 문서를 만들 수 있는 편집기에서만 보인다", () => {
  assert.ok(!blockItemsFor({ isBook: false }).some((item) => item.key === "page"));
  assert.ok(blockItemsFor({ isBook: false, pages: true }).some((item) => item.key === "page"));
});

test("Claude 연결: 노트 폴더 안 문서만 읽고, 밖은 막는다", async () => {
  const { root, notesDir, notes } = setup();
  fs.writeFileSync(path.join(notesDir, "a.md"), "# A\n사과\n");
  fs.mkdirSync(path.join(notesDir, "a"));
  fs.writeFileSync(path.join(notesDir, "a", "b.md"), "바나나 사과\n");
  fs.writeFileSync(path.join(root, "outside.md"), "비밀\n");

  const list = await notes.tools.list_notes();
  assert.match(list, /- a\.md/);
  assert.match(list, /- a\/b\.md/);
  assert.equal(await notes.tools.read_note({ path: "a.md" }), "# A\n사과\n");
  assert.equal(await notes.tools.read_note({ path: path.join(notesDir, "a", "b.md") }), "바나나 사과\n");
  assert.match(await notes.tools.search_notes({ query: "사과" }), /a\.md:2: 사과[\s\S]*b\.md:1: 바나나 사과/);

  await assert.rejects(notes.tools.read_note({ path: path.join(root, "outside.md") }), /노트 폴더 밖/);
  await assert.rejects(notes.tools.read_note({ path: "../outside.md" }), /노트 폴더 밖/);
  await assert.rejects(notes.tools.write_note({ path: "x.exe", content: "" }), /문서만/);
});

test("Claude 연결: 긴 문서는 Claude Code 한도(2만 4천 자) 안에서 줄 단위로 나눠 읽는다", async () => {
  const { notesDir, notes } = setup();
  const lines = Array.from({ length: 3000 }, (_, index) => `${index + 1}번째 줄 — 원고 내용이 이어집니다`);
  fs.writeFileSync(path.join(notesDir, "긴 원고.md"), lines.join("\n"));
  const first = await notes.tools.read_note({ path: "긴 원고.md" });
  assert.ok(first.length < 24200);
  const [, end, total, next] = first.match(/^\(1~(\d+)줄 \/ 전체 (\d+)줄\. 이어 읽으려면 from_line: (\d+)\)/);
  assert.equal(Number(total), 3000);
  assert.equal(Number(next), Number(end) + 1);
  assert.ok(first.endsWith(`${end}번째 줄 — 원고 내용이 이어집니다`));
  const second = await notes.tools.read_note({ path: "긴 원고.md", from_line: Number(next) });
  assert.ok(second.includes(`\n${next}번째 줄`));
  // 마지막 조각은 이어 읽을 줄을 말하지 않는다
  assert.match(await notes.tools.read_note({ path: "긴 원고.md", from_line: 2990 }), /^\(2990~3000줄 \/ 전체 3000줄\.\)/);
  await assert.rejects(notes.tools.read_note({ path: "긴 원고.md", from_line: 3001 }), /3000줄이에요/);
  // 한 줄이 한도보다 길면 그 줄의 앞부분만
  fs.writeFileSync(path.join(notesDir, "한 줄.md"), "가".repeat(30000));
  const long = await notes.tools.read_note({ path: "한 줄.md" });
  assert.ok(long.length < 24200);
  assert.match(long, /^\(1~1줄 \/ 전체 1줄\. 이 줄의 나머지는 from_line: 1, from_char: 24000로 이어 읽으세요\.\)[\s\S]*30,000자 중 1~24,000번째 글자만\)$/);
  // from_char로 이어 읽으면 남은 6,000자가 나온다
  const rest = await notes.tools.read_note({ path: "한 줄.md", from_line: 1, from_char: 24000 });
  assert.ok(rest.includes("가".repeat(6000)) && !rest.includes("이어 읽으"), rest.slice(0, 80));
  // 긴 줄 뒤에 다른 줄이 있어도 긴 줄을 건너뛰지 않고 모두 읽을 수 있다 (F9)
  fs.writeFileSync(path.join(notesDir, "긴 줄 뒤.md"), `${"나".repeat(60000)}\nend\n`);
  let text = "";
  let args = { path: "긴 줄 뒤.md" };
  for (let step = 0; step < 10; step += 1) {
    const page = await notes.tools.read_note(args);
    text += page.replace(/^\([^)]*\)\n\n/, "").replace(/… \(이 줄은[^)]*\)$/, "");
    const next = page.match(/from_line: (\d+), from_char: (\d+)/) || page.match(/이어 읽으려면 from_line: (\d+)/);
    if (!next) break;
    args = { path: "긴 줄 뒤.md", from_line: Number(next[1]), from_char: Number(next[2] || 0) };
    text += next[2] ? "" : "\n";
  }
  assert.equal(text.split("나").length - 1, 60000);
  assert.ok(text.includes("end"));
  await assert.rejects(notes.tools.read_note({ path: "한 줄.md", from_line: 1, from_char: 30000 }), /from_char/);
  // 짧은 문서는 원문 그대로
  fs.writeFileSync(path.join(notesDir, "짧은.md"), "# 짧은\n");
  assert.equal(await notes.tools.read_note({ path: "짧은.md", from_line: 1 }), "# 짧은\n");
});

test("Claude 연결: 고치기는 한 곳만 바꾸고 원래 줄바꿈(CRLF)·BOM을 지킨다", async () => {
  const { notesDir, notes } = setup();
  const file = path.join(notesDir, "crlf.md");
  fs.writeFileSync(file, "\uFEFF가\r\n나\r\n가\r\n");
  await assert.rejects(notes.tools.edit_note({ path: file, old_text: "가", new_text: "다" }), /2곳/);
  await assert.rejects(notes.tools.edit_note({ path: file, old_text: "없음", new_text: "다" }), /찾지 못했/);
  await notes.tools.edit_note({ path: file, old_text: "나\r\n", new_text: "나\n라\n" });
  assert.equal(fs.readFileSync(file, "utf8"), "\uFEFF가\r\n나\r\n라\r\n가\r\n");
  await notes.tools.edit_note({ path: file, old_text: "가", new_text: "$&마", replace_all: true });
  assert.equal(fs.readFileSync(file, "utf8"), "\uFEFF$&마\r\n나\r\n라\r\n$&마\r\n");

  await notes.tools.write_note({ path: "새 폴더/새.md", content: "# 새\n" });
  assert.equal(fs.readFileSync(path.join(notesDir, "새 폴더", "새.md"), "utf8"), "# 새\n");
});

test("Claude 연결: 줄바꿈이 섞인 문서도 고친 줄 말고는 그대로, 읽지 못한 글자가 있는 문서는 고치지 않는다", async () => {
  const { notesDir, notes } = setup();
  // 한글·워드에서 옮긴 문서: 거의 LF인데 몇 줄만 CRLF
  const mixed = path.join(notesDir, "옮긴 문서.md");
  const raw = "# 제목\n\n첫 줄\r\n둘째 줄\n셋째 줄\r\n넷째 줄\n";
  fs.writeFileSync(mixed, raw);
  await notes.tools.edit_note({ path: mixed, old_text: "둘째 줄", new_text: "둘째 줄 (고침)" });
  assert.equal(fs.readFileSync(mixed, "utf8"), raw.replace("둘째 줄", "둘째 줄 (고침)"));

  // UTF-8도 EUC-KR도 아닌 바이트: 고쳐 쓰면 그 글자가 �로 바뀌므로 거절하고 파일은 그대로 둔다
  const broken = path.join(notesDir, "깨진 문서.md");
  const bytes = Buffer.concat([Buffer.from("# 제목\n\n본문 "), Buffer.from([0xff, 0xfe, 0x41]), Buffer.from(" 끝\n")]);
  fs.writeFileSync(broken, bytes);
  await assert.rejects(notes.tools.edit_note({ path: broken, old_text: "끝", new_text: "끝!" }), /읽지 못한 글자/);
  await assert.rejects(notes.tools.write_note({ path: broken, content: "# 새 내용\n" }), /읽지 못한 글자/);
  await assert.rejects(notes.tools.create_subpage({ parent_path: broken, title: "하위" }), /읽지 못한 글자/);
  assert.deepEqual(fs.readFileSync(broken), bytes);

  // EUC-KR 문서는 고치되 UTF-8로 저장했다고 알린다
  const legacy = path.join(notesDir, "예전 문서.md");
  fs.writeFileSync(legacy, Buffer.from([0xc7, 0xd1, 0xb1, 0xdb, 0x0a])); // "한글\n" (EUC-KR)
  assert.match(await notes.tools.edit_note({ path: legacy, old_text: "한글", new_text: "한글 문서" }), /EUC-KR/);
  assert.equal(fs.readFileSync(legacy, "utf8"), "한글 문서\n");
});

test("Claude 연결: wenote에 열린 문서는 노트 폴더 밖이어도 다루고, 저장하지 않은 문서는 고치지 않는다", async () => {
  const outsideDir = tempDir();
  const clean = path.join(outsideDir, "열린.md");
  const dirty = path.join(outsideDir, "고치는중.md");
  fs.writeFileSync(clean, "# 열린\n");
  fs.writeFileSync(dirty, "# 고치는 중\n");
  const { notes } = setup({
    session: () => [
      { path: clean, title: "열린.md", dirty: false, active: true },
      { path: dirty, title: "고치는중.md", dirty: true, active: false },
      { path: null, title: "제목 없음", dirty: true, active: false },
    ],
  });
  assert.match(await notes.tools.get_open_notes(), /열린\.md — .*\(지금 보는 문서\)/);
  assert.match(await notes.tools.read_note({ path: dirty }), /^\(wenote에서 이 문서를 고치는 중/);
  await assert.rejects(notes.tools.edit_note({ path: dirty, old_text: "중", new_text: "끝" }), /먼저 저장/);

  // 열린 문서 아래에 하위 문서를 만들면 위 문서 끝에 링크가 붙는다
  const result = await notes.tools.create_subpage({ parent_path: clean, title: "할 일", content: "- 우유" });
  assert.match(result, /할 일\.md/);
  assert.equal(fs.readFileSync(clean, "utf8"), "# 열린\n\n[할 일](열린/할%20일.md)\n");
  assert.equal(fs.readFileSync(path.join(outsideDir, "열린", "할 일.md"), "utf8"), "# 할 일\n\n- 우유\n");
  // 그 하위 문서 폴더도 다룰 수 있다
  assert.equal(await notes.tools.read_note({ path: path.join(outsideDir, "열린", "할 일.md") }), "# 할 일\n\n- 우유\n");
});

test("Claude 연결: 앱이 꺼진 뒤 남은 열린 문서 목록은 쓰지 않는다", async () => {
  const { userDataDir, notes } = setup();
  const outside = path.join(tempDir(), "x.md");
  fs.writeFileSync(outside, "x");
  // 이미 끝난 프로세스 번호
  const ended = spawn(process.execPath, ["-e", ""]);
  await new Promise((resolve) => ended.on("exit", resolve));
  fs.writeFileSync(path.join(userDataDir, "ai-session.json"), JSON.stringify({ pid: ended.pid, documents: [{ path: outside, dirty: false }] }));
  await assert.rejects(notes.tools.read_note({ path: outside }), /노트 폴더 밖/);
});

/** 서버를 띄우고 요청을 보내 답을 받는다 */
const talk = async (userDataDir, messages) => {
  const child = spawn(process.execPath, [SERVER, "--user-data", userDataDir], { stdio: ["pipe", "pipe", "inherit"] });
  const replies = [];
  let buffer = "";
  const expected = messages.filter((message) => message.id !== undefined).length;
  let timer;
  const done = new Promise((resolve, reject) => {
    child.stdout.on("data", (chunk) => {
      buffer += chunk;
      let index;
      while ((index = buffer.indexOf("\n")) >= 0) {
        replies.push(JSON.parse(buffer.slice(0, index)));
        buffer = buffer.slice(index + 1);
        if (replies.length === expected) resolve();
      }
    });
    child.on("error", reject);
    timer = setTimeout(() => reject(new Error("서버가 답하지 않았어요")), 10000);
  });
  for (const message of messages) child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);
  try { await done; }
  finally { clearTimeout(timer); child.stdin.end(); child.kill(); }
  return Object.fromEntries(replies.map((reply) => [reply.id, reply]));
};

test("MCP 서버: 표준 입출력으로 초기화·도구 목록·도구 부르기에 답한다", async () => {
  const { notesDir, userDataDir } = setup();
  fs.writeFileSync(path.join(notesDir, "hello.md"), "# 안녕\n");
  const replies = await talk(userDataDir, [
    { id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } } },
    { method: "notifications/initialized" },
    { id: 2, method: "tools/list" },
    { id: 3, method: "tools/call", params: { name: "read_note", arguments: { path: "hello.md" } } },
    { id: 4, method: "tools/call", params: { name: "read_note", arguments: { path: "/없는/곳.md" } } },
    { id: 5, method: "nope" },
    { id: 6, method: "ping" },
  ]);
  assert.equal(replies[1].result.protocolVersion, "2025-06-18");
  assert.equal(replies[1].result.serverInfo.name, "wenote");
  assert.deepEqual(
    replies[2].result.tools.map((tool) => tool.name),
    TOOLS.map((tool) => tool.name)
  );
  assert.deepEqual(replies[3].result, { content: [{ type: "text", text: "# 안녕\n" }] });
  assert.equal(replies[4].result.isError, true);
  assert.equal(replies[5].error.code, -32601);
  assert.deepEqual(replies[6].result, {});
});

test("MCP 서버: 연달아 온 편집은 순서대로 반영하고 상속된 속성을 도구로 실행하지 않는다", async () => {
  const { root, notesDir, userDataDir } = setup();
  try {
    fs.writeFileSync(path.join(notesDir, "a.md"), "A B");
    const replies = await talk(userDataDir, [
      { id: 1, method: "tools/call", params: { name: "edit_note", arguments: { path: "a.md", old_text: "A", new_text: "AA" } } },
      { id: 2, method: "tools/call", params: { name: "edit_note", arguments: { path: "a.md", old_text: "B", new_text: "BB" } } },
      { id: 3, method: "toString" },
      { id: 4, method: "tools/call", params: { name: "toString" } },
    ]);
    assert.equal(replies[1].result.isError, undefined);
    assert.equal(replies[2].result.isError, undefined);
    assert.equal(fs.readFileSync(path.join(notesDir, "a.md"), "utf8"), "AA BB");
    assert.equal(replies[3].error.code, -32601);
    assert.equal(replies[4].result.isError, true);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("MCP 하위 문서: 노트 폴더 밖으로 향하는 디렉터리 바로가기에 쓰지 않는다", async (t) => {
  const { root, notesDir, notes } = setup();
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const outside = path.join(root, "outside");
  fs.mkdirSync(outside);
  const parent = path.join(notesDir, "parent.md");
  fs.writeFileSync(parent, "# Parent");
  fs.symlinkSync(outside, path.join(notesDir, "parent"), process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(notes.tools.create_subpage({ parent_path: parent, title: "escape" }), /바로가기/);
  assert.deepEqual(fs.readdirSync(outside), []);
  assert.equal(fs.readFileSync(parent, "utf8"), "# Parent");
});

test("Claude Desktop 설정: 다른 설정은 그대로 두고 wenote만 넣고 뺀다", () => {
  const dir = tempDir();
  const file = path.join(dir, "Claude", "claude_desktop_config.json");
  fs.mkdirSync(path.dirname(file));
  const original = { mcpServers: { other: { command: "npx", args: ["x"] } }, preferences: { a: 1 } };
  fs.writeFileSync(file, JSON.stringify(original));
  const entry = claudeConfig.serverEntry({ execPath: "C:\\wenote\\wenote.exe", serverPath: "C:\\s.cjs", userDataDir: "C:\\u" });
  assert.deepEqual(entry, {
    command: "C:\\wenote\\wenote.exe",
    args: ["C:\\s.cjs", "--user-data", "C:\\u"],
    env: { ELECTRON_RUN_AS_NODE: "1" },
  });

  assert.deepEqual(claudeConfig.installServer(entry, [file]), [file]);
  const installed = JSON.parse(fs.readFileSync(file, "utf8"));
  assert.deepEqual(installed, { ...original, mcpServers: { ...original.mcpServers, wenote: entry } });
  assert.deepEqual(JSON.parse(fs.readFileSync(`${file}.wenote-backup`, "utf8")), original);
  // 같으면 다시 쓰지 않는다
  assert.deepEqual(claudeConfig.installServer(entry, [file]), []);
  assert.deepEqual(claudeConfig.readServerEntry(file), entry);

  claudeConfig.uninstallServer([file]);
  assert.deepEqual(JSON.parse(fs.readFileSync(file, "utf8")), original);

  // 설정 파일이 없으면 새로 만든다
  const fresh = path.join(dir, "new", "claude_desktop_config.json");
  claudeConfig.installServer(entry, [fresh]);
  assert.deepEqual(JSON.parse(fs.readFileSync(fresh, "utf8")), { mcpServers: { wenote: entry } });
});

test("Claude Desktop 설정: 깨진 설정 파일은 덮어쓰지 않는다", () => {
  const file = path.join(tempDir(), "claude_desktop_config.json");
  fs.writeFileSync(file, "{ 깨진");
  assert.throws(() => claudeConfig.installServer({ command: "x", args: [], env: {} }, [file]), /JSON 형식 오류/);
  assert.equal(fs.readFileSync(file, "utf8"), "{ 깨진");
});

test("Claude 연결: 줄바꿈이 든 하위 문서 제목은 공백 하나로 합친다 (F13)", async () => {
  const { notesDir, notes } = setup();
  const parent = path.join(notesDir, "위.md");
  fs.writeFileSync(parent, "# 위\n");
  await notes.tools.create_subpage({ parent_path: parent, title: "a\nb](x)\t끝" });
  const parentText = fs.readFileSync(parent, "utf8");
  assert.equal(parentText.trim().split("\n").filter((line) => line.startsWith("[")).length, 1, parentText);
  const child = fs.readdirSync(path.join(notesDir, "위"))[0];
  assert.equal(fs.readFileSync(path.join(notesDir, "위", child), "utf8").split("\n")[0], "# a b](x) 끝");
});

test("Claude 연결: folder에 문서 파일 경로를 주면 0개라고 답하지 않고 폴더가 아니라고 알린다 (F14)", async () => {
  const { notesDir, notes } = setup();
  fs.writeFileSync(path.join(notesDir, "a.md"), "사과\n");
  await assert.rejects(notes.tools.list_notes({ folder: path.join(notesDir, "a.md") }), /폴더가 아니에요/);
  await assert.rejects(notes.tools.search_notes({ query: "사과", folder: path.join(notesDir, "a.md") }), /폴더가 아니에요/);
  await assert.rejects(notes.tools.list_notes({ folder: path.join(notesDir, "없는폴더") }), /폴더가 없어요/);
  assert.match(await notes.tools.list_notes({ folder: notesDir }), /a\.md/);
});

test("Claude 연결: 긴 줄을 이모지 한가운데서 자르지 않고, 이어 읽기도 쌍 가운데서 시작하지 않는다 (R5)", async () => {
  const { notesDir, notes } = setup();
  // 24,000번째 글자 자리에 이모지(서로게이트 쌍)가 걸리게 한다
  fs.writeFileSync(path.join(notesDir, "이모지.md"), `${"가".repeat(23999)}😀${"나".repeat(2000)}`);
  const first = await notes.tools.read_note({ path: "이모지.md" });
  const body = first.replace(/^\([^)]*\)\n\n/, "").replace(/… \(이 줄은[^)]*\)$/, "");
  assert.ok(!/[\uD800-\uDBFF]$/.test(body), "첫 조각이 높은 서로게이트로 끝남");
  const from = Number(first.match(/from_char: (\d+)/)[1]);
  const second = await notes.tools.read_note({ path: "이모지.md", from_line: 1, from_char: from });
  assert.ok(second.replace(/^\([^)]*\)\n\n/, "").startsWith("😀"));
  // 낮은 서로게이트 앞에서 읽기 시작하면 한 칸 당긴다
  const mid = await notes.tools.read_note({ path: "이모지.md", from_line: 1, from_char: 24000 });
  assert.ok(!/^\([^)]*\)\n\n[\uDC00-\uDFFF]/.test(mid));
});
