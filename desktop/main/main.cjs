// wenote 데스크톱 앱 — Electron 메인 프로세스
//
// 창 하나에 탭 여러 개, 탭 하나가 문서 하나다 (메모장·VS Code처럼). 탭마다 문서 화면(WebContentsView)을 따로 띄우고,
// 창 위쪽에는 탭 줄 화면(renderer/tabs.html)을 둔다. 파일을 읽고 쓰는 일은 여기서 하고, 문서 화면은 preload.cjs에
// 열어 둔 통로로만 부탁한다. 인터넷 없이 동작한다: 화면·글꼴·편집기 모두 앱 안에 들어 있다.
const { app, BrowserWindow, Menu, WebContentsView, clipboard, dialog, ipcMain, nativeTheme, net, protocol, safeStorage, screen, session, shell, webContents } = require("electron");
const crypto = require("node:crypto");
const os = require("node:os");
const fs = require("node:fs");
const path = require("node:path");
const { fileURLToPath, pathToFileURL } = require("node:url");
const { buildMenu } = require("./menu.cjs");
const { createSettings } = require("./settings.cjs");
const { beginSave, endSave, shouldDefer, clearMissing } = require("./saveGuard.cjs");
const { documentKind, isDocumentPath, kindExtension, newDocumentContent, readTextFile, untitledIdFor, untitledKind, writeTextFile } = require("./textFile.cjs");
const { copyDocumentImages, isDocumentAssetPath, saveDocumentImage } = require("./images.cjs");
const { inlineLocalAssets, printDocument, renderPdf } = require("./exporter.cjs");
const { createDraftStore } = require("./drafts.cjs");
const { createPage, createSubpage } = require("./subpages.cjs");
const { errorReason } = require("./errorText.cjs");
const { attachContextMenu, sendPlainPaste } = require("./contextMenu.cjs");
const { listFolder, searchFolder } = require("./folderTree.cjs");
const { MIN_DOCUMENT_WIDTH, clampSidebarWidth, isNarrowWindow, sidebarLayout, sidebarMode } = require("./sidebarLayout.cjs");
const { applyRename, createPathMap, planMove, planRename } = require("./renameDocument.cjs");
const { createFolder, duplicateDocument, listDocumentsUnder, planDelete } = require("./fileOps.cjs");
const { SyncError, createGitHubClient, createGitHubStore, isInside, parseRepo, scanFolder, syncFolder } = require("./githubSync.cjs");
const claudeConfig = require("./claudeConfig.cjs");
const chatgptConfig = require("./chatgptConfig.cjs");
const claudeCodeConfig = require("./claudeCodeConfig.cjs");
const codexConfig = require("./codexConfig.cjs");
const { createCodexConnection } = require("./codexConnection.cjs");
const { startBridge } = require("./aiBridge.cjs");
const { createFolderAccess } = require("./folderAccess.cjs");

const isMac = process.platform === "darwin";
const DEV_URL = process.env.WENOTE_DEV_URL || "";
const RENDERER_INDEX = path.join(__dirname, "../../dist-desktop/index.html");
const TABS_INDEX = path.join(__dirname, "../../dist-desktop/tabs.html");
const PRELOAD = path.join(__dirname, "../preload.cjs");
const TABS_PRELOAD = path.join(__dirname, "../tabsPreload.cjs");
const SIDEBAR_INDEX = path.join(__dirname, "../../dist-desktop/sidebar.html");
const SIDEBAR_PRELOAD = path.join(__dirname, "../sidebarPreload.cjs");
// 탭 줄 높이 (renderer/tabs/tabs.css의 .tabs와 같다)
const TAB_BAR_HEIGHT = 38;
const GUIDE = path.join(__dirname, "../guide.md");
// 예제 문서의 그림 (견본 도장 등). 예제는 사용자 데이터 폴더에 파일로 풀어서 연다 (prepareSample)
const GUIDE_IMAGES = path.join(__dirname, "../samples/images");
// GitHub 저장소 연결 안내와 그 캡처 (파일 → GitHub 저장소 → 연결 안내, 연결 창의 링크)
const GITHUB_GUIDE = path.join(__dirname, "../github-guide.md");
const GITHUB_GUIDE_IMAGES = path.join(__dirname, "../samples/github");
// Claude Desktop이 띄우는 MCP 서버. 설치판에서는 app.asar 밖에 풀어 둔다 (electron-builder.yml의 asarUnpack).
const MCP_SERVER = path.join(__dirname, "../mcp/server.cjs").replace(/app\.asar(?=[\\/])/, "app.asar.unpacked");
// 문서 옆 파일을 화면에 보여주는 주소 (renderer/assetPaths.js)
//   wenote-asset://file/<인코딩한 절대 경로>   마크다운 이미지
//   wenote-asset://local/<절대 경로>/          HTML 문서의 <base> (상대 주소를 그대로 풀 수 있다)
const ASSET_SCHEME = "wenote-asset";
const OPEN_FILTERS = [
  { name: "문서 (마크다운·HTML·SVG)", extensions: ["md", "markdown", "mdown", "mkd", "html", "htm", "svg", "txt"] },
  { name: "마크다운", extensions: ["md", "markdown", "mdown", "mkd"] },
  { name: "HTML", extensions: ["html", "htm"] },
  { name: "SVG 그림", extensions: ["svg"] },
  { name: "모든 파일", extensions: ["*"] },
];
// 저장·열기 창이 처음 보여 줄 폴더. '문서' 폴더를 얻지 못하는 컴퓨터(폴더를 옮기거나 지운 PC, 서비스 계정)에서는
// app.getPath("documents")가 오류를 던져 저장 자체가 실패하므로 집 폴더로 대신한다
const documentsDir = () => {
  try {
    return app.getPath("documents");
  } catch {
    return app.getPath("home");
  }
};
const SAVE_FILTERS = {
  markdown: [{ name: "마크다운", extensions: ["md"] }, { name: "텍스트", extensions: ["txt"] }],
  html: [{ name: "HTML", extensions: ["html", "htm"] }],
  svg: [{ name: "SVG 그림", extensions: ["svg"] }],
};
const EXPORT_FILTERS = { html: [{ name: "HTML", extensions: ["html"] }], pdf: [{ name: "PDF", extensions: ["pdf"] }] };

const assetBaseUrl = (dir) => {
  const normalized = dir.replace(/\\/g, "/");
  const segments = normalized.split("/").filter(Boolean).map((segment, index) =>
    index === 0 && /^[a-zA-Z]:$/.test(segment) ? segment : encodeURIComponent(segment)
  );
  // 네트워크 경로(//서버/공유)는 UNC 표시를 붙인다 (assetPathOf가 되살린다)
  return `${ASSET_SCHEME}://local/${normalized.startsWith("//") ? "UNC/" : ""}${segments.join("/")}/`;
};
const DEFAULT_FORMAT = { eol: "\n", bom: false };

// 자동 검사·개발 중에 실제 설정(최근 파일 등)을 건드리지 않도록 설정 폴더를 바꿀 수 있다
if (process.env.WENOTE_USER_DATA) app.setPath("userData", process.env.WENOTE_USER_DATA);

protocol.registerSchemesAsPrivileged([
  { scheme: ASSET_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } },
]);

/** 문서 화면의 webContents.id → 탭 하나의 문서 상태 */
const documents = new Map();
/** BrowserWindow.id → 창 { win, tabs: 문서 상태[], activeId, closing, allowClose, sidebar, workspace, overlayOpen, sidebarMode, reveal } */
const hosts = new Map();
let settings;
let drafts;
// GitHub 저장소와 주고받는 폴더와 토큰 (githubSync.cjs)
let github;
let quitting = false;
// GitHub 연결을 잇거나 푼 횟수 (sendSidebar)
let githubVersion = 0;
// 사이드바가 다루는 파일이 바뀌면(새 폴더·지우기·옮기기·복제) 늘어난다. 사이드바가 보이는 폴더를 바로 다시 읽는다
let filesVersion = 0;
const pendingOpen = [];

const samePath = (a, b) => !!a && !!b && (isMac ? a === b : a.toLowerCase() === b.toLowerCase());
const stateOf = (event) => documents.get(event.sender.id);
const hostOfSender = (event) => [...hosts.values()].find((host) => host.win.webContents === event.sender);
const hostOfSidebar = (event) => [...hosts.values()].find((host) => host.sidebar?.webContents === event.sender);
const focusedHost = () => {
  const win = BrowserWindow.getFocusedWindow();
  return (win && hosts.get(win.id)) || [...hosts.values()].at(-1) || null;
};
const focusedState = () => {
  const host = focusedHost();
  return host ? documents.get(host.activeId) : undefined;
};

/** 메모에 쓰는 사람 이름: 설정한 이름, 없으면 컴퓨터 사용자 이름 */
const userNameOf = () => {
  const saved = String(settings.get("userName") || "").trim();
  if (saved) return saved;
  try {
    return os.userInfo().username || "";
  } catch {
    return "";
  }
};

const displayName = (state) => (state.filePath ? path.basename(state.filePath) : state.name || "제목 없음");

// ── Claude 연결 (MCP) ─────────────────────────────────────────────────
// 열린 문서 목록을 사용자 데이터 폴더의 ai-session.json에 적어 둔다. Claude 연결(mcp/notes.cjs)이 읽고
// "지금 보는 문서"를 찾고, 저장하지 않은 고친 내용이 있는 문서는 고치지 않는다.
const aiSessionFile = () => path.join(app.getPath("userData"), "ai-session.json");
let aiSessionTimer = null;
// AI 연결이 켜져 있는 앱에 부탁하는 통로 (폴더 보기 허락). 통로 이름과 열쇠를 ai-session.json에 함께 적는다 (aiBridge.cjs)
let aiBridge = null;
const writeAiSession = () => {
  clearTimeout(aiSessionTimer);
  aiSessionTimer = setTimeout(() => {
    const focused = focusedHost();
    const documents = [...hosts.values()].flatMap((host) =>
      host.tabs.map((tab) => ({
        path: tab.filePath,
        title: displayName(tab),
        kind: tab.kind,
        dirty: tab.dirty,
        active: host === focused && host.activeId === tab.id,
      }))
    );
    try {
      // 통로를 실제로 연 뒤에만 이름·열쇠를 적는다 (못 열었는데 적으면 MCP 서버가 남이 먼저 만든 같은 이름 통로로 열쇠를 보낼 수 있다)
      const bridge = aiBridge?.listening ? { pipe: aiBridge.pipe, token: aiBridge.token } : {};
      // 열쇠가 들어 있어 이 사용자만 읽게 쓴다 (Mac·리눅스)
      fs.writeFileSync(aiSessionFile(), JSON.stringify({ pid: process.pid, ...bridge, documents }, null, 2), { mode: 0o600 });
    } catch {
      // 적지 못해도 Claude는 노트 폴더의 파일은 다룰 수 있다
    }
  }, 150);
};

/** 탭 줄에 지금 탭 목록을 보낸다 (사이드바에도 고른 문서를 알린다) */
const sendTabs = (host) => {
  writeAiSession();
  if (!host || host.win.isDestroyed()) return;
  sendSidebar(host);
  host.win.webContents.send("tabs:update", {
    tabs: host.tabs.map((tab) => ({ id: tab.id, title: displayName(tab), dirty: tab.dirty, path: tab.filePath })),
    activeId: host.activeId,
  });
};

/** 창 제목은 고른 탭의 문서 이름이다. 탭 줄도 다시 그린다(저장 표시 ●). */
const updateTitle = (state) => {
  const { host } = state;
  sendTabs(host);
  const { win } = host;
  if (win.isDestroyed() || host.activeId !== state.id) return;
  win.setTitle(`${state.dirty && !isMac ? "● " : ""}${displayName(state)} - wenote`);
  if (isMac) {
    win.setRepresentedFilename(state.filePath || "");
    win.setDocumentEdited(state.dirty);
  }
};

const refreshMenu = () =>
  buildMenu({
    recentFiles: settings.get("recentFiles"),
    bookMode: settings.get("bookMode"),
    pageView: settings.get("pageView"),
    memoMode: settings.get("memoMode"),
    autoSave: settings.get("autoSave"),
    claudeConnected: claudeConfig.isConnected(),
    chatgptConnected: chatgptConfig.isConnected(),
    codexConnected: chatgptConfig.isConnected(),
    openaiConfigured: !!chatgptConfig.readServerEntry(),
    claudeCodeConnected,
    actions: menuActions,
  });

/** 이 창 문서의 편집 용지. 마크다운은 파일별로 기억한 것, 없으면 새 문서 기본값 (HTML은 화면이 문서의 @page를 먼저 본다) */
const pageSetupOf = (state) =>
  state.pageSetup || (state.kind === "markdown" && settings.documentPage(state.filePath)) || settings.get("pageSetup");

/** 이 창 문서의 문서 서식(제목·본문 글꼴 등). 마크다운만 쓴다: 파일별로 기억한 것, 없으면 새 문서 기본값 */
const docStyleOf = (state) =>
  state.kind !== "markdown"
    ? null
    : state.docStyle || settings.documentStyle(state.filePath) || settings.get("docStyle") || null;

// ── 다른 프로그램이 고친 파일 알아채기 ─────────────────────────────────
// 문서가 있는 폴더를 지켜본다 (파일 하나를 지켜보면 바꿔 넣는 저장 뒤에 Mac에서 놓친다).
// 저장하지 않은 고친 내용이 없으면 새 내용을 바로 다시 불러오고, 있으면 알리기만 한다 (저장할 때 덮어쓸지 묻는다).
const WATCH_DELAY = 400;
// 화면에 "고친 내용이 있는지" 물을 때 이만큼 기다린다. 답이 없으면 고친 것으로 보고 다시 불러오지 않는다.
const DIRTY_QUERY_TIMEOUT = 1500;
const dirtyQueries = new Map();
let dirtyQueryId = 0;

/** 입력을 모으는 중인 마지막 글자까지 반영해 고친 내용이 있는지 화면에 묻는다 (doc:dirty-query) */
const askDirty = (state) =>
  new Promise((resolve) => {
    if (state.contents.isDestroyed()) {
      resolve(true);
      return;
    }
    dirtyQueryId += 1;
    const id = dirtyQueryId;
    const timer = setTimeout(() => {
      dirtyQueries.delete(id);
      resolve(true);
    }, DIRTY_QUERY_TIMEOUT);
    dirtyQueries.set(id, (dirty) => {
      clearTimeout(timer);
      dirtyQueries.delete(id);
      resolve(dirty);
    });
    state.contents.send("doc:dirty-query", id);
  });

ipcMain.on("doc:dirty-answer", (_event, id, dirty) => dirtyQueries.get(id)?.(!!dirty));

const unwatchDocument = (state) => {
  clearTimeout(state.watchTimer);
  state.watcher?.close();
  state.watcher = null;
};

const checkExternalChange = async (state) => {
  const { contents, filePath } = state;
  if (contents.isDestroyed() || !filePath) return;
  const later = () => {
    clearTimeout(state.watchTimer);
    state.watchTimer = setTimeout(() => checkExternalChange(state), WATCH_DELAY);
  };
  // 저장하는 동안(바꿔 넣는 틈에 파일이 잠깐 없어 보인다)은 확인을 미룬다
  if (shouldDefer(state)) return later();
  let doc;
  try {
    doc = await loadDocument(filePath);
  } catch (error) {
    if (error.code !== "ENOENT" || state.missingNotified) return;
    if (shouldDefer(state, { missing: true })) return later();
    state.missingNotified = true;
    contents.send("doc:external", { message: `'${path.basename(filePath)}' 파일이 지워졌거나 옮겨졌어요. 저장하면 이 자리에 다시 만들어요.` });
    return;
  }
  state.missingNotified = false;
  clearMissing(state);
  if (state.saving > 0) return later();
  // 내 저장이거나 내용이 같으면(동기화 프로그램이 시각만 바꿈) 그대로 둔다
  if (state.filePath !== filePath || doc.content === state.diskContent) {
    state.mtimeMs = doc.mtimeMs;
    return;
  }
  // 화면이 아직 알리지 않은 고친 내용(방금 친 글자)이 있을 수 있으니 다시 불러오기 전에 묻는다
  if (state.dirty || (await askDirty(state))) {
    if (contents.isDestroyed() || state.externalNotified === doc.mtimeMs) return;
    state.externalNotified = doc.mtimeMs;
    contents.send("doc:external", {
      message: `다른 프로그램이 '${path.basename(filePath)}'을(를) 고쳤어요. 저장하면 덮어쓸지 물어요.`,
    });
    return;
  }
  if (contents.isDestroyed() || state.filePath !== filePath) return;
  Object.assign(state, { content: doc.content, diskContent: doc.content, mtimeMs: doc.mtimeMs, format: doc.format });
  contents.send("doc:load", {
    filePath,
    kind: state.kind,
    content: doc.content,
    // 다른 프로그램(AI 연결 등)이 고친 것: 화면은 바뀐 블록만 바꿔 끼우고 되돌리기 이력에 남긴다 (ContentEditor applyExternal)
    external: true,
    pageSetup: pageSetupOf(state),
    docStyle: docStyleOf(state),
    notice: `다른 프로그램에서 고친 '${path.basename(filePath)}'을(를) 다시 불러왔어요.`,
  });
};

const watchDocument = (state) => {
  unwatchDocument(state);
  if (!state.filePath) return;
  const dir = path.dirname(state.filePath);
  const name = path.basename(state.filePath);
  try {
    state.watcher = fs.watch(dir, { persistent: false }, (_event, changed) => {
      if (changed && !samePath(String(changed), name)) return;
      clearTimeout(state.watchTimer);
      state.watchTimer = setTimeout(() => checkExternalChange(state), WATCH_DELAY);
    });
    state.watcher.on("error", () => unwatchDocument(state));
  } catch {
    // 지켜볼 수 없는 곳(일부 네트워크 드라이브)은 저장할 때만 확인한다
    state.watcher = null;
  }
};

const rememberRecent = (filePath) => {
  settings.addRecent(filePath);
  app.addRecentDocument(filePath);
  refreshMenu();
};

const showError = (win, message, detail) =>
  dialog.showMessageBox(win && !win.isDestroyed() ? win : undefined, { type: "error", message, detail, buttons: ["확인"] });

// ── 창 ────────────────────────────────────────────────────────────────

const isVisibleOnSomeDisplay = (bounds) =>
  screen.getAllDisplays().some(({ workArea }) => {
    const x = Math.max(bounds.x, workArea.x);
    const y = Math.max(bounds.y, workArea.y);
    return Math.min(bounds.x + bounds.width, workArea.x + workArea.width) - x > 100 &&
      Math.min(bounds.y + bounds.height, workArea.y + workArea.height) - y > 100;
  });

const nextWindowBounds = () => {
  const saved = settings.get("windowBounds");
  // 처음 켤 때는 화면 크기에 맞춘다 (큰 화면에서 작은 창으로 뜨면 확대한 종이 옆에 목차 자리가 없다)
  const { workAreaSize } = screen.getPrimaryDisplay();
  const size = {
    width: saved?.width || Math.min(1600, Math.round(workAreaSize.width * 0.8)),
    height: saved?.height || Math.min(1200, Math.round(workAreaSize.height * 0.85)),
  };
  const current = BrowserWindow.getFocusedWindow();
  if (current) {
    const [x, y] = current.getPosition();
    const cascaded = { ...size, x: x + 28, y: y + 28 };
    return isVisibleOnSomeDisplay(cascaded) ? cascaded : size;
  }
  if (saved && Number.isFinite(saved.x) && isVisibleOnSomeDisplay(saved)) return { ...size, x: saved.x, y: saved.y };
  return size;
};

/** 창(BrowserWindow)을 만든다. 창에는 탭 줄 화면만 있고, 문서는 addTab으로 탭마다 띄운다. */
const createHost = () => {
  const win = new BrowserWindow({
    ...nextWindowBounds(),
    minWidth: 520,
    minHeight: 400,
    show: false,
    backgroundColor: "#e9ebf0",
    title: "wenote",
    // Windows는 설치 파일의 아이콘을 쓰지만, 개발 실행 중 작업 표시줄에도 보이게 한다
    ...(isMac ? {} : { icon: path.join(__dirname, "../build/icon.png") }),
    webPreferences: {
      preload: TABS_PRELOAD,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  // workspace: 사이드바에 보이는 작업 폴더 (새 창은 마지막으로 연 작업 폴더로 연다). overlayOpen: 좁은 창에서 문서 위에 띄운 사이드바
  // sidebarMode: 사이드바를 보일 모양("docked"|"overlay"|null), reveal: 지금 보이는 몫(밀려 나오는 중이면 0~1)
  const host = {
    win,
    tabs: [],
    activeId: null,
    closing: false,
    allowClose: false,
    sidebar: null,
    workspace: savedWorkspace(),
    overlayOpen: false,
    sidebarMode: null,
    shownMode: null,
    reveal: 0,
    slide: null,
    layout: null,
  };
  hosts.set(win.id, host);

  win.once("ready-to-show", () => win.show());
  win.on("focus", writeAiSession);
  win.on("page-title-updated", (event) => event.preventDefault());
  win.on("resize", () => layoutTabs(host));
  win.on("close", (event) => handleHostClose(event, host));
  win.on("closed", () => {
    for (const tab of [...host.tabs]) destroyTab(tab, { closingHost: true });
    if (host.sidebar && !host.sidebar.webContents.isDestroyed()) host.sidebar.webContents.close();
    hosts.delete(win.id);
    if (quitting) app.quit();
  });
  // 탭 줄 화면도 앱 밖으로 나가지 않는다
  win.webContents.on("will-navigate", (event) => event.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  attachContextMenu(win.webContents, { getWindow: () => win });

  // 지난번 확대 단계로 시작한다 (같은 주소의 문서 화면들도 이 단계를 함께 쓴다)
  win.webContents.on("did-finish-load", () => {
    win.webContents.setZoomLevel(savedZoomLevel());
    sendTabZoom(host);
  });
  if (DEV_URL) win.loadURL(new URL("tabs.html", DEV_URL).href);
  else win.loadFile(TABS_INDEX);
  createSidebar(host);
  return host;
};

/** 지난번 작업 폴더 (없거나 잘못된 값이면 null) */
const savedWorkspace = () => {
  const dir = settings.get("workspace");
  return typeof dir === "string" && path.isAbsolute(dir) ? dir : null;
};

/** 창 왼쪽 사이드바 화면 (renderer/sidebar.html). 작업 폴더의 문서 목록을 보여 준다. 자리는 layoutTabs가 정한다. */
const createSidebar = (host) => {
  const view = new WebContentsView({
    webPreferences: {
      preload: SIDEBAR_PRELOAD,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  view.setBackgroundColor("#f3f5fa");
  view.setVisible(false);
  host.win.contentView.addChildView(view);
  host.sidebar = view;
  const contents = view.webContents;
  // 사이드바도 앱 밖으로 나가지 않는다 (끌어놓은 파일 등)
  contents.on("will-navigate", (event) => event.preventDefault());
  contents.setWindowOpenHandler(() => ({ action: "deny" }));
  contents.on("will-attach-webview", (event) => event.preventDefault());
  // 찾기 칸 등 글 칸의 오른쪽 클릭 (문서 목록의 메뉴는 사이드바 화면이 그린다)
  attachContextMenu(contents, { getWindow: () => host.win });
  let crashes = [];
  contents.on("render-process-gone", (_event, details) => {
    if (details.reason === "clean-exit" || contents.isDestroyed()) return;
    // 멈추거나 꺼지면 다시 띄운다 (1분 안에 세 번이면 그만둔다)
    const now = Date.now();
    crashes = [...crashes.filter((time) => now - time < 60 * 1000), now];
    if (crashes.length <= 2) contents.reload();
  });
  contents.on("did-finish-load", () => sendTabZoom(host));
  if (DEV_URL) contents.loadURL(new URL("sidebar.html", DEV_URL).href);
  else contents.loadFile(SIDEBAR_INDEX);
};

/** 사이드바에 작업 폴더와 고른 탭의 문서를 알린다 */
const sendSidebar = (host) => {
  const contents = host?.sidebar?.webContents;
  if (!contents || contents.isDestroyed()) return;
  const { workspace } = host;
  const filePath = documents.get(host.activeId)?.filePath || null;
  const folderOf = (dir) => ({ dir, name: path.basename(dir) || dir, parent: path.dirname(dir) });
  contents.send("sidebar:state", {
    workspace: workspace ? folderOf(workspace) : null,
    recent: (settings.get("recentWorkspaces") || []).filter((dir) => !samePath(dir, workspace)).map(folderOf),
    active: filePath && {
      path: filePath,
      ...folderOf(path.dirname(filePath)),
      inside: !!workspace && isInside(workspace, filePath),
      // 앱에 든 예제 문서(사용자 데이터 폴더)는 "이 문서의 폴더 열기"를 권하지 않는다
      sample: isInside(path.join(app.getPath("userData"), "samples"), filePath),
    },
    overlay: !!host.layout?.overlay,
    // GitHub 연결이 바뀌면 늘어난다 (사이드바가 올리기·내려받기 단추를 다시 본다)
    githubVersion,
    filesVersion,
  });
};

/** 이 창의 사이드바 폭 (끄는 중이면 끄는 폭) */
const sidebarWidthOf = (host) => host.dragWidth ?? settings.get("sidebarWidth");

// 사이드바가 밀려 나오고 들어가는 시간 (부드럽게)
const SIDEBAR_SLIDE_MS = 200;
const SLIDE_FRAME_MS = 16;
const easeOutCubic = (t) => 1 - (1 - t) ** 3;

/**
 * 지금 보이는 몫(host.reveal)대로 사이드바·탭 줄·문서 화면을 놓는다.
 * 밀려 나오는 동안(sliding)에는 고른 탭의 문서 화면만 옮긴다 (숨은 탭까지 매번 다시 그리지 않게).
 */
const placeViews = (host, { sliding = false } = {}) => {
  const [width, height] = host.win.getContentSize();
  const layout = sidebarLayout({
    width,
    height,
    tabBarHeight: TAB_BAR_HEIGHT,
    sidebarWidth: sidebarWidthOf(host),
    mode: host.shownMode,
    reveal: host.reveal,
  });
  for (const tab of host.tabs) if (!sliding || tab.id === host.activeId) tab.view.setBounds(layout.documents);
  if (layout.sidebar) host.sidebar.setBounds(layout.sidebar);
  host.sidebar.setVisible(!!layout.sidebar);
  const previous = host.layout;
  host.layout = layout;
  // 탭 줄은 사이드바가 덮는 왼쪽을 비운다
  if (previous?.inset !== layout.inset) host.win.webContents.send("tabs:inset", layout.inset);
  if (previous?.overlay !== layout.overlay) sendSidebar(host);
};

const stopSlide = (host) => {
  clearTimeout(host.slide?.timer);
  host.slide = null;
};

/** 사이드바를 왼쪽에서 밀어 내거나(target 1) 밀어 넣는다(target 0) */
const slideSidebar = (host, target) => {
  stopSlide(host);
  const from = host.reveal;
  const duration = SIDEBAR_SLIDE_MS * Math.abs(target - from);
  const start = Date.now();
  const slide = {};
  host.slide = slide;
  const frame = () => {
    if (host.slide !== slide || host.win.isDestroyed()) return;
    const progress = duration ? Math.min(1, (Date.now() - start) / duration) : 1;
    if (progress >= 1) {
      host.slide = null;
      host.reveal = target;
      if (!target) host.shownMode = null;
      placeViews(host);
      return;
    }
    host.reveal = from + (target - from) * easeOutCubic(progress);
    placeViews(host, { sliding: true });
    slide.timer = setTimeout(frame, SLIDE_FRAME_MS);
  };
  frame();
};

/**
 * 사이드바와 문서 화면들을 창 크기대로 놓는다 (sidebarLayout.cjs). 사이드바는 창 왼쪽 위부터 아래까지,
 * 탭 줄과 문서 화면은 그 오른쪽이다. 창이 좁으면 사이드바는 열 때만 문서 위에 뜬다.
 * animate: 보이기·숨기기가 바뀌었으면 밀어 내거나 넣는다 (창 크기를 바꿀 때는 바로 놓는다).
 */
const layoutTabs = (host, { animate = false } = {}) => {
  if (host.win.isDestroyed()) return;
  const [width] = host.win.getContentSize();
  const sidebarWidth = sidebarWidthOf(host);
  // 넓어져 옆에 붙일 수 있게 되면 떠 있던 사이드바는 접는다 (붙여 보일지는 sidebarOpen이 정한다)
  if (host.overlayOpen && !isNarrowWindow(width, sidebarWidth)) host.overlayOpen = false;
  const mode = sidebarMode({ width, sidebarWidth, open: settings.get("sidebarOpen"), overlayOpen: host.overlayOpen });
  const changed = mode !== host.sidebarMode;
  host.sidebarMode = mode;
  // 닫는 동안에는 닫기 전 모양으로 밀어 넣는다
  if (mode) host.shownMode = mode;
  // 상태 줄의 "폴더" 단추와 사이드바 열기 단추는 누르자마자 따라간다
  if (changed) sendSidebarStatus(host);
  if (animate && changed) {
    slideSidebar(host, mode ? 1 : 0);
    return;
  }
  // 밀려 나오는 중에 창 크기만 바뀌었으면 다음 장면이 새 크기로 놓는다
  if (host.slide && !changed) return;
  stopSlide(host);
  host.reveal = mode ? 1 : 0;
  if (!mode) host.shownMode = null;
  placeViews(host);
};

const isSidebarVisible = (host) => !!host?.sidebarMode;

/** 문서 화면에 알릴 사이드바 상태 (상태 줄의 "폴더" 단추) */
const sidebarStatusOf = (host) => ({ visible: isSidebarVisible(host) });

/** 사이드바가 보이는지 알린다: 문서 화면(상태 줄의 "폴더" 단추)과 탭 줄(숨겼을 때 왼쪽 끝의 사이드바 열기 단추) */
const sendSidebarStatus = (host) => {
  const status = sidebarStatusOf(host);
  for (const tab of host.tabs) if (!tab.contents.isDestroyed()) tab.contents.send("sidebar:status", status);
  if (!host.win.isDestroyed()) host.win.webContents.send("tabs:sidebar", status.visible);
};

/** 파일을 만들거나 지우거나 옮겼다: 모든 창의 사이드바가 보이는 폴더를 다시 읽는다 */
const notifyFilesChanged = () => {
  filesVersion += 1;
  for (const host of hosts.values()) sendSidebar(host);
};

/** 모든 창의 사이드바에 다시 알린다 (최근 폴더, GitHub 연결이 바뀌었다) */
const sendSidebarAll = () => {
  githubVersion += 1;
  for (const host of hosts.values()) sendSidebar(host);
};

/** 사이드바를 보이거나 숨긴다. 넓은 창은 모든 창에 붙여 보이기를 바꾸고(기억한다), 좁은 창은 그 창에만 띄우거나 접는다. */
const setSidebarVisible = (host, visible) => {
  if (!host || host.win.isDestroyed() || isSidebarVisible(host) === visible) return;
  const hadFocus = host.sidebar.webContents.isFocused();
  const [width] = host.win.getContentSize();
  if (isNarrowWindow(width, sidebarWidthOf(host))) {
    host.overlayOpen = visible;
    layoutTabs(host, { animate: true });
  } else {
    settings.set("sidebarOpen", visible);
    for (const each of hosts.values()) layoutTabs(each, { animate: each === host });
  }
  // 떠서 열면 바로 찾거나 고를 수 있게 사이드바에, 숨기면 문서로 돌아간다
  if (visible && host.sidebarMode === "overlay") host.sidebar.webContents.focus();
  else if (!visible && hadFocus) documents.get(host.activeId)?.contents.focus();
};

const toggleSidebar = (host = focusedHost()) => host && setSidebarVisible(host, !isSidebarVisible(host));

/** 작업 폴더를 바꾼다 (null이면 닫는다). 다음에 켤 때와 새 창도 이 폴더로 연다. 폴더를 열면 사이드바를 보인다. */
const setWorkspace = (host, dir) => {
  if (!host || host.win.isDestroyed()) return;
  host.workspace = dir || null;
  settings.setWorkspace(host.workspace);
  if (dir) setSidebarVisible(host, true);
  // 최근 폴더 목록이 바뀌었다
  sendSidebarAll();
};

/** 폴더 고르기 창을 띄워 작업 폴더로 연다 (파일 → 폴더 열기, 사이드바의 폴더 열기) */
const openWorkspaceDialog = async (host = focusedHost()) => {
  if (!host || host.win.isDestroyed()) return;
  const active = documents.get(host.activeId);
  const result = await dialog.showOpenDialog(host.win, {
    title: "폴더 열기",
    buttonLabel: "폴더 열기",
    defaultPath: host.workspace || (active?.filePath ? path.dirname(active.filePath) : documentsDir()),
    properties: ["openDirectory", "createDirectory"],
  });
  if (!result.canceled && result.filePaths.length) setWorkspace(host, result.filePaths[0]);
};

/** 탭을 고른다: 그 문서 화면만 보이고, 창 제목이 그 문서 이름이 된다 */
const activateTab = (host, id) => {
  const state = documents.get(id);
  if (!state || state.host !== host) return;
  host.activeId = id;
  for (const tab of host.tabs) tab.view.setVisible(tab.id === id);
  layoutTabs(host);
  updateTitle(state);
  if (!host.win.isDestroyed() && host.win.isFocused()) state.contents.focus();
};

/**
 * 창에 문서 탭을 연다.
 * @param {object} host createHost가 만든 창
 * @param {{ filePath?: string, content?: string, format?: object, name?: string }} [doc]
 *   filePath가 없으면 저장하지 않은 새 문서다. name은 새 문서의 제목(예: 문법 예제)이다.
 * @param {{ activate?: boolean }} [options]
 */
const addTab = (host, doc = {}, { activate = true } = {}) => {
  const view = new WebContentsView({
    webPreferences: {
      preload: PRELOAD,
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  view.setBackgroundColor("#f3f5fa");
  view.setVisible(false);
  host.win.contentView.addChildView(view);
  // 좁은 창에서 문서 위에 뜨는 사이드바가 새 탭에 가리지 않게 맨 위로 다시 올린다
  host.win.contentView.addChildView(host.sidebar);
  const contents = view.webContents;
  const state = {
    host,
    view,
    contents,
    // 저장·열기 창 등 대화 상자를 띄울 창
    get win() {
      return this.host.win;
    },
    id: contents.id,
    filePath: doc.filePath || null,
    // 새 문서는 메뉴가 고른 종류(새 HTML 문서 등), 다시 켤 때 되살리는 새 문서는 보관 이름의 종류를 따른다
    kind: doc.filePath ? documentKind(doc.filePath) : doc.kind || untitledKind(doc.untitledId),
    format: doc.format || DEFAULT_FORMAT,
    content: doc.content ?? (doc.filePath ? "" : newDocumentContent(doc.kind || untitledKind(doc.untitledId))),
    name: doc.name || null,
    // 파일을 읽거나 쓴 때의 수정 시각. 저장할 때 다른 프로그램이 그 뒤에 고쳤는지 본다.
    mtimeMs: doc.mtimeMs ?? null,
    // 그때 파일에 있던 내용 (수정 시각만 바뀌고 내용은 같으면 묻지 않는다)
    diskContent: doc.filePath ? doc.content : null,
    // 새 문서의 자동 보관 이름. 다시 켤 때 남은 보관본을 이 이름으로 되살린다.
    untitledId: doc.untitledId || untitledIdFor(doc.kind, crypto.randomUUID()),
    // 열 때 알릴 말 (인코딩을 바꿔 저장하는 파일 등)
    notice: doc.notice || null,
    dirty: false,
    forceClose: false,
    crashes: [],
  };
  documents.set(state.id, state);
  // 고른 탭 바로 오른쪽에 연다
  const activeIndex = host.tabs.findIndex((tab) => tab.id === host.activeId);
  host.tabs.splice(activeIndex >= 0 ? activeIndex + 1 : host.tabs.length, 0, state);
  if (doc.filePath) rememberRecent(doc.filePath);
  watchDocument(state);

  contents.on("render-process-gone", (_event, details) => {
    if (details.reason === "clean-exit" || state.closed) return;
    // 화면이 멈추거나 꺼지면 다시 띄운다. 쓰던 글은 자동 보관본에서 불러올 수 있다.
    // 문서 때문에 계속 꺼지면(1분 안에 세 번) 끝없이 다시 띄우지 않고 알린다.
    const now = Date.now();
    state.crashes = [...state.crashes.filter((time) => now - time < 60 * 1000), now];
    state.dirty = false;
    updateTitle(state);
    if (state.crashes.length <= 2) {
      contents.reload();
      return;
    }
    showError(null, `'${displayName(state)}' 탭이 계속 멈춰서 닫았어요.`, "쓰던 글은 다시 열 때 자동 보관본에서 불러올 수 있어요.").then(() =>
      destroyTab(state)
    );
  });
  guardNavigation(contents, state);
  // 오른쪽 클릭: 편집 항목, 편집기의 링크·표 항목 (contextMenu.cjs)
  attachContextMenu(contents, { getWindow: () => state.host.win, document: true });
  // 문서를 누르면 그 위에 떠 있던 사이드바(좁은 창)는 접는다
  contents.on("focus", () => {
    if (state.host.sidebarMode === "overlay") setSidebarVisible(state.host, false);
  });
  // 확대 단계는 주소마다 하나라 이미 맞춰져 있지만, 앱을 켠 직후 탭 줄보다 먼저 뜨는 경우를 위해 다시 맞춘다
  contents.on("did-finish-load", () => {
    contents.setZoomLevel(savedZoomLevel());
    sendTabZoom(state.host);
  });

  if (DEV_URL) contents.loadURL(DEV_URL);
  else contents.loadFile(RENDERER_INDEX);
  if (activate || !host.activeId) activateTab(host, state.id);
  else sendTabs(host);
  return state;
};

/** 새 창을 만들고 문서 탭 하나를 연다 */
const createWindow = (doc = {}) => addTab(createHost(), doc).host.win;

/** 지금 창(없으면 새 창)에 문서 탭을 연다 */
const openTab = (doc = {}, host = focusedHost()) => {
  if (!host || host.win.isDestroyed() || host.closing) return addTab(createHost(), doc);
  const state = addTab(host, doc);
  if (host.win.isMinimized()) host.win.restore();
  host.win.focus();
  return state;
};

/** 탭을 없앤다 (닫기 확인을 마친 뒤). 마지막 탭이면 창을 닫는다. */
const destroyTab = (state, { closingHost = false, forget = false } = {}) => {
  if (state.closed) return;
  state.closed = true;
  const { host, view, contents } = state;
  // 닫은 탭 다시 열기(Ctrl+Shift+T)에 쓴다. 지운 문서(forget)·창을 닫으며 닫은 탭은 넣지 않는다
  if (!closingHost && !forget && state.filePath) {
    host.closedPaths = [state.filePath, ...(host.closedPaths || []).filter((filePath) => !samePath(filePath, state.filePath))].slice(0, 20);
  }
  unwatchDocument(state);
  documents.delete(state.id);
  host.tabs = host.tabs.filter((tab) => tab !== state);
  // "저장 안 함"으로 닫았다: 화면이 닫히며 마지막으로 남긴 보관본까지 지운다 (화면의 요청이 모두 도착한 뒤다)
  const discardKey = state.discardDraftKey;
  if (!contents.isDestroyed()) {
    if (discardKey) contents.once("destroyed", () => drafts.remove(discardKey));
    contents.close();
  } else if (discardKey) drafts.remove(discardKey);
  if (!host.win.isDestroyed()) host.win.contentView.removeChildView(view);
  if (closingHost) return;
  if (!host.tabs.length) {
    // 탭의 X는 그 탭만 닫는다: 마지막 탭이면 빈 탭(시작 화면)을 남긴다. 창을 닫거나 앱을 끝낼 때만 창을 닫는다
    if (!host.closing && !quitting && !host.win.isDestroyed()) { addTab(host); return; }
    host.allowClose = true;
    if (!host.win.isDestroyed()) host.win.close();
    return;
  }
  if (host.activeId === state.id) {
    const next = host.tabs[Math.min(host.tabs.length - 1, Math.max(0, host.closedIndex ?? 0))];
    activateTab(host, next.id);
  } else sendTabs(host);
  // 창을 닫는 중이면 다음 탭도 닫는다
  if (host.closing) requestCloseTab(host.tabs[0]);
};

/** 창 닫기·끝내기를 그만둔다 (저장 창에서 취소했다) */
const cancelClosing = (host) => {
  if (host) host.closing = false;
  quitting = false;
};

// 화면이 닫기 확인에 답하지 않으면(멈춤) 이만큼 기다린 뒤 닫는다
const CLOSE_CHECK_TIMEOUT = 2000;

/**
 * 탭을 닫는다. 입력을 모으는 중인 마지막 글자가 아직 "고침"으로 알려지지 않았을 수 있어 화면에 먼저 물어보고,
 * 고친 내용이 있으면 저장할지 묻는다. 화면이 저장·버리기를 마치면 window:close로 다시 와서 탭을 없앤다.
 */
const requestCloseTab = (state) => {
  if (!state || state.closed) return;
  const { host, contents } = state;
  host.closedIndex = host.tabs.indexOf(state);
  // 확인 결과는 이번 닫기에만 쓴다 (닫기를 취소한 뒤 다시 닫으면 다시 묻는다)
  const checked = state.closeChecked;
  state.closeChecked = false;
  if (!state.forceClose && !state.dirty && !checked && !contents.isDestroyed() && !contents.isCrashed()) {
    if (state.checking) return;
    state.checking = setTimeout(() => finishCloseCheck(state, false), CLOSE_CHECK_TIMEOUT);
    contents.send("app:close-request", "check");
    return;
  }
  if (!state.forceClose && state.dirty) {
    if (state.asking) return;
    state.asking = true;
    // 무엇을 묻는지 보이게 그 탭을 고른다
    activateTab(host, state.id);
    const response = dialog.showMessageBoxSync(host.win, {
      type: "warning",
      message: `'${displayName(state)}'의 변경 내용을 저장할까요?`,
      detail: "저장하지 않으면 고친 내용이 사라져요.",
      buttons: ["저장", "저장 안 함", "취소"],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    state.asking = false;
    if (response === 0) contents.send("app:close-request", "save");
    else if (response === 1) contents.send("app:close-request", "discard");
    else cancelClosing(host);
    return;
  }
  destroyTab(state);
};

/**
 * 화면이 닫기 확인에 답했다. 고친 내용이 있으면 저장할지 묻고, 없으면 닫는다.
 * pendingDraftKey: 화면에 "저장하지 않은 글이 남아 있어요"를 띄운 채 고르지 않았다 (그 보관본의 키)
 */
const finishCloseCheck = (state, dirty, pendingDraftKey = null) => {
  if (!state.checking) return;
  clearTimeout(state.checking);
  state.checking = null;
  if (state.closed) return;
  if (dirty) {
    state.dirty = true;
    updateTitle(state);
    requestCloseTab(state);
    return;
  }
  if (pendingDraftKey) {
    activateTab(state.host, state.id);
    const response = dialog.showMessageBoxSync(state.win, {
      type: "question",
      message: `'${displayName(state)}'에 불러오지 않은 자동 보관본이 있어요.`,
      detail: "그대로 닫으면 다음에 이 문서를 열 때 다시 물어요. 필요 없으면 버리고 닫으세요.",
      buttons: ["그대로 닫기", "보관본 버리고 닫기", "취소"],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    if (response === 2) {
      cancelClosing(state.host);
      return;
    }
    if (response === 1) state.discardDraftKey = `editor-draft:${pendingDraftKey}`;
  }
  state.closeChecked = true;
  requestCloseTab(state);
};

/** 창을 닫으면 탭을 하나씩 닫는다. 저장할지 묻다가 취소하면 창을 닫지 않는다. */
const handleHostClose = (event, host) => {
  if (host.allowClose || !host.tabs.length) {
    if (!host.win.isFullScreen()) settings.set("windowBounds", host.win.getNormalBounds());
    return;
  }
  event.preventDefault();
  if (host.closing) return;
  host.closing = true;
  // 마지막 창을 닫으면 열려 있던 파일을 기억해 다음에 켤 때 다시 연다
  if (hosts.size === 1) settings.set("openFiles", host.tabs.map((tab) => tab.filePath).filter(Boolean));
  requestCloseTab(host.tabs.find((tab) => tab.id === host.activeId) || host.tabs[0]);
};

/** 앱 화면 밖으로 이동하지 않는다. 바깥 주소는 기본 브라우저로, 마크다운 파일 주소는 wenote로 연다. */
const guardNavigation = (contents, state) => {
  const isAppUrl = (url) => (DEV_URL ? url.startsWith(DEV_URL) : url.startsWith(pathToFileURL(RENDERER_INDEX).href));
  contents.on("will-navigate", (event, url) => {
    if (isAppUrl(url)) return;
    event.preventDefault();
    openLink(url, state);
  });
  contents.setWindowOpenHandler(({ url }) => {
    openLink(url, state);
    return { action: "deny" };
  });
  contents.on("will-attach-webview", (event) => event.preventDefault());
  // Ctrl(Mac은 Cmd)+휠로 확대·축소한다 (메뉴 보기 → 확대·축소와 같은 단계). Electron은 신호만 주고 바꾸지는 않는다.
  contents.on("zoom-changed", (_event, direction) => zoomContents(contents, direction === "in" ? 1 : -1));
};

/**
 * 처음 켰을 때와 "기본 크기"(Ctrl+0)의 확대 단계. 화면이 넓을수록(4K 150% 등) 글자가 작아 보이므로 키운다.
 * 작업 영역 폭(DIP) 2400 이상은 1.5단계(휠 세 칸, 약 1.3배), 1800 이상은 1단계(1.2배), 그보다 좁으면 그대로.
 */
const defaultZoomLevel = () => {
  const { width } = screen.getPrimaryDisplay().workAreaSize;
  return width >= 2400 ? 1.5 : width >= 1800 ? 1 : 0;
};

/**
 * 문서 화면 확대 단계를 바꾼다. step 0은 기본 크기. 바꾼 단계는 다음에 켤 때도 쓴다.
 * Chromium은 확대 단계를 주소(origin)마다 하나로 둔다. 그래서 한 문서 화면을 바꾸면 모든 문서 화면과
 * 같은 주소의 탭 줄·사이드바 화면까지 함께 커질 수 있다(개발 서버). 앱 파일(file://)이면 화면마다 따로다.
 * 탭 줄·사이드바는 늘 같은 크기로 보여야 하므로, 그 화면에 실제로 걸린 배율을 알려 그만큼 되돌려 줄이게 한다
 * (tabsPreload.cjs, sidebarPreload.cjs).
 */
const zoomContents = (contents, step) => {
  if (!contents || contents.isDestroyed()) return;
  const level = step === 0 ? defaultZoomLevel() : Math.min(5, Math.max(-3, contents.getZoomLevel() + step * 0.5));
  contents.setZoomLevel(level);
  settings.set("zoomLevel", level);
  for (const host of hosts.values()) sendTabZoom(host);
};

const savedZoomLevel = () => {
  const level = settings.get("zoomLevel");
  return typeof level === "number" && Number.isFinite(level) ? Math.min(5, Math.max(-3, level)) : defaultZoomLevel();
};

/** 탭 줄·사이드바 화면에 그 화면에 걸린 확대 배율을 알린다 (그만큼 되돌려 줄인다) */
const sendTabZoom = (host) => {
  if (host.win.isDestroyed()) return;
  host.win.webContents.send("tabs:zoom", host.win.webContents.getZoomFactor());
  const sidebar = host.sidebar?.webContents;
  if (sidebar && !sidebar.isDestroyed()) sidebar.send("sidebar:zoom", sidebar.getZoomFactor());
};

const openLink = (url, source) => {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return;
  }
  if (["http:", "https:", "mailto:"].includes(parsed.protocol)) {
    shell.openExternal(url);
    return;
  }
  let filePath;
  if (parsed.protocol === "file:") filePath = fileURLToPath(parsed);
  else if (parsed.protocol === `${ASSET_SCHEME}:`) filePath = assetPathOf(url);
  if (!filePath) return;
  if (isDocumentPath(filePath)) openPaths([filePath], source);
  else if (fs.existsSync(filePath)) shell.showItemInFolder(filePath);
};

// ── 파일 열기 ─────────────────────────────────────────────────────────

const loadDocument = async (filePath) => {
  const { content, format, mtimeMs, notice } = await readTextFile(filePath);
  return { filePath, content, format, mtimeMs, notice };
};

/** 손대지 않은 새 문서 탭은 파일을 열 때 다시 쓴다 */
const isBlank = (state) => state && !state.filePath && !state.name && !state.dirty;

/**
 * 파일을 탭으로 연다. 이미 열린 파일이면 그 탭을 고른다.
 * @param {string[]} paths
 * @param {object} [source] 연 곳의 문서 상태. 손대지 않은 새 문서 탭이면 그 탭에 열고, 아니면 그 창에 새 탭으로 연다.
 */
// find: 열고 나서 그 말을 찾는다 (폴더에서 찾기의 결과를 눌렀을 때)
const openPaths = async (paths, source = focusedState(), { find = null } = {}) => {
  const findText = typeof find === "string" && find.trim() ? find.trim().slice(0, 200) : null;
  let reusable = source && !source.closed ? source : null;
  const host = reusable?.host || focusedHost();
  for (const item of paths) {
    const filePath = path.resolve(item);
    const opened = [...documents.values()].find((state) => samePath(state.filePath, filePath));
    if (opened) {
      activateTab(opened.host, opened.id);
      if (opened.win.isMinimized()) opened.win.restore();
      opened.win.focus();
      if (findText) opened.contents.send("doc:find", findText);
      continue;
    }
    let doc;
    try {
      doc = await loadDocument(filePath);
    } catch (error) {
      if (error.code === "ENOENT") {
        settings.removeRecent(filePath);
        refreshMenu();
      }
      await showError(host?.win, `'${path.basename(filePath)}'을(를) 열지 못했어요.`, error.code === "ENOENT" ? "파일이 없어요." : error.message);
      continue;
    }
    if (isBlank(reusable)) {
      Object.assign(reusable, {
        filePath,
        kind: documentKind(filePath),
        format: doc.format,
        content: doc.content,
        mtimeMs: doc.mtimeMs,
        diskContent: doc.content,
        name: null,
        pageSetup: null,
        docStyle: null,
      });
      reusable.contents.send("doc:load", {
        filePath,
        kind: reusable.kind,
        content: doc.content,
        pageSetup: pageSetupOf(reusable),
        docStyle: docStyleOf(reusable),
        notice: doc.notice || null,
        find: findText,
      });
      updateTitle(reusable);
      rememberRecent(filePath);
      watchDocument(reusable);
      activateTab(reusable.host, reusable.id);
      reusable.win.focus();
    } else {
      const state = openTab(doc, host);
      if (state) state.pendingFind = findText;
    }
    reusable = null;
  }
};

// 개발 실행(electron <앱 경로>)에서는 argv[1]이 앱(스크립트) 경로다. 그 파일을 문서로 열면 저장할 때 앱 코드를 덮어쓴다.
const filesFromArgv = (argv, cwd) =>
  argv
    .slice(process.defaultApp ? 2 : 1)
    .filter((arg) => arg && !arg.startsWith("-"))
    .map((arg) => path.resolve(cwd, arg))
    .filter((filePath) => {
      try {
        return fs.statSync(filePath).isFile();
      } catch {
        return false;
      }
    });

const openDialog = async () => {
  const state = focusedState();
  const win = state?.win;
  const result = await dialog.showOpenDialog(win, {
    title: "열기",
    defaultPath: state?.filePath ? path.dirname(state.filePath) : documentsDir(),
    properties: ["openFile", "multiSelections"],
    filters: OPEN_FILTERS,
  });
  if (!result.canceled) await openPaths(result.filePaths, state);
};

/**
 * 앱에 든 안내 문서를 사용자 데이터 폴더(samples/)에 그림과 함께 풀어 두고 그 경로를 돌려준다.
 * 파일로 열어야 그림(견본 도장, 캡처)이 보이고, 끌어 옮긴 뒤 저장·PDF까지 해 볼 수 있다.
 * 앱에 든 문서가 바뀌었을 때만 다시 푼다 (그 사이 고친 문서는 그대로 둔다).
 */
const prepareSample = ({ source, name, images, imagesDir, versionKey }) => {
  const dir = path.join(app.getPath("userData"), "samples");
  const file = path.join(dir, name);
  const content = fs.readFileSync(source);
  const version = crypto.createHash("sha256").update(content).digest("hex").slice(0, 16);
  if (settings.get(versionKey) !== version || !fs.existsSync(file)) {
    fs.mkdirSync(path.join(dir, imagesDir), { recursive: true });
    fs.writeFileSync(file, content);
    for (const image of fs.readdirSync(images)) fs.copyFileSync(path.join(images, image), path.join(dir, imagesDir, image));
    settings.set(versionKey, version);
  }
  return file;
};

const prepareGuide = () => prepareSample({ source: GUIDE, name: "마크다운 문법 예제.md", images: GUIDE_IMAGES, imagesDir: "images", versionKey: "guideVersion" });

const prepareGitHubGuide = () =>
  prepareSample({ source: GITHUB_GUIDE, name: "GitHub 저장소 연결 안내.md", images: GITHUB_GUIDE_IMAGES, imagesDir: "github", versionKey: "githubGuideVersion" });

const openGuide = async () => {
  try {
    await openPaths([prepareGuide()], focusedState());
  } catch (error) {
    showError(null, "예제를 열지 못했어요.", error.message);
  }
};

const openGitHubGuide = async (state = focusedState()) => {
  try {
    await openPaths([prepareGitHubGuide()], state);
  } catch (error) {
    showError(null, "안내 문서를 열지 못했어요.", error.message);
  }
};

/** 이 wenote로 MCP 서버를 띄우는 Claude Desktop 설정 항목 */
const claudeEntry = () =>
  claudeConfig.serverEntry({
    execPath: process.execPath,
    serverPath: MCP_SERVER,
    userDataDir: app.getPath("userData"),
    // 개발 실행(electron .)은 앱 폴더를 함께 줘야 "wenote에서 열기"가 앱을 띄운다
    appDir: app.isPackaged ? undefined : app.getAppPath(),
  });

const notifyFocused = (message, type = "info") => focusedState()?.contents.send("app:toast", { message, type });

/** Claude가 볼 노트 폴더를 고른다. 취소하면 null */
const pickAiFolders = async (win) => {
  const current = settings.get("aiFolders") || [];
  const state = focusedState();
  const result = await dialog.showOpenDialog(win, {
    title: "AI가 볼 노트 폴더 고르기 (Claude · ChatGPT 공통)",
    buttonLabel: "이 폴더 고르기",
    defaultPath: current[0] || (state?.filePath ? path.dirname(state.filePath) : documentsDir()),
    properties: ["openDirectory", "multiSelections", "createDirectory"],
  });
  if (result.canceled || !result.filePaths.length) return null;
  return result.filePaths;
};

/** Claude Desktop 설정에 wenote를 넣는다. 실패하면 알리고 false */
const installClaude = async (win) => {
  try {
    claudeConfig.connectServer(claudeEntry());
  } catch (error) {
    await showError(win, "Claude Desktop 설정을 고치지 못했어요.", error.message);
    return false;
  }
  refreshMenu();
  return true;
};

const connectClaude = async () => {
  const win = focusedState()?.win;
  // 포터블판은 켤 때마다 임시 폴더에 풀려 실행 파일 자리가 바뀐다
  if (process.env.PORTABLE_EXECUTABLE_FILE) {
    await showError(win, "포터블판은 Claude Desktop에 연결할 수 없어요.", "설치판 wenote를 설치한 뒤 연결해 주세요.");
    return;
  }
  const [configFile] = claudeConfig.configPaths();
  if (!claudeConfig.isClaudeInstalled()) {
    await showError(win, "Claude Desktop을 찾지 못했어요.", `Claude Desktop을 설치하고 한 번 켠 뒤 다시 해 주세요.\n(설정 파일 자리: ${configFile})`);
    return;
  }
  const { response } = await dialog.showMessageBox(win, {
    type: "info",
    message: "Claude Desktop이 wenote 노트를 읽고 고칠 수 있게 연결할까요?",
    detail:
      "Claude가 볼 노트 폴더를 고르면 Claude Desktop 설정에 wenote를 더해요. Claude는 그 폴더 안 문서와 지금 wenote에 열린 문서만 다루고, " +
      "저장하지 않은 고친 내용이 있는 문서는 고치지 않아요.\n\n" +
      `설정 파일: ${configFile}`,
    buttons: [settings.get("aiFolders")?.length ? "연결" : "폴더 고르고 연결", "취소"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (response !== 0) return;
  const folders = settings.get("aiFolders")?.length ? settings.get("aiFolders") : await pickAiFolders(win);
  if (!folders || !(await installClaude(win))) return;
  settings.set("aiFolders", folders);
  await dialog.showMessageBox(win, {
    type: "info",
    message: "Claude Desktop에 연결했어요.",
    detail:
      `Claude Desktop을 완전히 끄고(${isMac ? "메뉴 막대의 Claude → 끝내기" : "작업 표시줄 오른쪽 Claude 아이콘 → 끝내기"}) 다시 켜면 wenote 도구가 보여요.\n` +
      '예: "wenote에서 지금 보는 문서를 다듬어 줘", "회의록 아래에 10월 하위 문서를 만들어 줘"\n\n' +
      `Claude가 볼 노트 폴더:\n${folders.join("\n")}`,
    buttons: ["확인"],
  });
};

/**
 * AI → AI가 볼 노트 폴더…: 지금 폴더를 보여 주고 더하거나 다시 고른다.
 * (예전에는 늘 새로 골라, 폴더 하나를 더하려다 이미 있던 폴더가 빠지곤 했다)
 */
const chooseAiFolders = async () => {
  const win = focusedState()?.win;
  const current = settings.get("aiFolders") || [];
  let folders;
  if (current.length) {
    const { response } = await dialog.showMessageBox(win, {
      type: "info",
      message: "AI가 볼 노트 폴더 (Claude · ChatGPT · Claude Code 공통)",
      detail: `${current.join("\n")}\n\n폴더를 더하면 지금 폴더는 그대로 두고, 다시 고르면 고른 폴더로 바꿔요.`,
      buttons: ["폴더 더하기…", "모두 다시 고르기…", "닫기"],
      defaultId: 0,
      cancelId: 2,
      noLink: true,
    });
    if (response === 2) return;
    const picked = await pickAiFolders(win);
    if (!picked) return;
    folders = response === 0 ? [...current, ...picked.filter((dir) => !current.some((old) => path.resolve(old) === path.resolve(dir)))] : picked;
  } else {
    folders = await pickAiFolders(win);
    if (!folders) return;
  }
  settings.set("aiFolders", folders);
  notifyFocused(`AI가 볼 노트 폴더: ${folders.map((dir) => path.basename(dir)).join(", ")}`, "success");
};

// AI가 MCP 도구 request_folder_access로 폴더를 보게 해 달라고 부탁하면 사용자에게 묻는다. 허락할 때만 더한다 (folderAccess.cjs)
const folderAccess = createFolderAccess({
  getFolders: () => settings.get("aiFolders") || [],
  setFolders: (folders) => settings.set("aiFolders", folders),
  confirm: async ({ folder, reason }) => {
    const host = focusedHost() || [...hosts.values()][0];
    const win = host && !host.win.isDestroyed() ? host.win : undefined;
    // 다른 창(Claude 등)을 보고 있는 사용자가 알아채게 앞으로 데려온다
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
    const { response } = await dialog.showMessageBox(win, {
      type: "question",
      message: "AI가 이 폴더를 보려고 해요",
      detail:
        `${folder}\n\n` +
        (reason ? `AI가 밝힌 까닭: ${reason}\n\n` : "") +
        "허락하면 AI 연결(Claude·ChatGPT·Claude Code)이 이 폴더 안 문서를 읽고 고칠 수 있어요. " +
        "AI → AI가 볼 노트 폴더…에서 언제든 바꿀 수 있어요.",
      buttons: ["허락", "거절"],
      // 실수로 Enter를 눌러도 허락되지 않게 거절이 기본이다
      defaultId: 1,
      cancelId: 1,
      noLink: true,
    });
    return response === 0;
  },
  onGranted: (folder) => notifyFocused(`AI가 볼 노트 폴더에 더했어요: ${path.basename(folder)}`, "success"),
});

const connectChatGPT = async () => {
  const win = focusedState()?.win;
  if (process.env.PORTABLE_EXECUTABLE_FILE) {
    await showError(win, "포터블판은 ChatGPT Desktop에 연결할 수 없어요.", "설치판 wenote를 설치한 뒤 연결해 주세요.");
    return;
  }
  const { response } = await dialog.showMessageBox(win, {
    type: "info",
    message: "ChatGPT Desktop이 wenote 노트를 읽고 고칠 수 있게 연결할까요?",
    detail: "로컬 MCP를 지원하는 ChatGPT Desktop의 설정에 wenote를 추가해요. Codex와 같은 설정을 사용해요.\n" +
      "고른 폴더와 wenote에 열린 문서를 다룰 수 있고, 저장하지 않은 고친 내용이 있는 문서는 고치지 않아요. " +
      "노트 폴더는 Claude 연결과 공통으로 사용해요.\n\n" +
      `설정 파일: ${chatgptConfig.configPath()}`,
    buttons: [settings.get("aiFolders")?.length ? "연결" : "폴더 고르고 연결", "취소"], defaultId: 0, cancelId: 1, noLink: true,
  });
  if (response !== 0) return;
  const folders = settings.get("aiFolders")?.length ? settings.get("aiFolders") : await pickAiFolders(win);
  if (!folders) return;
  try {
    chatgptConfig.connectServer(claudeEntry());
  } catch (error) {
    await showError(win, "ChatGPT Desktop 설정을 고치지 못했어요.", error.message);
    return;
  }
  settings.set("aiFolders", folders);
  refreshMenu();
  await dialog.showMessageBox(win, {
    type: "info", message: "ChatGPT Desktop 연결 설정을 저장했어요.",
    detail: "ChatGPT Desktop의 설정 → MCP servers에서 wenote를 확인하고 Restart를 누르거나 앱을 완전히 껐다 켜 주세요. " +
      "새 로컬 대화에서 wenote 도구를 사용할 수 있어요. MCP servers 메뉴가 없다면 해당 기능을 지원하는 Desktop 버전이 필요해요. " +
      "웹 대화에는 이 컴퓨터의 설정이 적용되지 않아요.\n\n" +
      '예: "wenote에서 지금 보는 문서를 다듬어 줘"\n\n' +
      `AI가 볼 노트 폴더:\n${folders.join("\n")}`,
    buttons: ["확인"],
  });
};

const disconnectChatGPT = () => codexConnection.disconnect("ChatGPT Desktop");

const disconnectClaude = async () => {
  const win = focusedState()?.win;
  try {
    claudeConfig.uninstallServer();
  } catch (error) {
    await showError(win, "Claude Desktop 설정을 고치지 못했어요.", error.message);
    return;
  }
  refreshMenu();
  notifyFocused("Claude Desktop 연결을 끊었어요. Claude Desktop을 다시 켜면 반영돼요.", "success");
};

// ── Claude Code 연결 ──────────────────────────────────────────────────
// Claude Code(터미널)의 명령(claude mcp add-json/remove/get)으로 넣고 뺀다 (claudeCodeConfig.cjs).
// 연결 여부는 claude를 불러야 알 수 있어(몇 초 걸린다) 켤 때 한 번, 넣고 뺀 뒤에 다시 보고 메뉴에 기억해 둔다.
let claudeCodeConnected = false;

const refreshClaudeCodeState = async () => {
  const claude = claudeCodeConfig.findClaude();
  if (!claude) return;
  try {
    const description = await claudeCodeConfig.getServer(claude);
    claudeCodeConnected = claudeCodeConfig.isHealthy(description);
    // 설치판을 옮겨 실행 파일 자리가 바뀌었으면 다시 넣는다 (Claude Desktop 연결과 같다)
    if (description !== null && app.isPackaged && !process.env.PORTABLE_EXECUTABLE_FILE && !claudeCodeConfig.pointsTo(description, claudeEntry())) {
      await claudeCodeConfig.connect(claude, claudeEntry());
      claudeCodeConnected = await claudeCodeConfig.isConnected(claude);
    }
  } catch {
    // 다음에 연결 메뉴에서 오류를 확인할 수 있다
  }
  refreshMenu();
};

/**
 * claude를 못 찾거나 명령이 실패했을 때: Claude Code 대화창에 붙여 넣을 등록 요청을 복사하게 한다.
 * 못 찾은 경우(notFound)에는 설치 안내도 연다.
 */
const offerClaudeCodeRequest = async (win, message, detail, { notFound = false } = {}) => {
  const buttons = notFound ? ["등록 요청 복사", "설치 안내 열기", "닫기"] : ["등록 요청 복사", "닫기"];
  const { response } = await dialog.showMessageBox(win, {
    type: "warning",
    message,
    detail:
      `${detail}\n\n` +
      (notFound ? "Claude Code를 아직 설치하지 않았다면 [설치 안내 열기]를 눌러 주세요. " : "") +
      "[등록 요청 복사]를 누른 뒤 Claude Code 대화창에 붙여 넣으면, Claude가 wenote를 알아서 등록해요. " +
      "등록한 뒤 Claude Code를 새로 열면(또는 /mcp) wenote 도구가 보여요.",
    buttons,
    defaultId: 0,
    cancelId: buttons.length - 1,
    noLink: true,
  });
  if (notFound && response === 1) {
    shell.openExternal(claudeCodeConfig.INSTALL_URL);
    return;
  }
  if (response !== 0) return;
  clipboard.writeText(claudeCodeConfig.registrationRequest(claudeEntry()));
  notifyFocused("등록 요청을 복사했어요. Claude Code 대화창에 붙여 넣어 주세요.", "success");
};

const claudeNotFoundDetail = () =>
  process.platform !== "win32"
    ? "PATH와 ~/.local/bin에서 claude를 찾지 못했어요."
    : "PATH와 사용자 설치 폴더에서 Claude Code 실행 파일을 찾지 못했어요.";

/**
 * Claude Code에 wenote를 넣는다. 넣으면 true.
 * @param {{ opening?: boolean }} [options] opening: "Claude Code 열기"에서 불렀다 (끝난 뒤 안내 창 없이 바로 연다)
 */
const connectClaudeCode = async ({ opening = false } = {}) => {
  const win = focusedState()?.win;
  if (process.env.PORTABLE_EXECUTABLE_FILE) {
    await showError(win, "포터블판은 Claude Code에 연결할 수 없어요.", "설치판 wenote를 설치한 뒤 연결해 주세요.");
    return false;
  }
  const current = settings.get("aiFolders") || [];
  const { response } = await dialog.showMessageBox(win, {
    type: "info",
    message: "Claude Code가 wenote 노트를 읽고 고칠 수 있게 연결할까요?",
    detail:
      "Claude Code(터미널)에 wenote 도구를 사용자 범위로 더해요. 어느 폴더에서 Claude Code를 켜도 쓸 수 있어요. " +
      "Claude는 AI가 볼 노트 폴더 안 문서와 지금 wenote에 열린 문서만 다루고, 저장하지 않은 고친 내용이 있는 문서는 고치지 않아요.\n\n" +
      (current.length ? `AI가 볼 노트 폴더 (Claude Desktop·ChatGPT와 공통):\n${current.join("\n")}` : "먼저 AI가 볼 노트 폴더를 골라요."),
    buttons: current.length ? ["연결", "폴더 다시 고르고 연결", "취소"] : ["폴더 고르고 연결", "취소"],
    defaultId: 0,
    cancelId: current.length ? 2 : 1,
    noLink: true,
  });
  if (response === (current.length ? 2 : 1)) return false;
  let folders = current;
  if (!current.length || response === 1) {
    folders = await pickAiFolders(win);
    if (!folders) return false;
  }
  settings.set("aiFolders", folders);
  const claude = claudeCodeConfig.findClaude();
  if (!claude) {
    await offerClaudeCodeRequest(win, "Claude Code를 찾지 못했어요.", claudeNotFoundDetail(), { notFound: true });
    return false;
  }
  try {
    await claudeCodeConfig.connect(claude, claudeEntry());
  } catch (error) {
    await offerClaudeCodeRequest(win, "Claude Code에 연결하지 못했어요.", error.message);
    return false;
  }
  claudeCodeConnected = true;
  refreshMenu();
  if (opening) return true;
  const { response: next } = await dialog.showMessageBox(win, {
    type: "info",
    message: "Claude Code에 연결했어요.",
    detail:
      "[Claude Code 열기]를 누르면 새 터미널 창에 Claude Code가 이 문서 폴더에서 열려요. " +
      "이미 켜 둔 Claude Code는 새로 열거나 대화창에서 /mcp를 누르면 wenote 도구가 보여요.\n" +
      '예: "wenote에서 지금 보는 문서를 다듬어 줘", "회의록 아래에 10월 하위 문서를 만들어 줘"\n\n' +
      `AI가 볼 노트 폴더:\n${folders.join("\n")}`,
    buttons: ["Claude Code 열기", "확인"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  });
  if (next === 0) await openClaudeCode();
  return true;
};

/** 읽기만 하는 wenote 도구. 앱에서 연 Claude Code 창에서는 묻지 않고 쓴다 (고치는 도구는 Claude Code가 그대로 묻는다) */
const READ_ONLY_TOOLS = require("../mcp/server.cjs")
  .TOOLS.filter((tool) => tool.annotations?.readOnlyHint)
  .map((tool) => tool.name);

/** 새로 연 Claude Code의 첫 부탁: wenote에 붙었는지 바로 보이게 지금 보는 문서만 확인한다 (내용은 읽지 않는다) */
const CLAUDE_CODE_PROMPT = "wenote 도구(get_open_notes)로 지금 wenote에서 보는 문서를 확인하고, 그 문서로 무엇을 도와줄지 짧게 물어봐 줘.";

/**
 * 새 터미널 창에 Claude Code를 연다. 아직 연결하지 않았으면 먼저 연결한다.
 * 지금 보는 문서의 폴더(없으면 AI가 볼 노트 폴더)에서 연다.
 */
const openClaudeCode = async () => {
  const state = focusedState();
  const win = state?.win;
  if (process.env.PORTABLE_EXECUTABLE_FILE) {
    await showError(win, "포터블판은 Claude Code에 연결할 수 없어요.", "설치판 wenote를 설치한 뒤 열어 주세요.");
    return;
  }
  const claude = claudeCodeConfig.findClaude();
  if (!claude) {
    await offerClaudeCodeRequest(win, "Claude Code를 찾지 못했어요.", claudeNotFoundDetail(), { notFound: true });
    return;
  }
  // 켤 때 확인이 아직 끝나지 않았을 수 있어 한 번 더 본다
  if (!claudeCodeConnected) claudeCodeConnected = await claudeCodeConfig.isConnected(claude).catch(() => false);
  if (!claudeCodeConnected && !(await connectClaudeCode({ opening: true }))) return;
  const cwd = claudeCodeConfig.startFolder({ activeFile: state?.filePath, folders: settings.get("aiFolders") || [] });
  try {
    await claudeCodeConfig.openTerminal({ claude, cwd, prompt: CLAUDE_CODE_PROMPT, readOnlyTools: READ_ONLY_TOOLS });
  } catch (error) {
    await showError(win, "Claude Code를 열지 못했어요.", error.message);
    return;
  }
  refreshMenu();
  notifyFocused(`Claude Code를 새 창에서 열었어요: ${cwd}`, "success");
};

const disconnectClaudeCode = async () => {
  const win = focusedState()?.win;
  const claude = claudeCodeConfig.findClaude();
  if (!claude) {
    await showError(win, "Claude Code를 찾지 못했어요.", "Claude Code 대화창에서 `claude mcp remove --scope user wenote`를 실행해 달라고 해 주세요.");
    return;
  }
  try {
    await claudeCodeConfig.disconnect(claude);
  } catch (error) {
    await showError(win, "Claude Code 연결을 끊지 못했어요.", error.message);
    return;
  }
  claudeCodeConnected = false;
  refreshMenu();
  notifyFocused("Claude Code 연결을 끊었어요. Claude Code를 새로 열면 반영돼요.", "success");
};

/** 설치판을 옮기거나 새로 설치해 실행 파일 자리가 바뀌었으면 연결 설정을 따라 고친다 (연결한 경우에만) */
const refreshClaudeEntry = () => {
  if (!app.isPackaged || process.env.PORTABLE_EXECUTABLE_FILE) return;
  for (const config of [claudeConfig, chatgptConfig]) {
    try {
      config.refreshServerEntry(claudeEntry());
    } catch {
      // 다음에 연결 메뉴에서 오류를 확인할 수 있다
    }
  }
};

const codexConnection = createCodexConnection({
  app, dialog, shell, config: chatgptConfig, codex: codexConfig, entry: claudeEntry,
  getWindow: () => focusedState()?.win,
  getFolder: () => { const state = focusedState(); return codexConfig.startFolder({ activeFile: state?.filePath, folders: settings.get("aiFolders") || [] }); },
  getFolders: () => settings.get("aiFolders") || [], pickFolders: pickAiFolders,
  saveFolders: (folders) => settings.set("aiFolders", folders),
  changed: () => { refreshMenu(); }, notify: notifyFocused, showError,
  prompt: CLAUDE_CODE_PROMPT, appName: "wenote",
});

const menuActions = {
  connectCodex: () => codexConnection.connect(),
  openCodex: () => codexConnection.open(),
  disconnectCodex: () => codexConnection.disconnect(),
  connectClaude,
  connectChatGPT,
  disconnectChatGPT,
  chooseAiFolders,
  disconnectClaude,
  connectClaudeCode: () => connectClaudeCode(),
  disconnectClaudeCode,
  openClaudeCode,
  newDocument: () => openTab(),
  // 파일 → 새 HTML 문서·새 SVG 그림 (탭 줄의 +는 늘 새 마크다운이다)
  newHtmlDocument: () => openTab({ kind: "html" }),
  newSvgDocument: () => openTab({ kind: "svg" }),
  newWindow: () => createWindow(),
  openFolder: () => openWorkspaceDialog(),
  toggleSidebar: () => toggleSidebar(),
  closeTab: () => requestCloseTab(focusedState()),
  reopenClosedTab: () => reopenClosedTab(focusedHost()),
  pastePlain: () => {
    // 초점이 있는 화면에 붙인다: 사이드바·탭 줄의 글 칸이면 그 칸에 브라우저의 '서식 없이'로, 문서 화면이면 편집기가 받는다
    const focused = webContents.getFocusedWebContents();
    const state = focusedState();
    if (focused && !focused.isDestroyed() && !documents.has(focused.id)) {
      focused.pasteAndMatchStyle();
      return;
    }
    if (state) sendPlainPaste(state.contents);
  },
  closeWindow: () => focusedHost()?.win.close(),
  nextTab: (step) => {
    const host = focusedHost();
    if (!host || host.tabs.length < 2) return;
    const index = host.tabs.findIndex((tab) => tab.id === host.activeId);
    activateTab(host, host.tabs[(index + step + host.tabs.length) % host.tabs.length].id);
  },
  // 화면 확대·다시 불러오기·개발자 도구는 고른 탭의 문서 화면에 한다 (메뉴 role은 탭 줄 화면에 걸린다)
  zoom: (step) => zoomContents(focusedState()?.contents, step),
  reload: () => focusedState()?.contents.reload(),
  toggleDevTools: () => focusedState()?.contents.toggleDevTools(),
  openDialog,
  openPaths: (paths) => openPaths(paths, focusedState()),
  openGuide,
  openGitHubGuide: () => openGitHubGuide(),
  clearRecent: () => {
    settings.clearRecent();
    app.clearRecentDocuments();
    refreshMenu();
  },
  send: (command) => focusedState()?.contents.send("menu:command", command),
  showInFolder: () => {
    const state = focusedState();
    if (state?.filePath) shell.showItemInFolder(state.filePath);
    else if (state) state.contents.send("menu:command", "notify:unsaved-location");
  },
  setPageView: (enabled) => {
    settings.set("pageView", enabled);
    for (const state of documents.values()) state.contents.send("settings:page-view", enabled);
    // 메모장 모드에서 쪽 윤곽을 켜면 메모장 모드를 끈다 (메모장 모드는 쪽 윤곽 없이 보는 것)
    if (enabled && settings.get("memoMode")) menuActions.setMemoMode(false);
    else refreshMenu();
  },
  setMemoMode: (enabled) => {
    settings.set("memoMode", enabled);
    for (const state of documents.values()) state.contents.send("settings:memo-mode", enabled);
    refreshMenu();
  },
  setAutoSave: (enabled) => {
    settings.set("autoSave", enabled);
    for (const state of documents.values()) state.contents.send("settings:auto-save", enabled);
    refreshMenu();
  },
  setBookMode: (enabled) => {
    settings.set("bookMode", enabled);
    for (const state of documents.values()) state.contents.send("settings:book-mode", enabled);
    refreshMenu();
  },
  about: () =>
    dialog.showMessageBox(focusedState()?.win, {
      type: "info",
      title: "wenote 정보",
      message: `wenote ${app.getVersion()}`,
      detail: "인터넷 없이 쓰는 마크다운 편집기\n보이는 대로 편집하고, 마크다운 원문을 그대로 지킵니다.\n\n개인과 회사 모두 무료로 쓰는 오픈소스(MIT)입니다.\n\n© WENIV",
      buttons: ["확인"],
    }),
  showLicense: async () => {
    try { openTab({ content: (await readTextFile(path.join(__dirname, "../../LICENSE"))).content, name: "wenote 사용 라이선스" }); }
    catch (error) { showError(null, "라이선스를 열지 못했어요.", error.message); }
  },
  showNotices: async () => {
    try { openTab({ content: (await readTextFile(path.join(__dirname, "../../THIRD-PARTY-NOTICES.txt"))).content, name: "제3자 라이선스 고지" }); }
    catch (error) { showError(null, "라이선스 고지를 열지 못했어요.", error.message); }
  },
};

// ── 화면에서 오는 요청 ─────────────────────────────────────────────────

ipcMain.handle("doc:initial", async (event) => {
  const state = stateOf(event);
  if (!state) return null;
  let { content } = state;
  // 화면을 다시 띄운 경우(오류 뒤 새로 고침)에도 디스크의 최신 내용을 준다
  if (state.filePath) {
    try {
      const doc = await loadDocument(state.filePath);
      content = doc.content;
      state.format = doc.format;
      state.mtimeMs = doc.mtimeMs;
      state.diskContent = doc.content;
      state.notice = doc.notice || null;
    } catch {
      // 파일이 사라졌으면 마지막으로 알던 내용을 준다
    }
  }
  const { notice, pendingFind } = state;
  state.notice = null;
  state.pendingFind = null;
  return {
    filePath: state.filePath,
    kind: state.kind,
    name: state.name,
    content,
    notice,
    windowId: state.id,
    untitledId: state.untitledId,
    bookMode: settings.get("bookMode"),
    pageView: settings.get("pageView"),
    memoMode: settings.get("memoMode"),
    autoSave: settings.get("autoSave"),
    pageSetup: pageSetupOf(state),
    docStyle: docStyleOf(state),
    userName: userNameOf(),
    find: pendingFind || null,
    sidebar: sidebarStatusOf(state.host),
  };
});

// Ctrl+휠 확대·축소 (preload.cjs가 휠을 모아 한 단계씩 보낸다)
ipcMain.on("view:zoom", (event, step) => zoomContents(event.sender, step > 0 ? 1 : -1));

// 사용자 이름 (메모를 쓴 사람). 빈 값이면 컴퓨터 사용자 이름으로 돌아간다. 열린 모든 문서에 알린다.
ipcMain.handle("settings:user-name", (_event, name) => {
  settings.set("userName", typeof name === "string" ? name.trim().slice(0, 40) : "");
  const value = userNameOf();
  for (const state of documents.values()) state.contents.send("settings:user-name", value);
  return value;
});

ipcMain.on("doc:dirty", (event, dirty) => {
  const state = stateOf(event);
  if (!state || state.dirty === !!dirty) return;
  state.dirty = !!dirty;
  updateTitle(state);
});

// auto: 자동 저장. 다른 프로그램이 고친 파일이면 덮어쓸지 묻지 않고 { conflict: true }를 돌려준다 (화면이 자동 저장을 멈춘다)
ipcMain.handle("doc:save", async (event, { content, saveAs, auto = false }) => {
  const state = stateOf(event);
  if (!state || typeof content !== "string") return null;
  // 자동 저장은 파일로 저장한 문서만 (저장 창을 띄우지 않는다)
  if (auto && (!state.filePath || saveAs)) return null;
  let target = state.filePath;
  if (!target || saveAs) {
    const result = await dialog.showSaveDialog(state.win, {
      title: saveAs ? "다른 이름으로 저장" : "저장",
      defaultPath: target || path.join(documentsDir(), `${state.name || "제목 없음"}.${kindExtension(state.kind)}`),
      filters: SAVE_FILTERS[state.kind],
    });
    if (result.canceled || !result.filePath) return null;
    target = result.filePath;
    // 다른 창에서 열어 둔 파일에 덮어쓰면 두 창이 서로의 저장을 지운다
    const other = [...documents.values()].find((item) => item !== state && samePath(item.filePath, target));
    if (other) return { error: `'${path.basename(target)}'은(는) 다른 탭에서 열려 있어요. 그 탭을 닫거나 다른 이름을 골라 주세요.` };
  }
  // 연 뒤에 다른 프로그램(동기화 폴더, 다른 편집기)이 파일을 고쳤으면 덮어쓰기 전에 묻는다
  if (samePath(target, state.filePath) && state.mtimeMs != null) {
    const current = await fs.promises.stat(target).catch(() => null);
    const changed =
      current &&
      Math.abs(current.mtimeMs - state.mtimeMs) > 1 &&
      (await readTextFile(target).then((doc) => doc.content !== state.diskContent, () => true));
    if (changed && auto) return { conflict: "changed" };
    // 자동 저장은 지워졌거나 옮겨진 파일을 옛 자리에 말없이 다시 만들지 않는다
    if (!current && auto) return { conflict: "missing" };
    if (changed) {
      const { response } = await dialog.showMessageBox(state.win, {
        type: "warning",
        message: `'${path.basename(target)}'을(를) 다른 프로그램이 고쳤어요.`,
        detail: "덮어쓰면 다른 프로그램에서 고친 내용이 사라져요. 다른 이름으로 저장하면 두 내용을 모두 남길 수 있어요.",
        buttons: ["덮어쓰기", "취소"],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      });
      if (response !== 0) return null;
    }
  }
  let written;
  beginSave(state);
  try {
    written = await writeTextFile(target, content, state.format);
  } catch (error) {
    endSave(state);
    return { error: `저장하지 못했어요. ${errorReason(error)}` };
  }
  const moved = !samePath(target, state.filePath);
  // 다른 폴더로 저장했으면 문서 옆 그림(images/…)도 함께 복사해 새 문서에서도 보이게 한다
  const copiedImages =
    moved && state.filePath ? await copyDocumentImages(content, path.dirname(state.filePath), path.dirname(target)).catch((error) => { endSave(state); throw error; }) : 0;
  Object.assign(state, { filePath: target, name: null, dirty: false, mtimeMs: written.mtimeMs, diskContent: content.replace(/\r\n/g, "\n") });
  endSave(state);
  if (moved) {
    state.missingNotified = false;
    state.externalNotified = null;
    watchDocument(state);
  }
  // 새 문서·다른 이름으로 저장한 마크다운에 고른 편집 용지를 그 파일 이름으로 기억한다
  if (state.kind === "markdown" && state.pageSetup) settings.setDocumentPage(target, state.pageSetup);
  if (state.kind === "markdown" && state.docStyle) settings.setDocumentStyle(target, state.docStyle);
  updateTitle(state);
  rememberRecent(target);
  return { filePath: target, copiedImages };
});

ipcMain.handle("image:save", async (event, image) => {
  const state = stateOf(event);
  if (!state?.filePath) return { error: "NO_DOCUMENT_PATH" };
  try {
    return { src: await saveDocumentImage(state.filePath, image) };
  } catch (error) {
    return { error: `이미지를 저장하지 못했어요. ${errorReason(error)}` };
  }
});

// 하위 문서: 이 문서 옆 "문서 이름" 폴더에 새 문서를 만든다 (subpages.cjs). 화면이 링크를 넣고 저장한 뒤 탭으로 연다.
ipcMain.handle("doc:create-subpage", async (event, title) => {
  const state = stateOf(event);
  if (!state || typeof title !== "string") return null;
  if (!state.filePath || state.kind !== "markdown") return { error: "하위 문서는 저장한 마크다운 문서에서 만들 수 있어요." };
  try {
    const { filePath, href, title: name } = await createSubpage(state.filePath, title);
    return { filePath, href, title: name };
  } catch (error) {
    return { error: `하위 문서를 만들지 못했어요. ${errorReason(error)}` };
  }
});

// 내보내기: format "html" | "pdf". html은 내보낼 HTML 전체(마크다운 문서는 화면이 만든 것, HTML 문서는 지금 내용)다.
ipcMain.handle("page:set", (event, { setup, asDefault }) => {
  const state = stateOf(event);
  if (!state || !setup || typeof setup !== "object") return false;
  state.pageSetup = setup;
  if (state.kind === "markdown" && state.filePath) settings.setDocumentPage(state.filePath, setup);
  if (asDefault) settings.set("pageSetup", setup);
  return true;
});

// 문서 서식: 마크다운 문서만. 이 파일에 기억하고, asDefault면 새 문서 기본값으로도 쓴다 (원문은 바꾸지 않는다)
ipcMain.handle("style:set", (event, { style, asDefault }) => {
  const state = stateOf(event);
  if (!state || state.kind !== "markdown" || !style || typeof style !== "object") return false;
  state.docStyle = style;
  if (state.filePath) settings.setDocumentStyle(state.filePath, style);
  if (asDefault) settings.set("docStyle", style);
  return true;
});

ipcMain.on("settings:page-view", (_event, enabled) => menuActions.setPageView(!!enabled));
// 문서 화면의 메모장 모드 단추 (본문 옆에 떠 있는 단추, 상태 표시줄)
ipcMain.on("settings:memo-mode", (_event, enabled) => menuActions.setMemoMode(!!enabled));

ipcMain.handle("doc:export", async (event, { format, html, fontCss, pageSetup }) => {
  const state = stateOf(event);
  if (!state || !EXPORT_FILTERS[format] || typeof html !== "string") return null;
  const baseDir = state.filePath ? path.dirname(state.filePath) : null;
  const stem = state.filePath ? path.basename(state.filePath, path.extname(state.filePath)) : state.name || "제목 없음";
  const suggested = `${stem}${state.kind === "html" && format === "html" ? "-한파일" : ""}.${format}`;
  const result = await dialog.showSaveDialog(state.win, {
    title: format === "pdf" ? "PDF로 내보내기" : "HTML로 내보내기",
    defaultPath: path.join(baseDir || documentsDir(), suggested),
    filters: EXPORT_FILTERS[format],
  });
  if (result.canceled || !result.filePath) return null;
  if (state.filePath && samePath(result.filePath, state.filePath)) return { error: "지금 편집 중인 파일에는 내보낼 수 없어요. 다른 이름을 골라 주세요." };
  // PDF는 몇 초 걸린다. 만드는 중임을 알린다.
  if (format === "pdf") state.contents.send("app:toast", { message: "PDF를 만드는 중이에요…", type: "info" });
  try {
    const single = await inlineLocalAssets(html, baseDir);
    if (format === "html") await fs.promises.writeFile(result.filePath, single, "utf8");
    else {
      const pdf = await renderPdf(single, { baseUrl: baseDir && assetBaseUrl(baseDir), fontCss, page: pageSetup });
      await fs.promises.writeFile(result.filePath, pdf);
    }
  } catch (error) {
    return { error: `내보내지 못했어요. ${errorReason(error)}` };
  }
  return { filePath: result.filePath };
});

// 인쇄 (Ctrl+P): PDF 내보내기와 같은 HTML·용지로 인쇄 창을 띄운다.
// WENOTE_PRINT_TO_PDF가 있으면(점검용, 개발 실행에서만) 인쇄 창 대신 그 경로에 PDF로 찍는다.
ipcMain.handle("doc:print", async (event, { html, fontCss, pageSetup }) => {
  const state = stateOf(event);
  if (!state || typeof html !== "string") return null;
  const baseDir = state.filePath ? path.dirname(state.filePath) : null;
  const title = state.filePath ? path.basename(state.filePath, path.extname(state.filePath)) : state.name || "제목 없음";
  try {
    const single = await inlineLocalAssets(html, baseDir);
    const toPdf = !app.isPackaged ? process.env.WENOTE_PRINT_TO_PDF : undefined;
    return await printDocument(single, { baseUrl: baseDir && assetBaseUrl(baseDir), fontCss, page: pageSetup, title, toPdf });
  } catch (error) {
    return { error: `인쇄하지 못했어요. ${errorReason(error)}` };
  }
});

ipcMain.handle("doc:open-paths", (event, paths, options) => {
  const state = stateOf(event);
  const find = typeof options?.find === "string" ? options.find : null;
  if (Array.isArray(paths) && paths.length) return openPaths(paths.filter((item) => typeof item === "string"), state, { find });
  return undefined;
});

// 사이드바 (sidebar/Sidebar.jsx): 폴더 하나의 문서·하위 폴더 목록.
// 낯선 네트워크 서버의 폴더는 읽지 않는다 (읽기만 해도 Windows가 그 서버에 로그인 정보를 보낸다, isReachablePath).
ipcMain.handle("folder:list", (_event, dir) => {
  if (typeof dir !== "string" || !path.isAbsolute(dir)) return { error: "폴더를 찾지 못했어요." };
  if (!isReachablePath(dir)) return { error: "이 폴더는 볼 수 없어요." };
  return listFolder(dir);
});

// 사이드바의 "폴더에서 찾기": dir 아래 문서에서 글자를 찾는다
// 창(탭)마다 마지막 찾기 번호. 새로 찾기 시작하면 그 창의 앞 찾기는 멈춘다 (치는 동안 찾기가 쌓이지 않게).
const folderSearchGeneration = new Map();
ipcMain.handle("folder:search", (event, { dir, query } = {}) => {
  if (typeof dir !== "string" || !isReachablePath(dir)) return { error: "이 폴더에서는 찾을 수 없어요." };
  if (typeof query !== "string" || query.length > 200) return { results: [], truncated: false };
  const sender = event.sender.id;
  if (!folderSearchGeneration.has(sender)) event.sender.once("destroyed", () => folderSearchGeneration.delete(sender));
  const generation = (folderSearchGeneration.get(sender) || 0) + 1;
  folderSearchGeneration.set(sender, generation);
  return searchFolder(dir, query, readTextFile, { shouldStop: () => folderSearchGeneration.get(sender) !== generation });
});

// 사이드바의 "이름 바꾸기": 먼저 계획(무엇이 바뀌는지)을 보여 주고, 확인을 받으면 바꾼다.
// 계획은 메인이 쥐고 있고 화면에는 표(token)만 준다 (화면이 바꿀 파일 목록을 마음대로 보내지 못하게).
const renamePlans = new Map();
/** 이름 바꾸기로 바뀌는(이름이 바뀌거나 링크가 고쳐지는) 열린 문서들 */
const renameAffected = (plan) => {
  const mapPath = createPathMap(plan.from, plan.to, plan.folderFrom, plan.folderTo);
  return [...documents.values()].filter(
    (state) => state.filePath && (mapPath(state.filePath) || plan.edits.some((edit) => samePath(edit.file, state.filePath)))
  );
};
/** 바뀔 문서 가운데 저장하지 않은 고친 내용이 있는 것의 이름 */
const unsavedAmong = async (states) => {
  const names = [];
  for (const state of states) if (state.dirty || (await askDirty(state))) names.push(path.basename(state.filePath));
  return names;
};

/** 옮기기(이름 바꾸기·끌어 옮기기) 계획을 화면에 보여 줄 모양으로. 계획은 메인이 쥐고 화면에는 표(token)만 준다 */
const describeRelocate = async (plan, scopeRoot) => {
  const token = crypto.randomUUID();
  renamePlans.clear();
  renamePlans.set(token, plan);
  return {
    token,
    from: path.basename(plan.from),
    to: path.basename(plan.to),
    // 끌어 옮기기: 옮겨 갈 폴더 (작업 폴더 기준)
    toFolder: path.relative(scopeRoot, path.dirname(plan.to)) || path.basename(scopeRoot),
    isFolder: !!plan.isFolder,
    folderFrom: !plan.isFolder && plan.folderFrom ? path.basename(plan.folderFrom) : null,
    folderTo: !plan.isFolder && plan.folderTo ? path.basename(plan.folderTo) : null,
    edits: plan.edits.map((edit) => ({ name: path.relative(scopeRoot, edit.file), count: edit.count })),
    // 다시 저장하면 글자가 바뀔 파일(예전 인코딩·줄바꿈 섞임)은 링크를 고치지 않는다
    skipped: plan.skipped.map((item) => ({ name: path.relative(scopeRoot, item.file), reason: item.reason })),
    truncated: plan.truncated,
    unsaved: await unsavedAmong(renameAffected(plan)),
  };
};

/** 사이드바가 다루는 경로인지: 작업 폴더 안(작업 폴더 자신은 빼고 싶으면 strict) */
const insideWorkspace = (scopeRoot, target, { strict = false } = {}) =>
  typeof target === "string" && typeof scopeRoot === "string" && path.isAbsolute(target) && path.isAbsolute(scopeRoot) &&
  isReachablePath(target) && isReachablePath(scopeRoot) && isInside(scopeRoot, target) && !(strict && samePath(path.resolve(scopeRoot), path.resolve(target)));

ipcMain.handle("folder:rename-plan", async (_event, { filePath, name, scopeRoot } = {}) => {
  if (typeof filePath !== "string" || typeof name !== "string" || typeof scopeRoot !== "string") return { error: "이름을 바꿀 수 없어요." };
  if (!path.isAbsolute(filePath) || !path.isAbsolute(scopeRoot) || !isReachablePath(filePath) || !isReachablePath(scopeRoot)) {
    return { error: "이 문서는 이름을 바꿀 수 없어요." };
  }
  if (!name.trim()) return { error: "새 이름을 적어 주세요." };
  const plan = await planRename({ filePath, name, scopeRoot });
  if (plan.error) return plan;
  return describeRelocate(plan, scopeRoot);
});

// 사이드바에서 끌어 옮기기: 문서(하위 문서 폴더 함께)·폴더를 다른 폴더로. 이름 바꾸기와 같은 범위의 링크를 고친다
ipcMain.handle("folder:move-plan", async (_event, { filePath, destDir, scopeRoot } = {}) => {
  if (!insideWorkspace(scopeRoot, filePath, { strict: true }) || !insideWorkspace(scopeRoot, destDir)) return { error: "이 폴더로는 옮길 수 없어요." };
  const plan = await planMove({ filePath, destDir, scopeRoot });
  if (plan.error) return plan;
  return describeRelocate(plan, scopeRoot);
});

ipcMain.handle("folder:rename-apply", async (_event, token) => {
  const plan = renamePlans.get(token);
  renamePlans.delete(token);
  if (!plan) return { error: "이름 바꾸기를 처음부터 다시 해 주세요." };
  const affected = renameAffected(plan);
  const unsaved = await unsavedAmong(affected);
  if (unsaved.length) return { error: `저장하지 않은 고친 내용이 있어요: ${unsaved.join(", ")}. 저장한 뒤에 다시 해 주세요.` };
  // 이름을 바꾸는 동안 파일 지켜보기가 "지워짐"·"바뀜"으로 알리지 않게 잠시 멈춘다
  affected.forEach(unwatchDocument);
  let result;
  try {
    result = await applyRename(plan);
  } catch (error) {
    affected.forEach(watchDocument);
    const reason = error.code === "EACCES" || error.code === "EPERM" || error.code === "EBUSY" ? "다른 프로그램이 쓰고 있거나 바꿀 권한이 없어요." : error.code === "EINVAL" ? "폴더를 자기 안으로 옮길 수 없어요." : error.message;
    return { error: `옮기지 못했어요. 원래 파일은 그대로예요. ${reason}` };
  }
  try {
    return await finishRename(plan, affected, result);
  } finally {
    // 뒤처리 중에 무엇이 실패해도 지켜보기를 꺼 둔 채 두지 않는다 (그러면 AI가 고친 것이 그 탭에 들어오지 않는다)
    for (const state of affected) if (!state.closed && !state.watcher) watchDocument(state);
  }
});

const finishRename = async (plan, affected, result) => {
  const mapPath = createPathMap(plan.from, plan.to, plan.folderFrom, plan.folderTo);
  // 닫은 탭 다시 열기 목록도 새 자리로 (옮긴 문서를 다시 열 수 있게)
  for (const host of hosts.values()) host.closedPaths = (host.closedPaths || []).map((filePath) => mapPath(filePath) || filePath);
  // 바뀐 문서(하위 문서 포함)에 기억한 편집 용지·문서 서식, 최근 파일도 새 이름으로 옮긴다 (열려 있지 않은 문서도)
  const moveKeys = (key) => {
    const value = settings.get(key) || {};
    settings.set(key, Object.fromEntries(Object.entries(value).map(([filePath, item]) => [mapPath(filePath) || filePath, item])));
  };
  moveKeys("documentPages");
  moveKeys("documentStyles");
  settings.set("recentFiles", (settings.get("recentFiles") || []).map((filePath) => mapPath(filePath) || filePath));
  refreshMenu();
  for (const state of affected) {
    const moved = mapPath(state.filePath);
    if (moved) state.filePath = moved;
    // 저장한 문서들이므로 바뀐 파일을 다시 불러온다 (새 이름·고친 링크)
    try {
      const doc = await loadDocument(state.filePath);
      Object.assign(state, { content: doc.content, diskContent: doc.content, mtimeMs: doc.mtimeMs, format: doc.format });
      if (!state.contents.isDestroyed()) {
        state.contents.send("doc:load", {
          filePath: state.filePath,
          kind: state.kind,
          content: doc.content,
          pageSetup: pageSetupOf(state),
          docStyle: docStyleOf(state),
          notice: null,
        });
      }
    } catch {
      // 다시 읽지 못하면 파일 지켜보기가 알린다
    }
    watchDocument(state);
    updateTitle(state);
  }
  notifyFilesChanged();
  return { to: path.basename(plan.to), updated: result.updated, failed: result.failed.map((file) => path.basename(file)) };
};

// 사이드바의 "새 문서": 그 폴더에 새 마크다운 문서를 만들고 탭으로 연다. { filePath } 또는 { error }
ipcMain.handle("folder:new-document", async (event, { dir, title } = {}) => {
  const state = stateOf(event);
  if (typeof dir !== "string" || !path.isAbsolute(dir) || !isReachablePath(dir)) return { error: "이 폴더에는 만들 수 없어요." };
  try {
    const { filePath } = await createPage(dir, typeof title === "string" ? title : "");
    await openPaths([filePath], state);
    return { filePath };
  } catch (error) {
    return { error: `새 문서를 만들지 못했어요. ${errorReason(error, { place: "이 폴더" })}` };
  }
});

// 빠르게 열기(Ctrl+Shift+P)·노트 링크 고르기: 작업 폴더(없으면 이 문서의 폴더) 아래 문서
ipcMain.handle("folder:documents", async (event) => {
  const state = stateOf(event);
  const root = state?.host?.workspace || (state?.filePath ? path.dirname(state.filePath) : null);
  if (!root || !isReachablePath(root)) return { root: null, files: [], truncated: false };
  const { files, truncated } = await listDocumentsUnder(root);
  return { root, rootName: path.basename(root) || root, files, truncated };
});

// 사이드바의 "새 폴더": 그 폴더 안에 새 폴더를 만든다 (같은 이름이 있으면 번호). { dirPath } 또는 { error }
ipcMain.handle("folder:new-folder", async (event, { dir, name } = {}) => {
  const host = stateOf(event)?.host;
  if (!host?.workspace || !insideWorkspace(host.workspace, dir)) return { error: "이 폴더에는 만들 수 없어요." };
  try {
    const dirPath = await createFolder(dir, typeof name === "string" ? name : "");
    notifyFilesChanged();
    return { dirPath, name: path.basename(dirPath) };
  } catch (error) {
    return { error: `폴더를 만들지 못했어요. ${errorReason(error, { place: "이 폴더" })}` };
  }
});

// 사이드바의 "지우기": 먼저 무엇이 사라지는지 보여 주고(계획), 확인을 받으면 휴지통으로 보낸다.
// 저장하지 않은 고친 내용이 있는 문서가 걸리면 지우지 않는다. 열린 문서(저장한 것)는 탭을 닫는다.
// 하위 문서가 딸린 문서는 문서만 지우고 하위 문서 폴더는 그대로 둔다 (잃는 것이 없게).
const deletePlans = new Map();
const deleteAffected = (plan) =>
  [...documents.values()].filter((state) => state.filePath && (samePath(state.filePath, plan.path) || (plan.kind === "folder" && isInside(plan.path, state.filePath))));
ipcMain.handle("folder:delete-plan", async (_event, { target, scopeRoot } = {}) => {
  if (!insideWorkspace(scopeRoot, target, { strict: true })) return { error: "이것은 지울 수 없어요. 작업 폴더 안의 문서와 폴더만 지워요." };
  const plan = await planDelete(target);
  if (plan.error) return plan;
  const token = crypto.randomUUID();
  deletePlans.clear();
  deletePlans.set(token, plan);
  const affected = deleteAffected(plan);
  return {
    token,
    kind: plan.kind,
    name: path.basename(plan.path),
    files: plan.files ?? 0,
    folders: plan.folders ?? 0,
    truncated: !!plan.truncated,
    subpageFolder: plan.subpageFolder ? path.basename(plan.subpageFolder) : null,
    open: affected.map((state) => path.basename(state.filePath)),
    unsaved: await unsavedAmong(affected),
    // 데스크톱은 휴지통으로 보내므로 되살릴 수 있다
    trash: true,
  };
});
ipcMain.handle("folder:delete-apply", async (_event, token) => {
  const plan = deletePlans.get(token);
  deletePlans.delete(token);
  if (!plan) return { error: "지우기를 처음부터 다시 해 주세요." };
  const affected = deleteAffected(plan);
  const unsaved = await unsavedAmong(affected);
  if (unsaved.length) return { error: `저장하지 않은 고친 내용이 있어요: ${unsaved.join(", ")}. 저장하거나 닫은 뒤에 지워 주세요.` };
  affected.forEach(unwatchDocument);
  try {
    await shell.trashItem(plan.path);
  } catch (error) {
    affected.forEach(watchDocument);
    return { error: `휴지통으로 보내지 못했어요. ${errorReason(error)}` };
  }
  settings.set("recentFiles", (settings.get("recentFiles") || []).filter((filePath) => !samePath(filePath, plan.path) && !(plan.kind === "folder" && isInside(plan.path, filePath))));
  refreshMenu();
  // 지운 문서의 탭은 닫는다 (저장한 문서라 잃는 것이 없다). 닫기 확인을 묻지 않게 바로 없앤다
  for (const state of affected) destroyTab(state, { forget: true });
  for (const host of hosts.values()) host.closedPaths = (host.closedPaths || []).filter((filePath) => !samePath(filePath, plan.path) && !(plan.kind === "folder" && isInside(plan.path, filePath)));
  notifyFilesChanged();
  return { name: path.basename(plan.path), kind: plan.kind };
});

// ── GitHub 저장소 (파일 → GitHub 저장소) ─────────────────────────────
// 폴더 하나를 저장소 하나와 잇고, 토큰으로 올리고 내려받는다. 로그인·로그아웃은 없다 (연결을 모두 풀면 토큰도 지운다).

const githubSyncing = new Set();
const repoLabel = (link) => `${link.owner}/${link.repo}`;
const describeLink = (link) => link && { folder: link.folder, name: path.basename(link.folder), repo: repoLabel(link), branch: link.branch };
const syncErrorMessage = (error, fallback) => {
  if (error instanceof SyncError) return error.message;
  if (error?.code === "EACCES" || error?.code === "EPERM" || error?.code === "EBUSY") return `${fallback} 다른 프로그램이 파일을 쓰고 있거나 쓸 권한이 없어요.`;
  return `${fallback} ${error?.message || ""}`.trim();
};

/** 이 문서(또는 폴더)가 든 연결과, 연결 창에 처음 보일 폴더 */
ipcMain.handle("github:info", (_event, target) => {
  const link = typeof target === "string" && path.isAbsolute(target) ? github.linkFor(target) : null;
  let folder = link?.folder || null;
  if (!folder && typeof target === "string" && path.isAbsolute(target)) {
    try {
      folder = fs.statSync(target).isDirectory() ? target : path.dirname(target);
    } catch {
      folder = path.dirname(target);
    }
  }
  return { link: describeLink(link), folder, hasToken: github.hasToken() };
});

ipcMain.handle("github:pick-folder", async (event, current) => {
  const result = await dialog.showOpenDialog(stateOf(event)?.win, {
    title: "GitHub 저장소와 주고받을 폴더",
    buttonLabel: "이 폴더 고르기",
    defaultPath: typeof current === "string" && current ? current : documentsDir(),
    properties: ["openDirectory", "createDirectory"],
  });
  return result.canceled || !result.filePaths.length ? null : result.filePaths[0];
});

/** 폴더와 저장소를 잇는다. 토큰을 비워 두면 넣어 둔 토큰을 쓴다. 저장소에 쓸 수 있는지 확인한 뒤에만 기억한다 */
ipcMain.handle("github:connect", async (_event, { folder, repo, branch, token } = {}) => {
  if (typeof folder !== "string" || !path.isAbsolute(folder)) return { error: "폴더를 골라 주세요." };
  try {
    if (!fs.statSync(folder).isDirectory()) return { error: "폴더를 골라 주세요." };
  } catch {
    return { error: "폴더를 찾지 못했어요." };
  }
  const parsed = parseRepo(repo);
  if (!parsed) return { error: "저장소를 'owner/저장소 이름' 또는 GitHub 주소로 적어 주세요." };
  const newToken = typeof token === "string" ? token.trim() : "";
  const useToken = newToken || github.token();
  if (!useToken) return { error: "GitHub 토큰을 넣어 주세요." };
  if (newToken && !safeStorage.isEncryptionAvailable()) return { error: "이 컴퓨터에서는 토큰을 안전하게 보관할 수 없어요." };
  const client = createGitHubClient({ token: useToken, ...parsed, fetch: net.fetch });
  try {
    const info = await client.repoInfo();
    if (!info.canPush) return { error: "이 토큰으로는 저장소에 올릴 수 없어요. 토큰에 Contents 읽기·쓰기 권한을 주세요." };
    const useBranch = (typeof branch === "string" && branch.trim()) || info.defaultBranch;
    const head = await client.head(useBranch);
    // 파일이 너무 많은 폴더(드라이브 맨 위 등)는 연결 전에 막는다
    await scanFolder(folder);
    github.setLink({ folder, ...parsed, branch: useBranch });
    if (newToken) github.setToken(newToken);
    sendSidebarAll();
    return { link: describeLink(github.linkFor(folder)), empty: !head };
  } catch (error) {
    return { error: syncErrorMessage(error, "연결하지 못했어요.") };
  }
});

/** 연결 안내 문서를 연다 (연결 창의 링크) */
ipcMain.handle("github:open-guide", (event) => openGitHubGuide(stateOf(event)));

/** 연결을 푼다 (폴더의 파일과 GitHub 저장소는 그대로). 마지막 연결이면 토큰도 지운다 */
ipcMain.handle("github:disconnect", (_event, folder) => {
  if (typeof folder !== "string") return { error: "연결을 찾지 못했어요." };
  github.removeLink(folder);
  sendSidebarAll();
  return { ok: true, hasToken: github.hasToken() };
});

/** 올리기("upload": 먼저 받아 합친 뒤 올린다) 또는 내려받기("download") */
ipcMain.handle("github:sync", async (event, { filePath, direction } = {}) => {
  if (direction !== "upload" && direction !== "download") return { error: "알 수 없는 요청이에요." };
  const link = typeof filePath === "string" && path.isAbsolute(filePath) ? github.linkFor(filePath) : null;
  if (!link) return { needsSetup: true };
  const token = github.token();
  if (!token) return { needsSetup: true, error: "넣어 둔 GitHub 토큰을 읽지 못했어요. 토큰을 다시 넣어 주세요." };
  const busyKey = link.folder.toLowerCase();
  if (githubSyncing.has(busyKey)) return { error: "이 폴더는 지금 주고받는 중이에요." };
  // 저장하지 않은 내용은 올라가지 않고, 받은 파일이 덮을 수도 있으니 먼저 저장하게 한다
  const unsaved = await unsavedAmong([...documents.values()].filter((state) => state.filePath && isInside(link.folder, state.filePath)));
  if (unsaved.length) return { error: `저장하지 않은 고친 내용이 있어요: ${unsaved.join(", ")}. 저장한 뒤에 다시 해 주세요.` };

  const win = stateOf(event)?.win;
  githubSyncing.add(busyKey);
  try {
    const result = await syncFolder({
      link,
      client: createGitHubClient({ token, owner: link.owner, repo: link.repo, fetch: net.fetch }),
      direction,
      // 내 쪽에서 지우는 파일은 휴지통으로 보낸다 (GitHub 기록에도 남아 있다)
      trash: (abs) => shell.trashItem(abs),
      confirmDelete: async ({ side, paths, total }) => {
        const { response } = await dialog.showMessageBox(win, {
          type: "warning",
          message: side === "local" ? `GitHub에서 지운 파일 ${paths.length}개를 이 컴퓨터에서도 지울까요?` : `이 컴퓨터에서 지운 파일 ${paths.length}개를 GitHub에서도 지울까요?`,
          detail:
            `${side === "local" ? "이 폴더" : "저장소"} 파일 ${total}개 가운데 ${paths.length}개예요. 폴더를 잘못 골랐거나 동기화 폴더가 비어 보이는 것일 수 있어요.\n\n` +
            paths.slice(0, 12).join("\n") +
            (paths.length > 12 ? `\n그 밖에 ${paths.length - 12}개` : ""),
          buttons: ["지우기", "그만두기"],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
        });
        return response === 0;
      },
      saveBase: (base) => github.setBase(link.folder, base),
    });
    const absOf = (key) => path.join(link.folder, ...key.split("/"));
    return {
      ok: true,
      direction,
      link: describeLink(link),
      downloaded: result.downloaded.length,
      removedLocal: result.removedLocal.length,
      uploaded: result.uploaded.length,
      removedRemote: result.removedRemote.length,
      copies: result.copies.map((item) => ({ path: item.path, copy: item.copy, copyFile: absOf(item.copy) })),
      restored: result.restored,
      kept: result.kept,
      skipped: result.skipped.map((item) => item.path),
    };
  } catch (error) {
    return { error: syncErrorMessage(error, direction === "upload" ? "올리지 못했어요." : "내려받지 못했어요.") };
  } finally {
    githubSyncing.delete(busyKey);
  }
});

ipcMain.on("shell:open-link", (event, url) => {
  const state = stateOf(event);
  if (typeof url === "string") openLink(url, state);
});

// 탭 줄 (tabsPreload.cjs)
ipcMain.on("tabs:ready", (event) => {
  const host = hostOfSender(event);
  sendTabs(host);
  if (!host) return;
  sendTabZoom(host);
  host.win.webContents.send("tabs:inset", host.layout?.inset || 0);
  host.win.webContents.send("tabs:sidebar", isSidebarVisible(host));
});
// 탭 줄 왼쪽 끝의 사이드바 열기 단추
ipcMain.on("tabs:toggle-sidebar", (event) => {
  const host = hostOfSender(event);
  if (host) toggleSidebar(host);
});

// 사이드바 (sidebarPreload.cjs). 문서 목록·찾기는 folder:list·folder:search를 함께 쓴다.
const sidebarTarget = (event) => {
  const host = hostOfSidebar(event);
  return host && !host.win.isDestroyed() ? { host, active: documents.get(host.activeId) } : {};
};
ipcMain.on("sidebar:ready", (event) => {
  const { host } = sidebarTarget(event);
  if (!host) return;
  sendSidebar(host);
  sendTabZoom(host);
});
ipcMain.on("sidebar:open", async (event, filePath, options) => {
  const { host, active } = sidebarTarget(event);
  if (!host || typeof filePath !== "string" || !path.isAbsolute(filePath) || !isDocumentPath(filePath)) return;
  const find = typeof options?.find === "string" ? options.find : null;
  await openPaths([filePath], active || null, { find });
  // 문서 위에 떠 있던 사이드바는 문서를 고르면 접는다
  if (host.sidebarMode === "overlay") setSidebarVisible(host, false);
});
ipcMain.on("sidebar:open-folder", (event) => {
  const { host } = sidebarTarget(event);
  if (host) openWorkspaceDialog(host);
});
ipcMain.on("sidebar:set-workspace", async (event, dir) => {
  const { host, active } = sidebarTarget(event);
  if (!host || typeof dir !== "string" || !path.isAbsolute(dir)) return;
  let found = false;
  try {
    found = (await fs.promises.stat(dir)).isDirectory();
  } catch {
    found = false;
  }
  if (found) {
    setWorkspace(host, dir);
    return;
  }
  settings.removeRecentWorkspace(dir);
  sendSidebar(host);
  active?.contents.send("app:toast", { message: `'${path.basename(dir)}' 폴더를 찾지 못했어요. 옮겼거나 지웠을 수 있어요.`, type: "warning" });
});
ipcMain.on("sidebar:close-workspace", (event) => {
  const { host } = sidebarTarget(event);
  if (host) setWorkspace(host, null);
});
ipcMain.on("sidebar:show-folder", (event, dir) => {
  const { host } = sidebarTarget(event);
  if (host?.workspace && typeof dir === "string" && path.isAbsolute(dir) && isInside(host.workspace, dir)) shell.openPath(dir);
});
// 이름을 묻는 창은 고른 탭의 문서 화면이 띄운다 (사이드바는 좁다)
ipcMain.on("sidebar:new-document", (event, { dir, name } = {}) => {
  const { active } = sidebarTarget(event);
  if (!active || typeof dir !== "string" || !path.isAbsolute(dir)) return;
  active.contents.send("folder:ask-new-document", { dir, name: typeof name === "string" ? name : path.basename(dir) });
  active.contents.focus();
});
ipcMain.on("sidebar:new-tab", (event) => {
  const { host } = sidebarTarget(event);
  if (host) openTab({}, host);
});
ipcMain.on("sidebar:rename", (event, target) => {
  const { host, active } = sidebarTarget(event);
  const { path: filePath, name } = target || {};
  if (!active || !host.workspace || typeof filePath !== "string" || typeof name !== "string") return;
  active.contents.send("folder:ask-rename", { path: filePath, name, kind: target?.kind === "folder" ? "folder" : "file", scopeRoot: host.workspace });
  active.contents.focus();
});
// 새 폴더·지우기·옮기기도 묻는 창은 고른 탭의 문서 화면이 띄운다
ipcMain.on("sidebar:new-folder", (event, { dir, name } = {}) => {
  const { host, active } = sidebarTarget(event);
  if (!active || !host.workspace || !insideWorkspace(host.workspace, dir)) return;
  active.contents.send("folder:ask-new-folder", { dir, name: typeof name === "string" ? name : path.basename(dir) });
  active.contents.focus();
});
ipcMain.on("sidebar:delete", (event, target) => {
  const { host, active } = sidebarTarget(event);
  const { path: filePath, name } = target || {};
  if (!active || !host.workspace || !insideWorkspace(host.workspace, filePath, { strict: true }) || typeof name !== "string") return;
  active.contents.send("folder:ask-delete", { path: filePath, name, scopeRoot: host.workspace });
  active.contents.focus();
});
ipcMain.on("sidebar:move", (event, target) => {
  const { host, active } = sidebarTarget(event);
  const { path: filePath, name, destDir } = target || {};
  if (!active || !host.workspace || !insideWorkspace(host.workspace, filePath, { strict: true }) || !insideWorkspace(host.workspace, destDir)) return;
  active.contents.send("folder:ask-move", { path: filePath, name, destDir, destName: path.basename(destDir), scopeRoot: host.workspace });
  active.contents.focus();
});
// 복제는 묻지 않는다 (새 파일만 생긴다)
ipcMain.on("sidebar:duplicate", async (event, filePath) => {
  const { host, active } = sidebarTarget(event);
  if (!host?.workspace || !insideWorkspace(host.workspace, filePath, { strict: true }) || !isDocumentPath(filePath)) return;
  try {
    const copy = await duplicateDocument(filePath);
    notifyFilesChanged();
    active?.contents.send("app:toast", { message: `'${path.basename(copy)}'(으)로 복제했어요.`, type: "success" });
  } catch (error) {
    active?.contents.send("app:toast", { message: `복제하지 못했어요. ${error.message}`, type: "error" });
  }
});
ipcMain.on("sidebar:copy-path", (event, filePath) => {
  const { host } = sidebarTarget(event);
  if (host?.workspace && insideWorkspace(host.workspace, filePath)) clipboard.writeText(filePath);
});
ipcMain.on("sidebar:find", (event, text) => {
  const { active } = sidebarTarget(event);
  if (active && typeof text === "string") active.contents.send("doc:find", text.slice(0, 200));
});
ipcMain.on("sidebar:github", (event, direction) => {
  const { active } = sidebarTarget(event);
  if (active && (direction === "upload" || direction === "download")) active.contents.send("menu:command", `github:${direction}`);
});
ipcMain.on("sidebar:toggle", (event) => {
  const { host } = sidebarTarget(event);
  if (host) toggleSidebar(host);
});
// 문서 화면 상태 줄의 "폴더" 단추
ipcMain.on("view:sidebar", (event) => {
  const state = stateOf(event);
  if (state) toggleSidebar(state.host);
});
// 폭 바꾸기: 사이드바 오른쪽 끝을 끄는 동안 마우스 자리로 폭을 정하고, 놓으면 기억한다 (모든 창이 같은 폭)
ipcMain.on("sidebar:resize", (event, phase) => {
  const { host } = sidebarTarget(event);
  if (!host) return;
  if (phase === "end") {
    if (host.dragWidth == null) return;
    settings.set("sidebarWidth", clampSidebarWidth(host.dragWidth));
    host.dragWidth = null;
    for (const each of hosts.values()) layoutTabs(each);
    return;
  }
  const cursor = screen.getCursorScreenPoint();
  const content = host.win.getContentBounds();
  let width = clampSidebarWidth(cursor.x - content.x);
  // 옆에 붙어 있으면 문서 화면 자리를 남긴다 (넘으면 떠 있는 사이드바로 바뀌어 버린다)
  if (host.sidebarMode !== "overlay") width = Math.min(width, Math.max(clampSidebarWidth(settings.get("sidebarWidth")), content.width - MIN_DOCUMENT_WIDTH));
  host.dragWidth = width;
  layoutTabs(host);
});
ipcMain.on("tabs:activate", (event, id) => {
  const host = hostOfSender(event);
  if (host) activateTab(host, id);
});
ipcMain.on("tabs:close", (event, id) => {
  const state = documents.get(id);
  if (state && state.host === hostOfSender(event)) requestCloseTab(state);
});
ipcMain.on("tabs:new", (event) => {
  const host = hostOfSender(event);
  if (host) openTab({}, host);
});
ipcMain.on("tabs:move", (event, id, index) => {
  const host = hostOfSender(event);
  const state = documents.get(id);
  if (!host || !state || state.host !== host || !Number.isInteger(index)) return;
  host.tabs = host.tabs.filter((tab) => tab !== state);
  host.tabs.splice(Math.max(0, Math.min(index, host.tabs.length)), 0, state);
  sendTabs(host);
});

/** 닫은 탭 다시 열기: 이 창에서 마지막으로 닫은 문서 (지웠거나 옮긴 파일은 건너뛴다) */
const reopenClosedTab = async (host) => {
  if (!host) return;
  while (host.closedPaths?.length) {
    const filePath = host.closedPaths.shift();
    if (!fs.existsSync(filePath)) continue;
    await openPaths([filePath], documents.get(host.activeId) || null);
    return;
  }
};

// 탭 오른쪽 클릭: 탭 줄은 문서 화면 뒤에 있어 화면 안 메뉴는 가려진다. 메인이 그 자리에 띄운다
ipcMain.on("tabs:context-menu", (event, id) => {
  const host = hostOfSender(event);
  const state = documents.get(id);
  if (!host || !state || state.host !== host) return;
  const others = host.tabs.filter((tab) => tab !== state);
  const right = host.tabs.slice(host.tabs.indexOf(state) + 1);
  const closeAll = (tabs) => tabs.forEach((tab) => requestCloseTab(tab));
  Menu.buildFromTemplate([
    { label: "탭 닫기", accelerator: "CmdOrCtrl+W", click: () => requestCloseTab(state) },
    { label: "다른 탭 닫기", enabled: others.length > 0, click: () => closeAll(others) },
    { label: "오른쪽 탭 닫기", enabled: right.length > 0, click: () => closeAll(right) },
    { type: "separator" },
    { label: "경로 복사", enabled: !!state.filePath, click: () => clipboard.writeText(state.filePath) },
    { label: isMac ? "Finder에서 보기" : "파일 위치 열기", enabled: !!state.filePath, click: () => shell.showItemInFolder(state.filePath) },
    { type: "separator" },
    { label: "닫은 탭 다시 열기", accelerator: "CmdOrCtrl+Shift+T", enabled: !!host.closedPaths?.length, click: () => reopenClosedTab(host) },
  ]).popup({ window: host.win });
});

// 서식 없이 붙여넣기를 편집기가 받지 않았다(원문 입력란·찾기 칸 등): 브라우저의 '서식 없이 붙여넣기'로 한다
ipcMain.on("doc:paste-match-style", (event) => {
  if (stateOf(event)) event.sender.pasteAndMatchStyle();
});

// 자동 보관 저장소 (preload.cjs의 drafts). 화면이 뜰 때 한 번 모두 읽고, 바뀔 때마다 바로 쓴다.
ipcMain.on("drafts:load-all", (event) => {
  event.returnValue = drafts.loadAll();
});
ipcMain.on("drafts:set", (_event, key, value) => {
  if (typeof key === "string" && typeof value === "string") drafts.set(key, value);
});
ipcMain.on("drafts:remove", (_event, key) => {
  if (typeof key === "string") drafts.remove(key);
});

// 닫기 전 확인(handleWindowClose)에 화면이 답한다: 입력을 모두 반영한 뒤 고친 내용이 있는지
ipcMain.on("window:close-check", (event, dirty, pendingDraftKey) => {
  const state = stateOf(event);
  if (state) finishCloseCheck(state, !!dirty, typeof pendingDraftKey === "string" ? pendingDraftKey : null);
});

// confirmed: 닫아도 된다. discardDraftKey: "저장 안 함"으로 닫을 때 지울 자동 보관본 키 (App.jsx의 draftKeyOf)
ipcMain.on("window:close", (event, confirmed, discardDraftKey) => {
  const state = stateOf(event);
  if (!state) return;
  if (!confirmed) {
    // 저장 창에서 취소했다
    cancelClosing(state.host);
    return;
  }
  if (typeof discardDraftKey === "string" && discardDraftKey) state.discardDraftKey = `editor-draft:${discardDraftKey}`;
  state.forceClose = true;
  requestCloseTab(state);
});

// ── 앱 ────────────────────────────────────────────────────────────────

/** wenote-asset 주소 → 절대 경로 (두 가지 모양 모두) */
const assetPathOf = (url) => {
  try {
    const decoded = decodeURIComponent(new URL(url).pathname);
    // 네트워크 경로: wenote-asset://local/UNC/서버/… 또는 wenote-asset://file/%2F%2F서버… (renderer/assetPaths.js)
    if (decoded.startsWith("/UNC/")) return path.resolve(`//${decoded.slice(5)}`);
    if (/^\/{3}[^/]/.test(decoded)) return path.resolve(decoded.slice(1));
    return path.resolve(decoded.replace(/^\/+(?=[a-zA-Z]:)/, ""));
  } catch {
    return null;
  }
};

/** 네트워크 경로(//서버/공유 또는 역슬래시 둘로 시작)의 서버 이름. 아니면 null */
const networkHostOf = (filePath) => {
  const match = /^[\\/]{2}([^\\/]+)/.exec(filePath || "");
  return match ? match[1].toLowerCase() : null;
};

/**
 * 네트워크 경로는 열어 둔 문서가 있는 서버의 것만 읽는다.
 * 문서에 적힌 낯선 서버 주소의 그림을 읽으면 Windows가 그 서버에 로그인 정보를 보낸다.
 */
const isReachablePath = (filePath) => {
  const host = networkHostOf(filePath);
  return (
    !host ||
    [...documents.values()].some((state) => networkHostOf(state.filePath) === host) ||
    // 사이드바에 연 작업 폴더도 사용자가 고른 곳이다
    [...hosts.values()].some((each) => networkHostOf(each.workspace) === host)
  );
};

// 새 문서 자동 보관본의 키 (editor/lib/localDrafts.js의 PREFIX + App.jsx의 draftKeyOf)
const UNTITLED_DRAFT_PREFIX = "editor-draft:desktop-untitled-";
const MAX_RECOVERY_WINDOWS = 5;

/** 앱이 켜질 때 남아 있는 새 문서 보관본 (그때는 열린 창이 없으니 모두 지난번 것이다) */
const orphanUntitledIds = () =>
  Object.keys(drafts.loadAll())
    .filter((key) => key.startsWith(UNTITLED_DRAFT_PREFIX))
    .map((key) => key.slice(UNTITLED_DRAFT_PREFIX.length))
    .slice(0, MAX_RECOVERY_WINDOWS);

const registerAssetProtocol = () => {
  protocol.handle(ASSET_SCHEME, async (request) => {
    const filePath = assetPathOf(request.url);
    if (!filePath) return new Response("잘못된 주소", { status: 400 });
    // 이미지·CSS·글꼴만 보여준다 (스크립트·HTML은 읽지 않는다)
    if (!isDocumentAssetPath(filePath)) return new Response("읽지 않는 파일", { status: 403 });
    if (!isReachablePath(filePath)) return new Response("다른 서버의 파일", { status: 403 });
    try {
      return await net.fetch(pathToFileURL(filePath).href);
    } catch {
      return new Response("없음", { status: 404 });
    }
  });
};

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  // Mac: Finder에서 파일을 열거나 Dock 아이콘에 끌어놓을 때 (앱이 켜지기 전에도 온다)
  app.on("open-file", (event, filePath) => {
    event.preventDefault();
    if (app.isReady()) openPaths([filePath], focusedState());
    else pendingOpen.push(filePath);
  });

  // 이미 켜져 있을 때 다시 실행하면(파일 더블 클릭 등) 이 앱에서 연다
  app.on("second-instance", (_event, argv, cwd) => {
    const files = filesFromArgv(argv, cwd);
    if (files.length) openPaths(files);
    else openTab();
  });

  app.on("before-quit", () => {
    quitting = true;
  });

  // 앱이 꺼지면 Claude 연결에 열린 문서가 없다고 알린다 (꺼진 채 남은 파일은 pid로도 걸러진다)
  app.on("will-quit", () => {
    clearTimeout(aiSessionTimer);
    fs.rmSync(aiSessionFile(), { force: true });
    aiBridge?.stop();
  });

  app.on("window-all-closed", () => {
    if (!isMac) app.quit();
  });

  app.on("activate", () => {
    if (app.isReady() && !hosts.size) createWindow();
  });

  app.whenReady().then(() => {
    if (process.platform === "win32") app.setAppUserModelId("kr.weniv.wenote");
    settings = createSettings(app.getPath("userData"));
    drafts = createDraftStore(path.join(app.getPath("userData"), "drafts"));
    github = createGitHubStore(app.getPath("userData"), {
      available: () => safeStorage.isEncryptionAvailable(),
      encrypt: (text) => safeStorage.encryptString(text),
      decrypt: (data) => safeStorage.decryptString(data),
    });
    // 편집기 테마는 아직 밝은 화면만 있다. 운영체제가 어두운 모드여도 본문 서식(prefers-color-scheme)이 섞이지 않게 한다.
    nativeTheme.themeSource = "light";
    registerAssetProtocol();
    refreshClaudeEntry();
    aiBridge = startBridge({
      userDataDir: app.getPath("userData"),
      handlers: { requestFolderAccess: (params) => folderAccess.request(params) },
      onReady: writeAiSession,
    });
    // 카메라·위치 같은 권한은 쓰지 않는다. 코드 복사 버튼용 클립보드 쓰기만 허용한다.
    session.defaultSession.setPermissionRequestHandler((contents, permission, callback, details) =>
      callback(permission === "clipboard-sanitized-write" ||
        (permission === "local-fonts" && documents.has(contents?.id) && details.isMainFrame && details.requestingUrl === contents.getURL()))
    );
    refreshMenu();
    refreshClaudeCodeState();
    const requested = [...pendingOpen, ...filesFromArgv(process.argv, process.cwd())];
    // 파일을 열라고 하지 않았으면 지난번 마지막 창에 열려 있던 파일을 다시 연다 (없어진 파일은 건너뛴다)
    const restored = requested.length ? [] : (settings.get("openFiles") || []).filter((filePath) => fs.existsSync(filePath));
    const files = requested.length ? requested : restored;
    // 지난번에 저장하지 않고 꺼진 새 문서가 있으면 그 탭을 다시 연다 (가운데에 "불러오기" 안내가 뜬다)
    const orphans = orphanUntitledIds();
    // 처음 켰을 때는 예제 문서(견본 도장 포함)를 연다
    let guide = null;
    if (!files.length && !orphans.length && !settings.get("guideShown")) {
      try {
        guide = prepareGuide();
        settings.set("guideShown", true);
      } catch {
        guide = null;
      }
    }
    const opening = guide ? [guide] : files;
    if (opening.length || orphans.length) {
      const host = createHost();
      orphans.forEach((untitledId) => addTab(host, { untitledId }));
      if (opening.length) openPaths(opening, host.tabs.length ? null : addTab(host));
    } else createWindow();
  });
}
