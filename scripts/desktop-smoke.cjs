require("./smoke-errors.cjs");
const { app, BrowserWindow, Menu, clipboard, dialog, webContents } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const root = process.env.WENOTE_SMOKE_ROOT;
const appDir = process.env.WENOTE_SMOKE_APP;
if (!root || !appDir) throw new Error("Run npm run desktop:smoke.");
const notes = path.join(root, "notes");
const userData = path.join(root, "user-data");
fs.mkdirSync(notes, { recursive: true });
fs.mkdirSync(userData);
const note = path.join(notes, "test.md");
fs.writeFileSync(note, "# 릴리스 점검\n\n문서를 저장합니다.\n");
fs.writeFileSync(path.join(userData, "settings.json"), JSON.stringify({ openFiles: [note] }));
process.env.WENOTE_USER_DATA = userData;
process.env.CODEX_HOME = path.join(root, "codex");
process.env.APPDATA = path.join(root, "roaming");
process.env.LOCALAPPDATA = path.join(root, "local");
fs.mkdirSync(path.join(process.env.APPDATA, "Claude"), { recursive: true });
// Mac·Linux의 Claude Desktop 설정 자리는 홈 폴더 아래다. 실제 설정을 건드리지 않게 임시 홈에 만든다 (claudeConfig.cjs).
if (process.platform !== "win32") {
  process.env.HOME = path.join(root, "home");
  fs.mkdirSync(path.join(process.env.HOME, "Library", "Application Support", "Claude"), { recursive: true });
  fs.mkdirSync(path.join(process.env.HOME, ".config", "Claude"), { recursive: true });
}
// 이 컴퓨터의 실제 Claude Code(claude mcp …)를 부르지 않게 빈 PATH·임시 홈을 준다. 연결 메뉴는 "등록 요청 복사"로 간다.
process.env.PATH = path.join(root, "empty-bin");
process.env.USERPROFILE = path.join(root, "home");
process.env.HOME = path.join(root, "home");
const copied = [];
clipboard.writeText = (text) => { copied.push(text); };
fs.mkdirSync(process.env.CODEX_HOME);
fs.writeFileSync(path.join(process.env.CODEX_HOME, "config.toml"), '# keep\nmodel = "test"\n');
app.setPath("userData", userData);
app.setAppPath(appDir);
BrowserWindow.prototype.show = function () {}; // 자동 점검 창은 띄우지 않는다.
const failures = [];
app.on("web-contents-created", (_event, contents) => {
  contents.on("console-message", (_event, level, message) => { if (level === 3) failures.push(message); });
  contents.on("render-process-gone", (_event, details) => failures.push(JSON.stringify(details)));
});
dialog.showMessageBox = async (_win, options) => {
  const value = options || _win;
  if (value.type === "error") throw new Error(value.message + " " + value.detail);
  return { response: 0 };
};
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [notes] });
// 새 문서를 저장할 때 뜨는 저장 창: 고른 확장자 목록을 적어 두고 notes 폴더의 이름을 돌려준다
const saveDialogs = [];
dialog.showSaveDialog = async (_win, options) => {
  saveDialogs.push(options);
  return { canceled: false, filePath: path.join(notes, path.basename(options.defaultPath)) };
};
require(path.join(appDir, "desktop/main/main.cjs"));
const waitFor = async (fn) => {
  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const value = await fn();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error("Smoke test timed out");
};
const aiMenu = () => Menu.getApplicationMenu().items.find((item) => item.label === "AI").submenu.items;
const fileMenu = () => Menu.getApplicationMenu().items.find((item) => item.label === "파일").submenu.items;
const editMenu = () => Menu.getApplicationMenu().items.find((item) => item.label === "편집").submenu.items;
const documentViews = () => webContents.getAllWebContents().filter((item) => /index\.html/.test(item.getURL()));
/** 새로 뜬 문서 탭 화면 (selector가 그려질 때까지 기다린다) */
const newDocumentView = (known, selector) =>
  waitFor(async () => {
    for (const contents of documentViews()) {
      if (known.includes(contents) || contents.isLoading()) continue;
      if (await contents.executeJavaScript(`Boolean(document.querySelector(${JSON.stringify(selector)}))`)) return contents;
    }
    return null;
  });
app.whenReady().then(async () => {
  try {
    const document = await waitFor(async () => {
      const contents = webContents.getAllWebContents().find((item) => /index\.html/.test(item.getURL()));
      return contents && await contents.executeJavaScript('Boolean(document.querySelector(".tiptap"))') ? contents : null;
    });
    assert.match(await document.executeJavaScript("document.body.innerText"), /릴리스 점검/);
    for (const font of ["Pretendard", "Noto Sans KR", "NanumGothic", "NanumBarunGothic", "NanumMyeongjo", "RIDIBatang", "NanumSquare Neo", "Paperlogy", "Nanum Pen Script", "D2Coding"]) {
      assert.ok(await document.executeJavaScript(`document.fonts.load('16px "${font}"', '한글').then(faces => faces.length > 0)`), font);
    }
    const chatgpt = require(path.join(appDir, "desktop/main/chatgptConfig.cjs"));
    aiMenu().find((item) => item.label === "ChatGPT Desktop에 연결…").click();
    await waitFor(() => chatgpt.readServerEntry());
    assert.match(fs.readFileSync(chatgpt.configPath(), "utf8"), /# keep\nmodel = "test"/);
    aiMenu().find((item) => item.label === "ChatGPT Desktop 연결 끊기").click();
    await waitFor(() => !chatgpt.readServerEntry());
    // Codex는 같은 설정을 쓰며 메뉴에서 연결·해제할 수 있다. 터미널 실행은 가짜로 받아 본다.
    const codex = require(path.join(appDir, "desktop/main/codexConfig.cjs"));
    const openedCodex = [];
    const originalFindCodex = codex.findCodex;
    const originalOpenCodex = codex.openTerminal;
    codex.findCodex = () => "codex.exe";
    codex.openTerminal = async (options) => { openedCodex.push(options); };
    aiMenu().find((item) => item.label === "Codex에 연결…").click();
    await waitFor(() => openedCodex.length === 1);
    assert.ok(chatgpt.isConnected());
    assert.ok(aiMenu().find((item) => item.label.startsWith("ChatGPT Desktop 연결 설정됨")));
    assert.equal(openedCodex[0].cwd, notes);
    assert.match(openedCodex[0].prompt, /get_open_notes/);
    aiMenu().find((item) => item.label === "Codex 연결 끊기").click();
    await waitFor(() => !chatgpt.readServerEntry());
    codex.findCodex = originalFindCodex;
    codex.openTerminal = originalOpenCodex;
    const claude = require(path.join(appDir, "desktop/main/claudeConfig.cjs"));
    aiMenu().find((item) => item.label === "Claude Desktop에 연결…").click();
    await waitFor(() => claude.readServerEntry());
    aiMenu().find((item) => item.label === "Claude Desktop 연결 끊기").click();
    await waitFor(() => !claude.readServerEntry());
    aiMenu().find((item) => item.label === "Claude Code에 연결…").click();
    await waitFor(() => copied.length);
    assert.match(copied[0], /claude mcp add-json --scope user wenote '{"type":"stdio"/);
    assert.equal(aiMenu().find((item) => item.label === "Claude Code 연결 끊기").enabled, false);
    // Claude Code 열기: claude가 없으면 터미널을 띄우지 않고 등록 요청(·설치 안내)으로 간다
    aiMenu().find((item) => item.label === "Claude Code 열기").click();
    await waitFor(() => copied.length === 2);
    assert.match(copied[1], /claude mcp add-json --scope user wenote '{"type":"stdio"/);
    // AI의 폴더 보기 부탁: 켜진 앱이 통로로 받아 묻고(가짜 대화상자는 '허락'), 노트 폴더에 더한다
    const { askApp } = require(path.join(appDir, "desktop/mcp/appBridge.cjs"));
    const extra = path.join(root, "extra");
    fs.mkdirSync(extra);
    await waitFor(() => { try { return JSON.parse(fs.readFileSync(path.join(userData, "ai-session.json"), "utf8")).pipe; } catch { return false; } });
    assert.equal((await askApp(userData, "requestFolderAccess", { folder: extra, reason: "점검" })).status, "granted");
    assert.ok(JSON.parse(fs.readFileSync(path.join(userData, "settings.json"), "utf8")).aiFolders.includes(extra));
    // AI(MCP edit_note)가 연 문서를 고치면 바뀐 블록만 들어오고, 메뉴의 실행 취소로 되돌려 저장하면 고치기 전 파일과 바이트가 같다
    const original = fs.readFileSync(note, "utf8");
    const { createServer } = require(path.join(appDir, "desktop/mcp/server.cjs"));
    const replies = [];
    const mcp = createServer({ userDataDir: userData, write: (message) => replies.push(message) });
    await mcp.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "edit_note", arguments: { path: note, old_text: "문서를 저장합니다.", new_text: "AI가 고친 문장." } } });
    assert.ok(!replies[0]?.result?.isError, JSON.stringify(replies[0]));
    await waitFor(() => document.executeJavaScript('document.querySelector(".ProseMirror").innerText.includes("AI가 고친")'));
    await document.executeJavaScript('document.querySelector(".ProseMirror").focus()');
    editMenu().find((item) => item.label === "실행 취소").click();
    await waitFor(() => document.executeJavaScript('document.querySelector(".ProseMirror").innerText.includes("문서를 저장합니다.")'));
    fileMenu().find((item) => item.label === "저장").click();
    await waitFor(() => fs.readFileSync(note, "utf8") === original);
    // 문서 화면에 오른쪽 클릭 메뉴가 붙어 있다 (Electron은 스스로 띄우지 않는다)
    assert.ok(document.listenerCount("context-menu") > 0);
    // 편집 → 서식 없이 붙여넣기: 글자판의 마크다운 글을 굵게·목록으로 되살리지 않고 글자 그대로 넣는다 (실제 글자판은 쓰지 않는다)
    clipboard.readText = () => "**굵게** 그리고 1. 목록";
    clipboard.readHTML = () => "";
    await document.executeJavaScript('(() => { const pm = document.querySelector(".ProseMirror"); pm.focus(); const p = pm.querySelector("p"); const r = document.createRange(); r.selectNodeContents(p); r.collapse(false); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return true; })()');
    editMenu().find((item) => item.label === "서식 없이 붙여넣기").click();
    await waitFor(() => document.executeJavaScript('document.querySelector(".ProseMirror").innerText.includes("**굵게** 그리고 1. 목록")'));
    assert.equal(await document.executeJavaScript('document.querySelectorAll(".ProseMirror strong, .ProseMirror ol").length'), 0);
    const saved = await document.executeJavaScript('window.wenote.save("# 릴리스 점검\\n\\n저장 완료\\n")');
    assert.ok(saved && !saved.error);
    assert.match(fs.readFileSync(note, "utf8"), /저장 완료/);
    // 파일 → 새 HTML 문서: 블록 편집으로 열리고, 처음 저장하면 .html 저장 창이 뜬다
    let known = documentViews();
    fileMenu().find((item) => item.label === "새 HTML 문서").click();
    const htmlView = await newDocumentView(known, ".tiptap");
    assert.match(await htmlView.executeJavaScript("document.body.innerText"), /제목 없음/);
    assert.match(await htmlView.executeJavaScript("document.body.innerText"), /HTML · 블록 편집/);
    const htmlSaved = await htmlView.executeJavaScript(`window.wenote.save(${JSON.stringify("<!DOCTYPE html>\n<html><body><h1>새 HTML</h1></body></html>\n")})`);
    assert.ok(htmlSaved && !htmlSaved.error, JSON.stringify(htmlSaved));
    assert.deepEqual(saveDialogs.at(-1).filters, [{ name: "HTML", extensions: ["html", "htm"] }]);
    assert.match(saveDialogs.at(-1).defaultPath, /제목 없음\.html$/);
    assert.match(fs.readFileSync(path.join(notes, "제목 없음.html"), "utf8"), /새 HTML/);
    // 파일 → 새 SVG 그림: 원문과 그림이 나란히 보이고, 처음 저장하면 .svg 저장 창이 뜬다
    known = documentViews();
    fileMenu().find((item) => item.label === "새 SVG 그림").click();
    const newSvgView = await newDocumentView(known, ".svg-view textarea");
    assert.match(await newSvgView.executeJavaScript('document.querySelector(".svg-view textarea").value'), /^<svg /);
    await waitFor(() => newSvgView.executeJavaScript('document.querySelector(".svg-preview img")?.naturalWidth > 0'));
    const svgSaved = await newSvgView.executeJavaScript('window.wenote.save(document.querySelector(".svg-view textarea").value)');
    assert.ok(svgSaved && !svgSaved.error, JSON.stringify(svgSaved));
    assert.deepEqual(saveDialogs.at(-1).filters, [{ name: "SVG 그림", extensions: ["svg"] }]);
    assert.match(fs.readFileSync(path.join(notes, "제목 없음.svg"), "utf8"), /^<svg /);
    // SVG 파일 열기: 그림을 그리고(스크립트는 돌지 않는다), 고치지 않고 저장하면 바이트 그대로다
    const logo = path.join(notes, "logo.svg");
    const logoBytes = Buffer.from(
      '﻿<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20">\r\n  <script>document.title = "ran"</script>\r\n  <rect width="40" height="20" fill="#2e6ff2"/>\r\n</svg>\r\n',
      "utf8"
    );
    fs.writeFileSync(logo, logoBytes);
    known = documentViews();
    await document.executeJavaScript(`window.wenote.openPaths([${JSON.stringify(logo)}])`);
    const svgView = await newDocumentView(known, ".svg-view textarea");
    await waitFor(() => svgView.executeJavaScript('document.querySelector(".svg-preview img")?.naturalWidth === 40'));
    assert.notEqual(await svgView.executeJavaScript("document.title"), "ran");
    assert.match(await svgView.executeJavaScript("document.body.innerText"), /SVG 그림/);
    const logoSaved = await svgView.executeJavaScript('window.wenote.save(document.querySelector(".svg-view textarea").value)');
    assert.ok(logoSaved && !logoSaved.error, JSON.stringify(logoSaved));
    assert.deepEqual(fs.readFileSync(logo), logoBytes);
    // 파일 → 인쇄 (Ctrl+P): 인쇄 창 대신 WENOTE_PRINT_TO_PDF로 찍어, 화면 → 메인 → 인쇄 문서까지 이어지는지 본다 (편집 용지 A4)
    const printItem = fileMenu().find((item) => item.label === "인쇄…");
    assert.equal(printItem?.accelerator, "CmdOrCtrl+P");
    const printed = path.join(root, "printed.pdf");
    process.env.WENOTE_PRINT_TO_PDF = printed;
    document.send("menu:command", "export:print");
    await waitFor(() => fs.existsSync(printed) && fs.statSync(printed).size > 1000);
    const printedPdf = fs.readFileSync(printed);
    assert.equal(printedPdf.subarray(0, 5).toString(), "%PDF-");
    assert.match(printedPdf.toString("latin1"), /\/MediaBox \[0 0 59[45]\.\d+ 84[12]\.\d+\]/);
    delete process.env.WENOTE_PRINT_TO_PDF;
    const { renderPdf } = require(path.join(appDir, "desktop/main/exporter.cjs"));
    const pdf = await renderPdf("<!doctype html><html><body><h1>PDF 점검</h1></body></html>", {});
    assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
    assert.deepEqual(failures, []);
    console.log("PASS: Electron startup, bundled fonts, Claude/ChatGPT/Claude Code/Codex menu connect/disconnect, AI folder request bridge, AI edit undo byte-exact, context menu, plain paste, document save, new HTML/SVG documents, SVG open/save, print, PDF export.");
    app.exit(0);
  } catch (error) { console.error(error); app.exit(1); }
});
setTimeout(() => { console.error("Smoke test exceeded 90 seconds"); app.exit(1); }, 90000).unref();
