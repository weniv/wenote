// wenote 웹판 — 바깥 틀 (데스크톱 앱의 Electron 메인 프로세스 desktop/main/main.cjs를 브라우저로 옮긴 것)
//
// 브라우저 탭 하나가 데스크톱의 창 하나다. 위쪽에 메뉴 막대, 왼쪽에 사이드바(sidebar.html), 그 오른쪽 위에 탭 줄(tabs.html)을
// 두고, 문서 탭마다 문서 화면(doc.html)을 iframe으로 따로 띄운다. 세 화면은 데스크톱 앱의 화면 코드를 그대로 쓰고,
// 데스크톱에서 preload가 열어 주던 통로(window.wenote 등)는 frames/의 다리가 이 파일에 이어 준다.
//
// 파일은 사용자가 고른 폴더·파일만 읽고 쓴다 (File System Access API, vfs.js). 문서는 서버로 보내지 않는다.
// 파일을 읽고 쓰는 규칙(원래 줄바꿈·BOM·인코딩 지키기, 하위 문서, 그림, 이름 바꾸기와 링크 고치기)은
// 데스크톱의 desktop/main/*.cjs를 고치지 않고 그대로 쓴다 (vite.web.config.js가 node:fs를 브라우저용으로 바꿔 끼운다).
import "../../../desktop/renderer/fonts.css";
import "./shell.css";
import { nextLayout, printWindow, waitForResources } from "../../../desktop/renderer/print/pages.js";
import { version } from "../../../package.json";
import sidebarLayoutModule from "../../../desktop/main/sidebarLayout.cjs";
import textFileModule from "../../../desktop/main/textFile.cjs";
import imagesModule from "../../../desktop/main/images.cjs";
import exporterModule from "../../../desktop/main/exporter.cjs";
import subpagesModule from "../../../desktop/main/subpages.cjs";
import errorTextModule from "../../../desktop/main/errorText.cjs";
import folderTreeModule from "../../../desktop/main/folderTree.cjs";
import renameModule from "../../../desktop/main/renameDocument.cjs";
import fileOpsModule from "../../../desktop/main/fileOps.cjs";
import settingsModule from "../../../desktop/main/settings.cjs";
import path from "../node/path.js";
import fs, { MOVING_PREFIX } from "../node/fs.js";
import * as vfs from "./vfs.js";
import { drafts, loadDrafts } from "./drafts.js";
import { showMessage, showToast } from "./dialog.js";
import { DOWNLOAD_URL, createMenuBar, menuTemplate } from "./menu.js";
import { matchShortcut } from "./keys.js";
import { trackPageview } from "./analytics.js";
import { documentPolicyMeta, prependToDocument } from "../renderer/documentPolicy.js";

/** 은/는: 마지막 한글 글자에 받침이 있으면 "은" ("Claude Code 연결은", "Claude Code 열기는") */
const topicParticle = (word) => {
  const code = String(word).trim().charCodeAt(String(word).trim().length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 === 0 ? "는" : "은";
};

trackPageview();

const { MIN_DOCUMENT_WIDTH, clampSidebarWidth, isNarrowWindow, sidebarLayout, sidebarMode } = sidebarLayoutModule;
const { decodeBytes, documentKind, encodeBytes, isDocumentPath, kindExtension, newDocumentContent, readTextFile, untitledIdFor, untitledKind, writeTextFile } =
  textFileModule;
const { copyDocumentImages, isDocumentAssetPath, isImagePath, mimeTypeOf, saveDocumentImage } = imagesModule;
const { inlineLocalAssets, injectIntoHead } = exporterModule;
const { createPage, createSubpage } = subpagesModule;
const { errorReason } = errorTextModule;
const { listFolder, searchFolder } = folderTreeModule;
const { applyRename, createPathMap, planMove, planRename } = renameModule;
const { createFolder, duplicateDocument, listDocumentsUnder, planDelete } = fileOpsModule;
const { createSettings } = settingsModule;

const isMac = /Mac/i.test(navigator.platform || navigator.userAgent || "");
const SHELL_ID = crypto.randomUUID().replace(/-/g, "").slice(0, 12);
const supported = vfs.isSupported();
// 탭 줄 높이 (desktop/renderer/tabs/tabs.css의 .tabs와 같다)
const TAB_BAR_HEIGHT = 38;
const DEFAULT_FORMAT = { eol: "\n", bom: false };
const OPEN_TYPES = [
  {
    description: "문서 (마크다운·HTML·SVG)",
    accept: { "text/markdown": [".md", ".markdown", ".mdown", ".mkd"], "text/html": [".html", ".htm"], "image/svg+xml": [".svg"], "text/plain": [".txt"] },
  },
];
const SAVE_TYPES = {
  markdown: [{ description: "마크다운", accept: { "text/markdown": [".md"] } }, { description: "텍스트", accept: { "text/plain": [".txt"] } }],
  html: [{ description: "HTML", accept: { "text/html": [".html", ".htm"] } }],
  svg: [{ description: "SVG 그림", accept: { "image/svg+xml": [".svg"] } }],
};
// 내려받기로 저장할 때(파일을 바로 쓸 수 없는 브라우저)의 파일 형식
const DOWNLOAD_TYPES = { markdown: "text/markdown", html: "text/html", svg: "image/svg+xml" };
const STYLE_TYPES = { ".css": "text/css", ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf" };
// 예제 문서를 풀어 두는 곳: 브라우저 안 저장소(OPFS). 권한을 묻지 않고 읽고 쓸 수 있다.
const SAMPLE_ROOT = "wenote 예제";
// 다른 브라우저 탭에서 쓰고 있는 새 문서를 "남은 보관본"으로 잘못 열지 않게, 열린 새 문서를 가끔 적어 둔다
const LIVE_KEY = "wenote.live";
const LIVE_MS = 15000;
// 처음 켤 때 예제 문서를 받는 데 기다리는 시간 (start)
const GUIDE_TIMEOUT_MS = 8000;

const settings = createSettings("/__userdata");
const samePath = (a, b) => !!a && !!b && a === b;
const isInside = (dir, filePath) => !!dir && !!filePath && (filePath === dir || filePath.startsWith(`${dir.replace(/\/$/, "")}/`));

/** 문서 탭 번호 → 탭 하나의 문서 상태 */
const documents = new Map();
let nextTabId = 1;
// 데스크톱의 창(host) 하나. 웹판은 브라우저 탭 하나에 하나다.
const host = {
  tabs: [],
  activeId: null,
  workspace: null,
  overlayOpen: false,
  sidebarMode: null,
  shownMode: null,
  reveal: 0,
  slide: null,
  layout: null,
  dragWidth: null,
  closedIndex: 0,
};

// 화면 요소 (start에서 만든다)
let area;
let tabsFrame;
let sidebarFrame;
let menuBar;
// 탭 줄·사이드바 다리가 듣는 함수
const tabsBridge = { onUpdate: null, frameReady: false };
const sidebarBridge = { onState: null, pointerX: 0 };

const displayName = (state) => (state.filePath ? path.basename(state.filePath) : state.name || "제목 없음");
const activeState = () => documents.get(host.activeId);

/** 메모에 쓰는 사람 이름 (브라우저는 컴퓨터 사용자 이름을 모른다) */
const userNameOf = () => String(settings.get("userName") || "").trim();

/** 문서 화면에 알린다 (데스크톱의 webContents.send). 화면의 일이 이 함수 안에서 돌지 않게 다음 차례로 미룬다. */
const send = (state, channel, payload) => {
  if (!state || state.closed) return;
  setTimeout(() => {
    for (const listener of state.listeners?.get(channel) || []) {
      try {
        listener(payload);
      } catch (error) {
        console.error(`[wenote] ${channel} 처리 중 오류`, error);
      }
    }
  }, 0);
};

const notify = (message, type = "info") => {
  const state = activeState();
  if (state?.listeners?.get("app:toast")?.size) send(state, "app:toast", { message, type });
  else showToast(message, type);
};

const showError = (message, detail) => showMessage({ type: "error", message, detail, buttons: ["확인"] });

// ── 탭 줄·제목 ─────────────────────────────────────────────────────

const sendTabs = () => {
  sendSidebar();
  writeLive();
  tabsBridge.onUpdate?.({
    tabs: host.tabs.map((tab) => ({ id: tab.id, title: displayName(tab), dirty: tab.dirty, path: tab.filePath })),
    activeId: host.activeId,
  });
};

const updateTitle = (state) => {
  sendTabs();
  if (host.activeId !== state.id) return;
  document.title = `${state.dirty ? "● " : ""}${displayName(state)} - wenote`;
};

const refreshMenu = () => {
  menuBar?.update(
    menuTemplate({
      recentFiles: (settings.get("recentFiles") || []).map((filePath) => ({ path: filePath, name: path.basename(filePath), dir: path.dirname(filePath) })),
      bookMode: settings.get("bookMode"),
      pageView: settings.get("pageView"),
      memoMode: settings.get("memoMode"),
      autoSave: settings.get("autoSave"),
      supported,
      actions: menuActions,
    })
  );
};

const rememberRecent = (filePath) => {
  if (!filePath || isInside(`/${SAMPLE_ROOT}`, filePath)) return;
  settings.addRecent(filePath);
  refreshMenu();
};

const pageSetupOf = (state) =>
  state.pageSetup || (state.kind === "markdown" && settings.documentPage(state.filePath)) || settings.get("pageSetup");

const docStyleOf = (state) =>
  state.kind !== "markdown" ? null : state.docStyle || settings.documentStyle(state.filePath) || settings.get("docStyle") || null;

// ── 다른 프로그램이 고친 파일 알아채기 ─────────────────────────────────
// 브라우저는 폴더를 지켜볼 수 없으므로, 보고 있는 탭의 파일 수정 시각을 가끔(브라우저 탭으로 돌아올 때와 몇 초마다) 본다.
const CHECK_INTERVAL_MS = 4000;
const DIRTY_QUERY_TIMEOUT = 1500;
const dirtyQueries = new Map();
let dirtyQueryId = 0;

const askDirty = (state) =>
  new Promise((resolve) => {
    if (!state.listeners?.get("doc:dirty-query")?.size) {
      resolve(!!state.dirty);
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
    send(state, "doc:dirty-query", id);
  });

// 사이드바가 파일을 옮기거나 지우는 동안(폴더는 복사하고 지우느라 오래 걸린다) 열린 문서의 바깥 변경 확인을 멈춘다
let fileOpsBusy = 0;

const checkExternalChange = async (state) => {
  const { filePath } = state;
  if (!state || state.closed || !filePath || state.checkingExternal || fileOpsBusy || (await vfs.permissionOf(filePath)) !== "granted") return;
  state.checkingExternal = true;
  try {
    let current;
    try {
      current = await fs.promises.stat(filePath);
    } catch (error) {
      if (error.code !== "ENOENT" || state.missingNotified) return;
      state.missingNotified = true;
      send(state, "doc:external", { message: `'${path.basename(filePath)}' 파일이 지워졌거나 옮겨졌어요. 저장하면 이 자리에 다시 만들어요.` });
      return;
    }
    state.missingNotified = false;
    if (state.mtimeMs != null && Math.abs(current.mtimeMs - state.mtimeMs) <= 1) return;
    let doc;
    try {
      doc = await readTextFile(filePath);
    } catch {
      return;
    }
    if (state.filePath !== filePath || doc.content === state.diskContent) {
      state.mtimeMs = doc.mtimeMs;
      return;
    }
    if (state.dirty || (await askDirty(state))) {
      if (state.closed || state.externalNotified === doc.mtimeMs) return;
      state.externalNotified = doc.mtimeMs;
      send(state, "doc:external", { message: `다른 프로그램이 '${path.basename(filePath)}'을(를) 고쳤어요. 저장하면 덮어쓸지 물어요.` });
      return;
    }
    if (state.closed || state.filePath !== filePath) return;
    Object.assign(state, { content: doc.content, diskContent: doc.content, mtimeMs: doc.mtimeMs, format: doc.format });
    send(state, "doc:load", {
      filePath,
      kind: state.kind,
      content: doc.content,
      // 다른 프로그램(AI 연결 등)이 고친 것: 화면은 바뀐 블록만 바꿔 끼우고 되돌리기 이력에 남긴다 (ContentEditor applyExternal)
      external: true,
      pageSetup: pageSetupOf(state),
      docStyle: docStyleOf(state),
      notice: `다른 프로그램에서 고친 '${path.basename(filePath)}'을(를) 다시 불러왔어요.`,
    });
  } finally {
    state.checkingExternal = false;
  }
};

const checkActiveFile = () => {
  if (document.visibilityState !== "visible") return;
  const state = activeState();
  if (state) checkExternalChange(state);
};

// ── 화면 놓기 (사이드바·탭 줄·문서) ───────────────────────────────────

const SIDEBAR_SLIDE_MS = 200;
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
const sidebarWidthOf = () => host.dragWidth ?? settings.get("sidebarWidth");
const setRect = (element, rect) => {
  element.style.left = `${rect.x}px`;
  element.style.top = `${rect.y}px`;
  element.style.width = `${rect.width}px`;
  element.style.height = `${rect.height}px`;
};

const placeViews = ({ sliding = false } = {}) => {
  const { width, height } = area.getBoundingClientRect();
  const layout = sidebarLayout({
    width: Math.round(width),
    height: Math.round(height),
    tabBarHeight: TAB_BAR_HEIGHT,
    sidebarWidth: sidebarWidthOf(),
    mode: host.shownMode,
    reveal: host.reveal,
  });
  for (const tab of host.tabs) if (!sliding || tab.id === host.activeId) setRect(tab.frame, layout.documents);
  if (layout.sidebar) setRect(sidebarFrame, layout.sidebar);
  sidebarFrame.hidden = !layout.sidebar;
  const previous = host.layout;
  host.layout = layout;
  if (previous?.inset !== layout.inset) setTabsInset(layout.inset);
  if (previous?.overlay !== layout.overlay) sendSidebar();
};

const stopSlide = () => {
  if (host.slide) cancelAnimationFrame(host.slide.frame);
  host.slide = null;
};

const slideSidebar = (target) => {
  stopSlide();
  const from = host.reveal;
  const duration = SIDEBAR_SLIDE_MS * Math.abs(target - from);
  const start = performance.now();
  const slide = {};
  host.slide = slide;
  const frame = () => {
    if (host.slide !== slide) return;
    const progress = duration ? Math.min(1, (performance.now() - start) / duration) : 1;
    if (progress >= 1) {
      host.slide = null;
      host.reveal = target;
      if (!target) host.shownMode = null;
      placeViews();
      return;
    }
    host.reveal = from + (target - from) * easeOutCubic(progress);
    placeViews({ sliding: true });
    slide.frame = requestAnimationFrame(frame);
  };
  frame();
};

const layoutTabs = ({ animate = false } = {}) => {
  if (!area) return;
  const width = Math.round(area.getBoundingClientRect().width);
  const sidebarWidth = sidebarWidthOf();
  if (host.overlayOpen && !isNarrowWindow(width, sidebarWidth)) host.overlayOpen = false;
  const mode = sidebarMode({ width, sidebarWidth, open: settings.get("sidebarOpen"), overlayOpen: host.overlayOpen });
  const changed = mode !== host.sidebarMode;
  host.sidebarMode = mode;
  if (mode) host.shownMode = mode;
  if (changed) sendSidebarStatus();
  if (animate && changed && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    slideSidebar(mode ? 1 : 0);
    return;
  }
  if (host.slide && !changed) return;
  stopSlide();
  host.reveal = mode ? 1 : 0;
  if (!mode) host.shownMode = null;
  placeViews();
};

const isSidebarVisible = () => !!host.sidebarMode;
const sidebarStatusOf = () => ({ visible: isSidebarVisible() });

const setTabsInset = (inset) => {
  const root = tabsFrame?.contentDocument?.documentElement;
  if (root) root.style.setProperty("--sidebar-inset", `${Number.isFinite(inset) && inset > 0 ? inset : 0}px`);
};

const sendSidebarStatus = () => {
  const status = sidebarStatusOf();
  for (const tab of host.tabs) send(tab, "sidebar:status", status);
  tabsFrame?.contentDocument?.documentElement?.classList.toggle("is-sidebar-hidden", !status.visible);
};

const setSidebarVisible = (visible) => {
  if (isSidebarVisible() === visible) return;
  const width = Math.round(area.getBoundingClientRect().width);
  if (isNarrowWindow(width, sidebarWidthOf())) {
    host.overlayOpen = visible;
    layoutTabs({ animate: true });
  } else {
    settings.set("sidebarOpen", visible);
    layoutTabs({ animate: true });
  }
  if (visible && host.sidebarMode === "overlay") sidebarFrame.contentWindow?.focus();
  else if (!visible) activeState()?.frame.contentWindow?.focus();
};

const toggleSidebar = () => setSidebarVisible(!isSidebarVisible());

// ── 사이드바 (작업 폴더) ─────────────────────────────────────────────

const folderOf = (dir) => ({ dir, name: path.basename(dir) || dir, parent: path.dirname(dir) === "/" ? "" : path.dirname(dir) });

const sendSidebar = () => {
  if (!sidebarBridge.onState) return;
  const filePath = activeState()?.filePath || null;
  const workspace = host.workspace;
  sidebarBridge.onState({
    workspace: workspace ? folderOf(workspace) : null,
    recent: (settings.get("recentWorkspaces") || []).filter((dir) => !samePath(dir, workspace)).map(folderOf),
    active: filePath && {
      path: filePath,
      ...folderOf(path.dirname(filePath)),
      inside: !!workspace && isInside(workspace, filePath),
      // 폴더 없이 연 파일과 예제 문서는 "이 문서의 폴더 열기"를 권하지 않는다 (열 수 있는 폴더가 없다)
      sample: isInside(`/${SAMPLE_ROOT}`, filePath) || vfs.isLoneFile(filePath),
    },
    overlay: !!host.layout?.overlay,
    githubVersion: 0,
    filesVersion: host.filesVersion || 0,
  });
};

/** 작업 폴더를 바꾼다 (null이면 닫는다). 다음에 열 때도 이 폴더로 연다. 폴더를 열면 사이드바를 보인다. */
const setWorkspace = (dir) => {
  host.workspace = dir || null;
  settings.setWorkspace(host.workspace);
  if (dir) setSidebarVisible(true);
  sendSidebar();
};

const unsupportedNotice = () =>
  showMessage({
    type: "info",
    message: "이 브라우저에서는 컴퓨터의 폴더·파일을 바로 열고 저장할 수 없어요.",
    detail: "Chrome 또는 Edge에서 열면 데스크톱 앱처럼 폴더를 열고 그 자리에 저장할 수 있어요. 지금 브라우저에서는 파일을 불러와 고친 뒤 내려받아 저장해요.",
    buttons: ["확인"],
  });

/** 폴더 고르기 창을 띄워 작업 폴더로 연다 (파일 → 폴더 열기, 사이드바의 폴더 열기) */
const openWorkspaceDialog = async () => {
  if (!supported) {
    unsupportedNotice();
    return;
  }
  let handle;
  try {
    handle = await window.showDirectoryPicker({ id: "wenote-folder", mode: "readwrite", startIn: await startHandle() });
  } catch (error) {
    if (error?.name !== "AbortError") showError("폴더를 열지 못했어요.", error?.message);
    return;
  }
  const dir = await vfs.registerDirectory(handle);
  setWorkspace(dir);
  await relinkLoneFiles();
};

/**
 * 폴더 없이 연 파일이 방금 연 폴더 안에 있으면 그 폴더 안 경로로 바꾼다 (그림·하위 문서를 쓸 수 있게).
 * 고친 내용이 없는 탭만 바꾼다 (다시 불러와야 하므로).
 */
const relinkLoneFiles = async () => {
  for (const state of host.tabs) {
    if (!state.filePath || !vfs.isLoneFile(state.filePath) || state.dirty) continue;
    let handle;
    try {
      handle = await vfs.handleOf(state.filePath, { kind: "file" });
    } catch {
      continue;
    }
    const inside = await vfs.registerFile(handle);
    if (inside === state.filePath || vfs.isLoneFile(inside)) continue;
    if (state.dirty || (await askDirty(state))) continue;
    state.filePath = inside;
    send(state, "doc:load", { filePath: inside, kind: state.kind, content: state.content, pageSetup: pageSetupOf(state), docStyle: docStyleOf(state), notice: null });
    updateTitle(state);
  }
};

/** 고르기 창을 처음 띄울 폴더 (지금 문서의 폴더, 없으면 작업 폴더) */
const startHandle = async () => {
  const state = activeState();
  const candidates = [state?.filePath && !vfs.isLoneFile(state.filePath) ? path.dirname(state.filePath) : null, host.workspace];
  for (const dir of candidates) {
    if (!dir || (await vfs.permissionOf(dir)) !== "granted") continue;
    try {
      const handle = await vfs.handleOf(dir, { kind: "dir" });
      if (handle !== vfs.TOP) return handle;
    } catch {
      // 다음 후보
    }
  }
  return "documents";
};

// ── 탭 ────────────────────────────────────────────────────────────────

const activateTab = (id) => {
  const state = documents.get(id);
  if (!state) return;
  host.activeId = id;
  for (const tab of host.tabs) tab.frame.classList.toggle("is-active", tab.id === id);
  layoutTabs();
  updateTitle(state);
  state.frame.contentWindow?.focus();
};

/**
 * 탭을 연다.
 * @param {{ filePath?: string, content?: string, format?: object, name?: string, kind?: string, mtimeMs?: number, untitledId?: string, notice?: string }} [doc]
 */
const addTab = (doc = {}, { activate = true } = {}) => {
  const id = nextTabId++;
  const frame = document.createElement("iframe");
  frame.className = "doc-frame";
  frame.title = "문서";
  const state = {
    id,
    frame,
    listeners: new Map(),
    filePath: doc.filePath || null,
    // 새 문서는 메뉴가 고른 종류(새 HTML 문서 등), 다시 켤 때 되살리는 새 문서는 보관 이름의 종류를 따른다
    kind: doc.kind || (doc.filePath ? documentKind(doc.filePath) : untitledKind(doc.untitledId)),
    format: doc.format || DEFAULT_FORMAT,
    content: doc.content ?? (doc.filePath ? "" : newDocumentContent(doc.kind || untitledKind(doc.untitledId))),
    name: doc.name || null,
    mtimeMs: doc.mtimeMs ?? null,
    diskContent: doc.filePath ? doc.content : null,
    untitledId: doc.untitledId || untitledIdFor(doc.kind, crypto.randomUUID()),
    notice: doc.notice || null,
    dirty: false,
    forceClose: false,
  };
  documents.set(id, state);
  const activeIndex = host.tabs.findIndex((tab) => tab.id === host.activeId);
  host.tabs.splice(activeIndex >= 0 ? activeIndex + 1 : host.tabs.length, 0, state);
  if (doc.filePath) rememberRecent(doc.filePath);
  frame.src = `doc.html#${id}`;
  area.append(frame);
  if (activate || !host.activeId) activateTab(id);
  else {
    layoutTabs();
    sendTabs();
  }
  return state;
};

const destroyTab = (state, { forget = false } = {}) => {
  if (state.closed) return;
  state.closed = true;
  // 닫은 탭 다시 열기(파일 메뉴)에 쓴다. 지운 문서(forget)는 넣지 않는다
  if (!forget && state.filePath) host.closedPaths = [state.filePath, ...(host.closedPaths || []).filter((filePath) => !samePath(filePath, state.filePath))].slice(0, 20);
  documents.delete(state.id);
  host.tabs = host.tabs.filter((tab) => tab !== state);
  // 화면을 없애면 편집기가 마지막 보관본을 쓰므로, 그 뒤에 지운다 ("저장 안 함"으로 닫았다)
  state.frame.remove();
  if (state.discardDraftKey) drafts.removeItem(state.discardDraftKey);
  state.listeners.clear();
  if (!host.tabs.length) {
    // 브라우저 탭은 닫을 수 없으므로 빈 새 문서를 연다
    addTab();
    return;
  }
  if (host.activeId === state.id) {
    const next = host.tabs[Math.min(host.tabs.length - 1, Math.max(0, host.closedIndex ?? 0))];
    activateTab(next.id);
  } else sendTabs();
};

const CLOSE_CHECK_TIMEOUT = 2000;

const requestCloseTab = async (state) => {
  if (!state || state.closed) return;
  host.closedIndex = host.tabs.indexOf(state);
  const checked = state.closeChecked;
  state.closeChecked = false;
  if (!state.forceClose && !state.dirty && !checked && state.listeners.get("app:close-request")?.size) {
    if (state.checking) return;
    state.checking = setTimeout(() => finishCloseCheck(state, false), CLOSE_CHECK_TIMEOUT);
    send(state, "app:close-request", "check");
    return;
  }
  if (!state.forceClose && state.dirty) {
    if (state.asking) return;
    state.asking = true;
    activateTab(state.id);
    const response = await showMessage({
      type: "warning",
      message: `'${displayName(state)}'의 변경 내용을 저장할까요?`,
      detail: "저장하지 않으면 고친 내용이 사라져요.",
      buttons: ["저장", "저장 안 함", "취소"],
      defaultId: 0,
      cancelId: 2,
    });
    state.asking = false;
    if (response === 0) send(state, "app:close-request", "save");
    else if (response === 1) send(state, "app:close-request", "discard");
    return;
  }
  destroyTab(state);
};

const finishCloseCheck = async (state, dirty, pendingDraftKey = null) => {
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
    activateTab(state.id);
    const response = await showMessage({
      type: "question",
      message: `'${displayName(state)}'에 불러오지 않은 자동 보관본이 있어요.`,
      detail: "그대로 닫으면 다음에 이 문서를 열 때 다시 물어요. 필요 없으면 버리고 닫으세요.",
      buttons: ["그대로 닫기", "보관본 버리고 닫기", "취소"],
      defaultId: 0,
      cancelId: 2,
    });
    if (response === 2) return;
    if (response === 1) state.discardDraftKey = `editor-draft:${pendingDraftKey}`;
  }
  state.closeChecked = true;
  requestCloseTab(state);
};

// ── 링크 ──────────────────────────────────────────────────────────────

const ASSET_PATH_PATTERN = /^\/__wenote\/[^/]+\/(.*)$/;
const assetPathOfUrl = (url) => {
  const match = ASSET_PATH_PATTERN.exec(url.pathname);
  if (!match) return null;
  try {
    return `/${match[1].split("/").filter(Boolean).map(decodeURIComponent).join("/")}`;
  } catch {
    return null;
  }
};

const openLink = (url, source) => {
  let parsed;
  try {
    parsed = new URL(url, location.href);
  } catch {
    return;
  }
  if (parsed.origin === location.origin && ASSET_PATH_PATTERN.test(parsed.pathname)) {
    const filePath = assetPathOfUrl(parsed);
    if (!filePath) return;
    if (isDocumentPath(filePath)) {
      openPaths([filePath], source);
      return;
    }
    // SVG는 스크립트를 품을 수 있어서 새 탭의 최상위 문서로 열지 않는다 (그림은 문서 안에서 보여요)
    if (/\.svgz?$/i.test(parsed.pathname)) {
      notify("SVG 그림은 새 탭으로 열지 않아요. 문서 안에서 볼 수 있어요.", "warning");
      return;
    }
    window.open(parsed.href, "_blank", "noopener");
    return;
  }
  if (["http:", "https:", "mailto:"].includes(parsed.protocol)) {
    window.open(parsed.href, "_blank", "noopener");
    return;
  }
  notify("웹판에서는 이 링크를 열 수 없어요.", "warning");
};

// ── 파일 열기 ─────────────────────────────────────────────────────────

const isBlank = (state) => state && !state.closed && !state.filePath && !state.name && !state.dirty;

/** 경로를 읽을 수 있게 한다. 권한을 물어야 하면 묻는다 (누르기·키 입력 직후에만 물을 수 있다) */
const ensureAccess = async (filePath, { ask = true } = {}) => {
  const state = await vfs.permissionOf(filePath);
  if (state === "granted") return true;
  if (state === null || !ask) return false;
  return vfs.requestAccess(filePath);
};

const openPaths = async (paths, source = activeState(), { find = null, quiet = false } = {}) => {
  const findText = typeof find === "string" && find.trim() ? find.trim().slice(0, 200) : null;
  let reusable = source && !source.closed ? source : null;
  for (const item of paths) {
    const filePath = path.resolve(item);
    const opened = [...documents.values()].find((state) => samePath(state.filePath, filePath));
    if (opened) {
      activateTab(opened.id);
      if (findText) send(opened, "doc:find", findText);
      continue;
    }
    let doc;
    try {
      if (!(await ensureAccess(filePath, { ask: !quiet }))) {
        if (quiet) continue;
        throw Object.assign(new Error("이 파일이 든 폴더를 읽을 권한이 없어요. 파일 → 열기로 다시 골라 주세요."), { code: "EACCES" });
      }
      doc = await readTextFile(filePath);
    } catch (error) {
      if (error.code === "ENOENT") {
        settings.removeRecent(filePath);
        refreshMenu();
      }
      if (!quiet) await showError(`'${path.basename(filePath)}'을(를) 열지 못했어요.`, error.code === "ENOENT" ? "파일이 없어요." : error.message);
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
      send(reusable, "doc:load", {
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
      activateTab(reusable.id);
    } else {
      const state = addTab({ filePath, content: doc.content, format: doc.format, mtimeMs: doc.mtimeMs, notice: doc.notice });
      state.pendingFind = findText;
    }
    reusable = null;
  }
};

/** 끌어놓거나 고른 파일·폴더 손잡이를 연다. 폴더는 작업 폴더로 연다 */
const openHandles = async (handles, source = activeState()) => {
  const files = [];
  for (const handle of handles) {
    if (handle?.kind === "directory") {
      await handle.requestPermission?.({ mode: "readwrite" }).catch(() => {});
      setWorkspace(await vfs.registerDirectory(handle));
      continue;
    }
    if (handle?.kind !== "file") continue;
    const filePath = await vfs.registerFile(handle);
    if (isDocumentPath(filePath)) files.push(filePath);
  }
  if (files.length) await openPaths(files, source);
};

/** 이 브라우저가 파일을 바로 열 수 없으면 파일을 불러와 저장하지 않은 새 문서로 연다 */
const openFilesWithoutHandles = () =>
  new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = true;
    input.accept = ".md,.markdown,.mdown,.mkd,.txt,.html,.htm,.svg";
    input.style.display = "none";
    const finish = () => {
      input.remove();
      resolve();
    };
    input.addEventListener("cancel", finish, { once: true });
    input.addEventListener("change", async () => {
      for (const file of input.files || []) {
        try {
          const decoded = decodeBytes(new Uint8Array(await file.arrayBuffer()));
          const source = activeState();
          const doc = { content: decoded.content, format: decoded.format, name: file.name, kind: documentKind(file.name), notice: decoded.notice };
          if (isBlank(source)) destroyTabQuietly(source);
          addTab(doc);
        } catch (error) {
          showError(`'${file.name}'을(를) 열지 못했어요.`, error.message);
        }
      }
      finish();
    });
    // 연결되지 않은 input.click()은 일부 브라우저/자동화 환경에서 무시된다.
    document.body.appendChild(input);
    input.click();
  });

const destroyTabQuietly = (state) => {
  state.closed = true;
  documents.delete(state.id);
  host.tabs = host.tabs.filter((tab) => tab !== state);
  state.frame.remove();
};

const openDialog = async () => {
  if (!supported) {
    await openFilesWithoutHandles();
    return;
  }
  let handles;
  try {
    handles = await window.showOpenFilePicker({ id: "wenote-open", multiple: true, types: OPEN_TYPES, excludeAcceptAllOption: false, startIn: await startHandle() });
  } catch (error) {
    if (error?.name !== "AbortError") showError("파일을 열지 못했어요.", error?.message);
    return;
  }
  await openHandles(handles);
};

// ── 예제·라이선스 ────────────────────────────────────────────────────

/**
 * 앱에 든 안내 문서를 브라우저 안 저장소(OPFS)에 그림과 함께 풀어 두고 그 경로를 돌려준다.
 * 파일로 열어야 그림(견본 도장)이 보이고, 끌어 옮긴 뒤 저장·PDF까지 해 볼 수 있다. 앱에 든 문서가 바뀌었을 때만 다시 푼다.
 */
const prepareGuide = async () => {
  const opfs = await navigator.storage.getDirectory();
  const handle = await opfs.getDirectoryHandle("samples", { create: true });
  const dir = await vfs.registerNamedDirectory(SAMPLE_ROOT, handle);
  const response = await fetch("bundled/guide.md", { cache: "no-store" });
  if (!response.ok) throw new Error("예제 문서를 받지 못했어요.");
  const bytes = new Uint8Array(await response.arrayBuffer());
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const version = [...digest.slice(0, 8)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  const file = `${dir}/마크다운 문법 예제.md`;
  const exists = await fs.promises.access(file).then(() => true, () => false);
  if (settings.get("guideVersion") !== version || !exists) {
    await fs.promises.writeFile(file, bytes);
    await fs.promises.mkdir(`${dir}/images`, { recursive: true });
    const list = await fetch("bundled/images.json", { cache: "no-store" }).then((res) => (res.ok ? res.json() : []), () => []);
    for (const name of list) {
      const image = await fetch(`bundled/images/${encodeURIComponent(name)}`);
      if (image.ok) await fs.promises.writeFile(`${dir}/images/${name}`, new Uint8Array(await image.arrayBuffer()));
    }
    settings.set("guideVersion", version);
  }
  return file;
};

const openGuide = async () => {
  try {
    await openPaths([await prepareGuide()], activeState());
  } catch (error) {
    showError("예제를 열지 못했어요.", error.message);
  }
};

const openBundledText = async (file, name) => {
  try {
    const response = await fetch(`bundled/${file}`, { cache: "no-store" });
    if (!response.ok) throw new Error(`${response.status}`);
    const { content } = decodeBytes(new Uint8Array(await response.arrayBuffer()));
    addTab({ content, name });
  } catch (error) {
    showError(`${name}을(를) 열지 못했어요.`, error.message);
  }
};

const menuActions = {
  newDocument: () => addTab(),
  // 파일 → 새 HTML 문서·새 SVG 그림 (탭 줄의 +는 늘 새 마크다운이다)
  newHtmlDocument: () => addTab({ kind: "html" }),
  newSvgDocument: () => addTab({ kind: "svg" }),
  openFolder: () => openWorkspaceDialog(),
  toggleSidebar: () => toggleSidebar(),
  closeTab: () => requestCloseTab(activeState()),
  reopenClosedTab: () => reopenClosedTab(),
  nextTab: (step) => {
    if (host.tabs.length < 2) return;
    const index = host.tabs.findIndex((tab) => tab.id === host.activeId);
    activateTab(host.tabs[(index + step + host.tabs.length) % host.tabs.length].id);
  },
  openDialog,
  openPaths: (paths) => openPaths(paths, activeState()),
  openGuide,
  clearRecent: () => {
    settings.clearRecent();
    refreshMenu();
  },
  send: (command) => {
    const state = activeState();
    if (state) send(state, "menu:command", command);
    // 메뉴를 고르면 문서로 돌아간다 (찾기·저장 등이 문서 화면에서 일어나게)
    state?.frame.contentWindow?.focus();
  },
  setPageView: (enabled) => {
    settings.set("pageView", enabled);
    for (const state of documents.values()) send(state, "settings:page-view", enabled);
    // 메모장 모드에서 쪽 윤곽을 켜면 메모장 모드를 끈다 (메모장 모드는 쪽 윤곽 없이 보는 것)
    if (enabled && settings.get("memoMode")) menuActions.setMemoMode(false);
    else refreshMenu();
  },
  setMemoMode: (enabled) => {
    settings.set("memoMode", enabled);
    for (const state of documents.values()) send(state, "settings:memo-mode", enabled);
    refreshMenu();
  },
  setAutoSave: (enabled) => {
    settings.set("autoSave", enabled);
    for (const state of documents.values()) send(state, "settings:auto-save", enabled);
    refreshMenu();
  },
  setBookMode: (enabled) => {
    settings.set("bookMode", enabled);
    for (const state of documents.values()) send(state, "settings:book-mode", enabled);
    refreshMenu();
  },
  toggleFullScreen: () => {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else document.documentElement.requestFullscreen?.().catch(() => {});
  },
  about: () =>
    showMessage({
      type: "info",
      message: `wenote ${version} (웹)`,
      detail:
        "보이는 대로 편집하고, 마크다운 원문을 그대로 지키는 편집기입니다.\n" +
        "문서는 서버로 보내지 않고, 고른 폴더·파일에 브라우저가 바로 읽고 씁니다.\n\n" +
        "개인과 회사 모두 무료로 쓰는 오픈소스(MIT)입니다.\n\n© WENIV",
      buttons: ["확인"],
    }),
  desktopOnly: async (feature) => {
    const response = await showMessage({
      type: "info",
      message: `${feature}${topicParticle(feature)} PC 설치형 wenote에서만 제공합니다.`,
      detail: "Windows·Mac용 wenote를 위니버시티에서 내려받을 수 있어요. 쓰던 문서 폴더를 그대로 열면 됩니다.",
      buttons: ["다운로드 페이지 열기", "닫기"],
      defaultId: 0,
      cancelId: 1,
    });
    if (response === 0) window.open(DOWNLOAD_URL, "_blank", "noopener");
  },
  showLicense: () => openBundledText("LICENSE.txt", "wenote 사용 라이선스"),
  showNotices: () => openBundledText("THIRD-PARTY-NOTICES.txt", "제3자 라이선스 고지"),
};

// ── 저장·내보내기 ─────────────────────────────────────────────────────

const errorText = (error, fallback) => `${fallback} ${errorReason(error)}`.trim();

/** 파일로 내려받는다 (저장 창을 쓸 수 없는 브라우저) */
const download = (data, fileName, type) => {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

const saveDocument = async (state, { content, saveAs, auto = false }) => {
  if (!state || typeof content !== "string") return null;
  if (auto && (!state.filePath || saveAs)) return null;
  if (!supported) {
    const name = state.name || `제목 없음.${kindExtension(state.kind)}`;
    // 불러온 파일의 줄바꿈(CRLF)·BOM·인코딩(UTF-16)을 내려받는 파일에도 지킨다
    download(encodeBytes(content, state.format || DEFAULT_FORMAT), /\.[a-z]+$/i.test(name) ? name : `${name}.${kindExtension(state.kind)}`, DOWNLOAD_TYPES[state.kind] || "text/markdown");
    // 이 브라우저는 폴더에 바로 저장할 수 없다: 내려받은 시점의 글을 저장본으로 본다 (그 뒤에 고친 글만 다시 '고친 상태'가 된다)
    state.dirty = false;
    updateTitle(state);
    notify(`'${name}'을(를) 내려받았어요. 이 브라우저는 폴더에 바로 저장할 수 없어서, 내려받은 파일을 원하는 폴더로 옮겨 주세요.`, "info");
    return { filePath: null, copiedImages: 0 };
  }
  let target = state.filePath;
  if (!target || saveAs) {
    const ext = kindExtension(state.kind);
    const suggested = target ? path.basename(target) : `${state.name && !/\.[a-z]+$/i.test(state.name) ? state.name : (state.name || "제목 없음").replace(/\.[a-z]+$/i, "")}.${ext}`;
    let handle;
    try {
      handle = await window.showSaveFilePicker({ id: "wenote-save", suggestedName: suggested, types: SAVE_TYPES[state.kind], startIn: await startHandle() });
    } catch (error) {
      if (error?.name === "AbortError") return null;
      return { error: errorText(error, "저장하지 못했어요.") };
    }
    target = await vfs.registerFile(handle);
    const other = [...documents.values()].find((item) => item !== state && samePath(item.filePath, target));
    if (other) return { error: `'${path.basename(target)}'은(는) 다른 탭에서 열려 있어요. 그 탭을 닫거나 다른 이름을 골라 주세요.` };
  } else if (!(await ensureAccess(target, { ask: !auto }))) {
    return auto ? { error: "이 폴더에 쓸 권한이 없어요." } : { error: "이 폴더에 쓸 권한을 받지 못했어요. 다시 저장하면 다시 물어요." };
  }
  if (samePath(target, state.filePath) && state.mtimeMs != null) {
    const current = await fs.promises.stat(target).catch(() => null);
    const changed =
      current &&
      Math.abs(current.mtimeMs - state.mtimeMs) > 1 &&
      (await readTextFile(target).then((doc) => doc.content !== state.diskContent, () => true));
    if (changed && auto) return { conflict: "changed" };
    if (!current && auto) return { conflict: "missing" };
    if (changed) {
      const response = await showMessage({
        type: "warning",
        message: `'${path.basename(target)}'을(를) 다른 프로그램이 고쳤어요.`,
        detail: "덮어쓰면 다른 프로그램에서 고친 내용이 사라져요. 다른 이름으로 저장하면 두 내용을 모두 남길 수 있어요.",
        buttons: ["덮어쓰기", "취소"],
        defaultId: 1,
        cancelId: 1,
      });
      if (response !== 0) return null;
    }
  }
  let written;
  try {
    written = await writeTextFile(target, content, state.format);
  } catch (error) {
    return { error: errorText(error, "저장하지 못했어요.") };
  }
  const moved = !samePath(target, state.filePath);
  let copiedImages = 0;
  if (moved && state.filePath && !vfs.isLoneFile(state.filePath) && !vfs.isLoneFile(target)) {
    copiedImages = await copyDocumentImages(content, path.dirname(state.filePath), path.dirname(target)).catch(() => 0);
  }
  Object.assign(state, { filePath: target, name: null, dirty: false, mtimeMs: written.mtimeMs, diskContent: content.replace(/\r\n/g, "\n") });
  if (moved) {
    state.missingNotified = false;
    state.externalNotified = null;
  }
  if (state.kind === "markdown" && state.pageSetup) settings.setDocumentPage(target, state.pageSetup);
  if (state.kind === "markdown" && state.docStyle) settings.setDocumentStyle(target, state.docStyle);
  updateTitle(state);
  rememberRecent(target);
  return { filePath: target, copiedImages };
};

const NO_FOLDER = "폴더 없이 연 파일이에요. 그림·하위 문서는 문서 옆 폴더에 두므로, 파일 → 폴더 열기로 이 문서가 든 폴더를 먼저 열어 주세요.";

/** 내보낼 HTML 안 화면용 주소(/__wenote/…)를 파일 경로로 되돌린다 (inlineLocalAssets가 읽게) */
const restoreExportUrls = (html) =>
  html.replace(/(?:https?:\/\/[^/"'\s]+)?\/__wenote\/[^/"'\s]+(\/[^"'\s)]*)/g, (match, rest) => (rest ? rest : match));

/** 인쇄 창으로 PDF를 만든다 (대상: PDF로 저장). 스크립트는 돌지 않는다 */
const printHtml = async (html, { title, fontCss, page }) => {
  let printable = html;
  if (!/<title\b/i.test(printable)) printable = injectIntoHead(printable, `<title>${title.replace(/[<&]/g, "")}</title>`);
  else printable = printable.replace(/<title\b[^>]*>[^]*?<\/title>/i, `<title>${title.replace(/[<&]/g, "")}</title>`);
  if (page && !/@page\b/.test(printable)) {
    const { paperWidth, paperHeight, margin } = page;
    printable = injectIntoHead(printable, `<style>@page{size:${paperWidth}mm ${paperHeight}mm;margin:${margin.top}mm ${margin.right}mm ${margin.bottom}mm ${margin.left}mm}</style>`, { atEnd: true });
  }
  if (fontCss) printable = injectIntoHead(printable, `<style>${fontCss}</style>`, { atEnd: true });
  // 넣지 못한(파일이 없는) 그림·서식의 상대 주소가 이 화면 주소 기준으로 풀려 서버로 가지 않게 한다 (파일 이름이 새지 않게)
  if (!/<base\b/i.test(printable)) printable = injectIntoHead(printable, '<base href="wenote-no-folder:/">');
  // Firefox는 srcdoc 문서를 미리 읽을 때 <base>를 보지 않는다. 이 사이트에서는 앱 글꼴만 읽게 한다 (documentPolicy.js)
  printable = prependToDocument(printable, documentPolicyMeta(printable, { selfOrigin: location.origin }));
  const frame = document.createElement("iframe");
  frame.className = "print-frame";
  frame.setAttribute("sandbox", "allow-same-origin allow-modals");
  frame.setAttribute("aria-hidden", "true");
  document.body.append(frame);
  try {
    await new Promise((resolve) => {
      frame.addEventListener("load", resolve, { once: true });
      frame.srcdoc = printable;
    });
    const doc = frame.contentDocument;
    await waitForResources(doc.body);
    await nextLayout();
    const previousTitle = document.title;
    // 크롬은 바깥 문서 제목을 PDF 파일 이름으로 권한다
    try {
      document.title = title;
      const result = await printWindow(frame.contentWindow, title);
      if (result?.error) throw new Error(result.error);
    } finally {
      document.title = previousTitle;
    }
  } finally {
    frame.remove();
  }
};

/** 인쇄 (Ctrl+P): PDF 내보내기와 같은 HTML·용지로 브라우저 인쇄 창을 띄운다 */
const printDocument = async (state, { html, fontCss, pageSetup }) => {
  if (!state || typeof html !== "string") return null;
  const baseDir = state.filePath && !vfs.isLoneFile(state.filePath) ? path.dirname(state.filePath) : null;
  const stem = state.filePath ? path.basename(state.filePath, path.extname(state.filePath)) : (state.name || "제목 없음").replace(/\.[a-z]+$/i, "");
  try {
    await printHtml(await inlineLocalAssets(restoreExportUrls(html), baseDir), { title: stem, fontCss, page: pageSetup });
  } catch (error) {
    return { error: `인쇄하지 못했어요. ${errorReason(error)}` };
  }
  return { success: true };
};

const exportDocument = async (state, { format, html, fontCss, pageSetup }) => {
  if (!state || (format !== "html" && format !== "pdf") || typeof html !== "string") return null;
  const baseDir = state.filePath && !vfs.isLoneFile(state.filePath) ? path.dirname(state.filePath) : null;
  const stem = state.filePath ? path.basename(state.filePath, path.extname(state.filePath)) : (state.name || "제목 없음").replace(/\.[a-z]+$/i, "");
  let single;
  try {
    single = await inlineLocalAssets(restoreExportUrls(html), baseDir);
  } catch (error) {
    return { error: `내보내지 못했어요. ${errorReason(error)}` };
  }
  if (format === "pdf") {
    send(state, "app:toast", { message: "인쇄 창에서 대상을 'PDF로 저장'으로 고르세요. 머리글과 바닥글은 끄는 것이 좋아요.", type: "info" });
    try {
      await printHtml(single, { title: stem, fontCss, page: pageSetup });
    } catch (error) {
      return { error: `PDF를 만들지 못했어요. ${errorReason(error)}` };
    }
    return null;
  }
  const suggested = `${stem}${state.kind === "html" ? "-한파일" : ""}.html`;
  if (!supported) {
    download(single, suggested, "text/html");
    return { filePath: suggested };
  }
  let handle;
  try {
    handle = await window.showSaveFilePicker({ id: "wenote-export", suggestedName: suggested, types: SAVE_TYPES.html, startIn: await startHandle() });
  } catch (error) {
    if (error?.name === "AbortError") return null;
    return { error: `내보내지 못했어요. ${errorReason(error)}` };
  }
  try {
    if (state.filePath && (await vfs.sameEntry(state.filePath, handle))) return { error: "지금 편집 중인 파일에는 내보낼 수 없어요. 다른 이름을 골라 주세요." };
    const writable = await handle.createWritable();
    await writable.write(single);
    await writable.close();
  } catch (error) {
    return { error: `내보내지 못했어요. ${errorReason(error)}` };
  }
  return { filePath: handle.name };
};

// ── 이름 바꾸기 (사이드바) ────────────────────────────────────────────

const renamePlans = new Map();
const renameAffected = (plan) => {
  const mapPath = createPathMap(plan.from, plan.to, plan.folderFrom, plan.folderTo);
  return [...documents.values()].filter((state) => state.filePath && (mapPath(state.filePath) || plan.edits.some((edit) => samePath(edit.file, state.filePath))));
};
const unsavedAmong = async (states) => {
  const names = [];
  for (const state of states) if (state.dirty || (await askDirty(state))) names.push(path.basename(state.filePath));
  return names;
};

/** 사이드바가 파일을 만들거나 옮기거나 지웠다: 사이드바가 보이는 폴더를 바로 다시 읽는다 */
const notifyFilesChanged = () => {
  host.filesVersion = (host.filesVersion || 0) + 1;
  sendSidebar();
};

/** 작업 폴더 안의 경로인지 (strict면 작업 폴더 자신은 빼고) */
const insideWorkspace = (target, { strict = false } = {}) =>
  typeof target === "string" && !!host.workspace && isInside(host.workspace, target) && !(strict && samePath(host.workspace, target));

/** 옮기기(이름 바꾸기·끌어 옮기기) 계획을 화면에 보여 줄 모양으로 (데스크톱 main.cjs describeRelocate와 같다) */
const describeRelocate = async (plan, scopeRoot) => {
  const token = crypto.randomUUID();
  renamePlans.clear();
  renamePlans.set(token, plan);
  return {
    token,
    from: path.basename(plan.from),
    to: path.basename(plan.to),
    toFolder: path.relative(scopeRoot, path.dirname(plan.to)) || path.basename(scopeRoot),
    isFolder: !!plan.isFolder,
    folderFrom: !plan.isFolder && plan.folderFrom ? path.basename(plan.folderFrom) : null,
    folderTo: !plan.isFolder && plan.folderTo ? path.basename(plan.folderTo) : null,
    edits: plan.edits.map((edit) => ({ name: path.relative(scopeRoot, edit.file), count: edit.count })),
    skipped: plan.skipped.map((item) => ({ name: path.relative(scopeRoot, item.file), reason: item.reason })),
    truncated: plan.truncated,
    unsaved: await unsavedAmong(renameAffected(plan)),
  };
};

const planDocumentRename = async (filePath, name, scopeRoot) => {
  if (typeof filePath !== "string" || typeof name !== "string" || typeof scopeRoot !== "string") return { error: "이름을 바꿀 수 없어요." };
  if (!name.trim()) return { error: "새 이름을 적어 주세요." };
  if (!(await ensureAccess(filePath))) return { error: "이 폴더를 고칠 권한이 없어요." };
  const plan = await planRename({ filePath, name, scopeRoot });
  if (plan.error) return plan;
  return describeRelocate(plan, scopeRoot);
};

const planDocumentMove = async (filePath, destDir, scopeRoot) => {
  if (!insideWorkspace(filePath, { strict: true }) || !insideWorkspace(destDir) || typeof scopeRoot !== "string") return { error: "이 폴더로는 옮길 수 없어요." };
  if (!(await ensureAccess(filePath))) return { error: "이 폴더를 고칠 권한이 없어요." };
  const plan = await planMove({ filePath, destDir, scopeRoot });
  if (plan.error) return plan;
  return describeRelocate(plan, scopeRoot);
};

// ── 지우기 (사이드바) ────────────────────────────────────────────────
// 브라우저는 휴지통을 쓸 수 없어 영구히 지운다. 창이 그것을 밝히고 묻는다.
const deletePlans = new Map();
const deleteAffected = (plan) =>
  [...documents.values()].filter((state) => state.filePath && (samePath(state.filePath, plan.path) || (plan.kind === "folder" && isInside(plan.path, state.filePath))));
const planDocumentDelete = async (target) => {
  if (!insideWorkspace(target, { strict: true })) return { error: "이것은 지울 수 없어요. 작업 폴더 안의 문서와 폴더만 지워요." };
  if (!(await ensureAccess(target))) return { error: "이 폴더를 고칠 권한이 없어요." };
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
    trash: false,
  };
};
const applyDocumentDelete = async (token) => {
  const plan = deletePlans.get(token);
  deletePlans.delete(token);
  if (!plan) return { error: "지우기를 처음부터 다시 해 주세요." };
  const affected = deleteAffected(plan);
  const unsaved = await unsavedAmong(affected);
  if (unsaved.length) return { error: `저장하지 않은 고친 내용이 있어요: ${unsaved.join(", ")}. 저장하거나 닫은 뒤에 지워 주세요.` };
  fileOpsBusy += 1;
  try {
    await fs.promises.rm(plan.path, { recursive: plan.kind === "folder" });
  } catch (error) {
    return { error: errorText(error, "지우지 못했어요.") };
  } finally {
    fileOpsBusy -= 1;
  }
  host.closedPaths = (host.closedPaths || []).filter((filePath) => !samePath(filePath, plan.path) && !(plan.kind === "folder" && isInside(plan.path, filePath)));
  settings.set("recentFiles", (settings.get("recentFiles") || []).filter((file) => !samePath(file, plan.path) && !(plan.kind === "folder" && isInside(plan.path, file))));
  refreshMenu();
  for (const state of affected) destroyTab(state, { forget: true });
  notifyFilesChanged();
  return { name: path.basename(plan.path), kind: plan.kind };
};

/** 닫은 탭 다시 열기: 마지막으로 닫은 문서 (지웠거나 옮긴 파일은 건너뛴다) */
const reopenClosedTab = async () => {
  while (host.closedPaths?.length) {
    const filePath = host.closedPaths.shift();
    let found = false;
    try {
      found = (await fs.promises.stat(filePath)).isFile();
    } catch {
      found = false;
    }
    if (!found) continue;
    await openPaths([filePath], activeState() || null);
    return;
  }
  notify("다시 열 탭이 없어요.");
};

const applyDocumentRename = async (token) => {
  const plan = renamePlans.get(token);
  renamePlans.delete(token);
  if (!plan) return { error: "이름 바꾸기를 처음부터 다시 해 주세요." };
  const affected = renameAffected(plan);
  const unsaved = await unsavedAmong(affected);
  if (unsaved.length) return { error: `저장하지 않은 고친 내용이 있어요: ${unsaved.join(", ")}. 저장한 뒤에 다시 해 주세요.` };
  let result;
  fileOpsBusy += 1;
  try {
    try {
      result = await applyRename(plan);
    } catch (error) {
      // 원래 자리에 되돌리지 못하고 숨은 임시 폴더에 남았으면 그 자리를 그대로 알린다 (node/fs.js ESTRANDED)
      if (error.code === "ESTRANDED") return { error: `옮기지 못했어요. ${error.message}` };
      // 그 밖의 실패는 원본이 그대로다 (폴더는 다 복사한 뒤에만 원본을 지우고, 실패하면 만든 사본을 걷어 낸다)
      const reason = error.code === "EACCES" || error.code === "EPERM" || error.code === "EBUSY" ? "다른 프로그램이 쓰고 있거나 바꿀 권한이 없어요." : error.code === "EINVAL" ? "폴더를 자기 안으로 옮길 수 없어요." : error.message;
      return { error: `옮기지 못했어요. 원래 파일은 그대로예요. ${reason}` };
    }
    return await finishDocumentRename(plan, affected, result);
  } finally {
    // 열린 탭을 새 경로로 바꾼 뒤에 바깥 변경 확인을 다시 켠다 (옛 경로를 보고 "지워졌어요"라고 알리지 않게)
    fileOpsBusy -= 1;
  }
};

const finishDocumentRename = async (plan, affected, result) => {
  // 닫은 탭 다시 열기 목록도 새 자리로
  const mapClosed = createPathMap(plan.from, plan.to, plan.folderFrom, plan.folderTo);
  host.closedPaths = (host.closedPaths || []).map((filePath) => mapClosed(filePath) || filePath);
  const mapPath = createPathMap(plan.from, plan.to, plan.folderFrom, plan.folderTo);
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
    try {
      const doc = await readTextFile(state.filePath);
      Object.assign(state, { content: doc.content, diskContent: doc.content, mtimeMs: doc.mtimeMs, format: doc.format });
      send(state, "doc:load", { filePath: state.filePath, kind: state.kind, content: doc.content, pageSetup: pageSetupOf(state), docStyle: docStyleOf(state), notice: null });
    } catch {
      // 다시 읽지 못하면 다음 확인 때 알린다
    }
    updateTitle(state);
  }
  notifyFilesChanged();
  return { to: path.basename(plan.to), updated: result.updated, failed: result.failed.map((file) => path.basename(file)) };
};

// ── 문서 화면 통로 (데스크톱 preload.cjs의 window.wenote) ─────────────

const connectDocument = (win) => {
  const state = [...documents.values()].find((item) => item.frame.contentWindow === win);
  if (!state) return null;
  // 화면을 다시 띄웠으면(오류 뒤 새로 고침) 앞 화면의 듣기를 버린다
  state.listeners = new Map();
  return {
    platform: isMac ? "darwin" : "web",
    getInitialDocument: async () => {
      let { content } = state;
      if (state.filePath && (await vfs.permissionOf(state.filePath)) === "granted") {
        try {
          const doc = await readTextFile(state.filePath);
          content = doc.content;
          Object.assign(state, { format: doc.format, mtimeMs: doc.mtimeMs, diskContent: doc.content, notice: doc.notice || state.notice || null, content: doc.content });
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
        sidebar: sidebarStatusOf(),
      };
    },
    save: (content, saveAs = false, { auto = false } = {}) => saveDocument(state, { content, saveAs, auto }),
    setDirty: (dirty) => {
      if (state.closed || state.dirty === !!dirty) return;
      state.dirty = !!dirty;
      updateTitle(state);
    },
    saveImage: async (image) => {
      if (!state.filePath) return { error: supported ? "이미지를 넣으려면 먼저 문서를 저장해 주세요." : "이 브라우저에서는 그림을 문서 옆에 저장할 수 없어요. Chrome 또는 Edge를 써 주세요." };
      if (vfs.isLoneFile(state.filePath)) return { error: NO_FOLDER };
      try {
        return { src: await saveDocumentImage(state.filePath, image) };
      } catch (error) {
        return { error: errorText(error, "이미지를 저장하지 못했어요.") };
      }
    },
    openPaths: (paths, options) => {
      const find = typeof options?.find === "string" ? options.find : null;
      if (Array.isArray(paths) && paths.length) return openPaths(paths.filter((item) => typeof item === "string"), state, { find });
      return undefined;
    },
    toggleSidebar: () => toggleSidebar(),
    planRename: (filePath, name, scopeRoot) => planDocumentRename(filePath, name, scopeRoot),
    applyRename: (token) => applyDocumentRename(token),
    planMove: (filePath, destDir, scopeRoot) => planDocumentMove(filePath, destDir, scopeRoot),
    createFolder: async (dir, name) => {
      if (!insideWorkspace(dir)) return { error: "이 폴더에는 만들 수 없어요." };
      try {
        if (!(await ensureAccess(dir))) throw Object.assign(new Error(""), { code: "EACCES" });
        const dirPath = await createFolder(dir, typeof name === "string" ? name : "");
        notifyFilesChanged();
        return { dirPath, name: path.basename(dirPath) };
      } catch (error) {
        return { error: errorText(error, "폴더를 만들지 못했어요.") };
      }
    },
    planDelete: (target) => planDocumentDelete(target),
    listDocuments: async () => {
      const root = host.workspace || (state.filePath && !vfs.isLoneFile(state.filePath) ? path.dirname(state.filePath) : null);
      if (!root || (await vfs.permissionOf(root)) !== "granted") return { root: null, files: [], truncated: false };
      const { files, truncated } = await listDocumentsUnder(root);
      return { root, rootName: path.basename(root), files, truncated };
    },
    applyDelete: (token) => applyDocumentDelete(token),
    createDocument: async (dir, title) => {
      if (typeof dir !== "string" || !dir.startsWith("/")) return { error: "이 폴더에는 만들 수 없어요." };
      try {
        if (!(await ensureAccess(dir))) throw Object.assign(new Error(""), { code: "EACCES" });
        const { filePath } = await createPage(dir, typeof title === "string" ? title : "");
        await openPaths([filePath], state);
        return { filePath };
      } catch (error) {
        return { error: errorText(error, "새 문서를 만들지 못했어요.") };
      }
    },
    // GitHub 저장소 연결은 데스크톱 앱에서만 쓴다 (메뉴에 없다)
    github: {
      info: async () => ({ link: null, folder: null, hasToken: false }),
      pickFolder: async () => null,
      connect: async () => ({ error: "GitHub 저장소 연결은 데스크톱 앱에서 쓸 수 있어요." }),
      disconnect: async () => ({ ok: true, hasToken: false }),
      sync: async () => ({ error: "GitHub 저장소 연결은 데스크톱 앱에서 쓸 수 있어요." }),
      openGuide: async () => {},
    },
    createSubpage: async (title) => {
      if (typeof title !== "string") return null;
      if (!state.filePath || state.kind !== "markdown") return { error: "하위 문서는 저장한 마크다운 문서에서 만들 수 있어요." };
      if (vfs.isLoneFile(state.filePath)) return { error: NO_FOLDER };
      try {
        if (!(await ensureAccess(state.filePath))) throw Object.assign(new Error(""), { code: "EACCES" });
        const { filePath, href, title: name } = await createSubpage(state.filePath, title);
        return { filePath, href, title: name };
      } catch (error) {
        return { error: errorText(error, "하위 문서를 만들지 못했어요.") };
      }
    },
    exportDocument: (format, html, fontCss, pageSetup) => exportDocument(state, { format, html, fontCss, pageSetup }),
    printDocument: (html, fontCss, pageSetup) => printDocument(state, { html, fontCss, pageSetup }),
    setPageSetup: async (setup, asDefault = false) => {
      if (!setup || typeof setup !== "object") return false;
      state.pageSetup = setup;
      if (state.kind === "markdown" && state.filePath) settings.setDocumentPage(state.filePath, setup);
      if (asDefault) settings.set("pageSetup", setup);
      return true;
    },
    setDocStyle: async (style, asDefault = false) => {
      if (state.kind !== "markdown" || !style || typeof style !== "object") return false;
      state.docStyle = style;
      if (state.filePath) settings.setDocumentStyle(state.filePath, style);
      if (asDefault) settings.set("docStyle", style);
      return true;
    },
    setPageView: (enabled) => menuActions.setPageView(!!enabled),
    setMemoMode: (enabled) => menuActions.setMemoMode(!!enabled),
    setUserName: async (name) => {
      settings.set("userName", typeof name === "string" ? name.trim().slice(0, 40) : "");
      const value = userNameOf();
      for (const each of documents.values()) send(each, "settings:user-name", value);
      return value;
    },
    openLink: (url) => typeof url === "string" && openLink(url, state),
    answerClose: (confirmed, discardDraftKey) => {
      if (!confirmed) return;
      if (typeof discardDraftKey === "string" && discardDraftKey) state.discardDraftKey = `editor-draft:${discardDraftKey}`;
      state.forceClose = true;
      requestCloseTab(state);
    },
    answerDirty: (id, dirty) => dirtyQueries.get(id)?.(!!dirty),
    answerCloseCheck: (dirty, pendingDraftKey) => finishCloseCheck(state, !!dirty, typeof pendingDraftKey === "string" ? pendingDraftKey : null),
    pathForFile: () => "",
    drafts,
    on: (channel, listener) => {
      if (!state.listeners.has(channel)) state.listeners.set(channel, new Set());
      state.listeners.get(channel).add(listener);
      return () => state.listeners.get(channel)?.delete(listener);
    },
  };
};

// ── 탭 줄 통로 (tabsPreload.cjs의 window.wenoteTabs) ─────────────────

const connectTabs = () => ({
  onUpdate: (listener) => {
    tabsBridge.onUpdate = listener;
  },
  ready: () => {
    sendTabs();
    setTabsInset(host.layout?.inset || 0);
    tabsFrame.contentDocument?.documentElement?.classList.toggle("is-sidebar-hidden", !isSidebarVisible());
  },
  activate: (id) => activateTab(id),
  close: (id) => requestCloseTab(documents.get(id)),
  newTab: () => addTab(),
  move: (id, index) => {
    const state = documents.get(id);
    if (!state || !Number.isInteger(index)) return;
    host.tabs = host.tabs.filter((tab) => tab !== state);
    host.tabs.splice(Math.max(0, Math.min(index, host.tabs.length)), 0, state);
    sendTabs();
  },
  toggleSidebar: () => toggleSidebar(),
  // 탭 오른쪽 클릭: 탭 줄 화면은 낮아서 메뉴는 바깥 틀이 그 자리에 띄운다 (데스크톱은 메인이 띄운다)
  contextMenu: (id, x = 0, y = 0) => {
    const state = documents.get(id);
    if (!state || !menuBar) return;
    const others = host.tabs.filter((tab) => tab !== state);
    const right = host.tabs.slice(host.tabs.indexOf(state) + 1);
    const closeAll = (tabs) => tabs.forEach((tab) => requestCloseTab(tab));
    const frame = tabsFrame.getBoundingClientRect();
    menuBar.popupAt(
      [
        { label: "탭 닫기", accelerator: "Alt+W", click: () => requestCloseTab(state) },
        { label: "다른 탭 닫기", enabled: others.length > 0, click: () => closeAll(others) },
        { label: "오른쪽 탭 닫기", enabled: right.length > 0, click: () => closeAll(right) },
        { type: "separator" },
        { label: "경로 복사", enabled: !!state.filePath, click: () => navigator.clipboard?.writeText(state.filePath).catch(() => {}) },
        { type: "separator" },
        { label: "닫은 탭 다시 열기", enabled: !!host.closedPaths?.length, click: () => reopenClosedTab() },
      ],
      frame.left + x,
      frame.top + y
    );
  },
});

// 대소문자만 바꾸는 폴더 이름이 중간에 멈춰 숨은 임시 폴더(.wenote-moving-<번호>-<이름>)가 남았으면 한 번 알린다 (사이드바는 숨은 폴더를 보이지 않는다)
const warnedStranded = new Set();
const warnStrandedFolders = async (dir) => {
  let names = [];
  try {
    names = await fs.promises.readdir(dir);
  } catch {
    return;
  }
  for (const name of names) {
    if (!name.startsWith(MOVING_PREFIX) || warnedStranded.has(`${dir}/${name}`)) continue;
    warnedStranded.add(`${dir}/${name}`);
    const intended = name.slice(MOVING_PREFIX.length).replace(/^[0-9a-z]+-/, "");
    notify(`'${path.basename(dir)}' 폴더에 이름을 바꾸다 멈춘 폴더가 숨어 있어요: '${name}'. 파일 탐색기에서 이름을 '${intended}'(으)로 바꿔 주세요.`, "warning");
  }
};

// ── 사이드바 통로 (sidebarPreload.cjs의 window.wenoteSidebar) ────────

const folderSearch = { generation: 0 };

const connectSidebar = () => ({
  platform: isMac ? "darwin" : "web",
  ready: () => sendSidebar(),
  onState: (listener) => {
    sidebarBridge.onState = listener;
  },
  list: async (dir) => {
    if (typeof dir !== "string" || !dir.startsWith("/")) return { error: "폴더를 찾지 못했어요." };
    if ((await vfs.permissionOf(dir)) !== "granted") return { error: "이 폴더를 다시 열어야 볼 수 있어요. 위의 폴더 이름을 눌러 다시 열어 주세요." };
    warnStrandedFolders(dir);
    const result = await listFolder(dir);
    // 가상 맨 위("/")로는 올라가지 않는다
    if (!result.error && result.parent === "/") result.parent = null;
    return result;
  },
  search: async (dir, query) => {
    if (typeof dir !== "string" || (await vfs.permissionOf(dir)) !== "granted") return { error: "이 폴더에서는 찾을 수 없어요." };
    if (typeof query !== "string" || query.length > 200) return { results: [], truncated: false };
    folderSearch.generation += 1;
    const generation = folderSearch.generation;
    return searchFolder(dir, query, readTextFile, { shouldStop: () => folderSearch.generation !== generation });
  },
  open: async (filePath, options) => {
    if (typeof filePath !== "string" || !isDocumentPath(filePath)) return;
    const find = typeof options?.find === "string" ? options.find : null;
    await openPaths([filePath], activeState() || null, { find });
    if (host.sidebarMode === "overlay") setSidebarVisible(false);
  },
  openFolder: () => openWorkspaceDialog(),
  setWorkspace: async (dir) => {
    if (typeof dir !== "string" || !dir.startsWith("/")) return;
    let found = false;
    try {
      found = (await ensureAccess(dir)) && (await fs.promises.stat(dir)).isDirectory();
    } catch {
      found = false;
    }
    if (found) {
      setWorkspace(dir);
      restorePendingFiles(dir);
      return;
    }
    if ((await vfs.permissionOf(dir)) === "granted" || (await vfs.permissionOf(dir)) === null) {
      settings.removeRecentWorkspace(dir);
      sendSidebar();
      notify(`'${path.basename(dir)}' 폴더를 찾지 못했어요. 옮겼거나 지웠을 수 있어요.`, "warning");
    } else notify(`'${path.basename(dir)}' 폴더를 열려면 브라우저가 묻는 권한을 허락해 주세요.`, "warning");
  },
  closeWorkspace: () => setWorkspace(null),
  // 파일 탐색기에서 보기는 브라우저에서 할 수 없다 (사이드바가 메뉴에서 뺀다)
  showFolder: null,
  newDocument: (dir, name) => {
    const state = activeState();
    if (!state || typeof dir !== "string") return;
    send(state, "folder:ask-new-document", { dir, name: typeof name === "string" ? name : path.basename(dir) });
    state.frame.contentWindow?.focus();
  },
  newTab: () => addTab(),
  rename: (target) => {
    const state = activeState();
    const { path: filePath, name } = target || {};
    if (!state || !host.workspace || typeof filePath !== "string" || typeof name !== "string") return;
    send(state, "folder:ask-rename", { path: filePath, name, kind: target?.kind === "folder" ? "folder" : "file", scopeRoot: host.workspace });
    state.frame.contentWindow?.focus();
  },
  findInDocument: (text) => {
    const state = activeState();
    if (state && typeof text === "string") send(state, "doc:find", text.slice(0, 200));
  },
  // 새 폴더·지우기·옮기기는 고른 탭의 문서 화면이 묻는다 (데스크톱 main.cjs와 같다)
  newFolder: (dir, name) => {
    const state = activeState();
    if (!state || !insideWorkspace(dir)) return;
    send(state, "folder:ask-new-folder", { dir, name: typeof name === "string" ? name : path.basename(dir) });
    state.frame.contentWindow?.focus();
  },
  remove: (target) => {
    const state = activeState();
    const { path: filePath, name } = target || {};
    if (!state || !insideWorkspace(filePath, { strict: true }) || typeof name !== "string") return;
    send(state, "folder:ask-delete", { path: filePath, name, scopeRoot: host.workspace });
    state.frame.contentWindow?.focus();
  },
  move: (target) => {
    const state = activeState();
    const { path: filePath, name, destDir } = target || {};
    if (!state || !insideWorkspace(filePath, { strict: true }) || !insideWorkspace(destDir)) return;
    send(state, "folder:ask-move", { path: filePath, name, destDir, destName: path.basename(destDir), scopeRoot: host.workspace });
    state.frame.contentWindow?.focus();
  },
  duplicate: async (filePath) => {
    if (!insideWorkspace(filePath, { strict: true }) || !isDocumentPath(filePath)) return;
    try {
      if (!(await ensureAccess(filePath))) throw Object.assign(new Error(""), { code: "EACCES" });
      const copy = await duplicateDocument(filePath);
      notifyFilesChanged();
      notify(`'${path.basename(copy)}'(으)로 복제했어요.`, "success");
    } catch (error) {
      notify(errorText(error, "복제하지 못했어요."), "error");
    }
  },
  // 웹판의 경로는 고른 폴더 이름부터 시작한다 (/폴더/문서.md)
  copyPath: (filePath) => {
    if (insideWorkspace(filePath)) navigator.clipboard?.writeText(filePath).catch(() => {});
  },
  github: { info: async () => null, run: () => {} },
  hide: () => toggleSidebar(),
  resize: (phase) => {
    if (phase === "end") {
      if (host.dragWidth == null) return;
      settings.set("sidebarWidth", clampSidebarWidth(host.dragWidth));
      host.dragWidth = null;
      layoutTabs();
      return;
    }
    const frameLeft = sidebarFrame.getBoundingClientRect().left - area.getBoundingClientRect().left;
    let width = clampSidebarWidth(sidebarBridge.pointerX + frameLeft);
    const areaWidth = area.getBoundingClientRect().width;
    if (host.sidebarMode !== "overlay") width = Math.min(width, Math.max(clampSidebarWidth(settings.get("sidebarWidth")), areaWidth - MIN_DOCUMENT_WIDTH));
    host.dragWidth = width;
    layoutTabs();
  },
});

// ── 단축키 ────────────────────────────────────────────────────────────

/** 문서·탭 줄·사이드바·바깥 틀 어디서 눌러도 같은 단축키가 메뉴처럼 돈다 (frames/bridge.js가 부른다) */
const handleKey = (event) => {
  if (event.defaultPrevented) return false;
  const command = matchShortcut(event, isMac);
  if (!command) return false;
  event.preventDefault();
  event.stopPropagation();
  menuBar?.close();
  runShortcut(command);
  return true;
};

const runShortcut = (command) => {
  if (command.startsWith("send:")) menuActions.send(command.slice(5));
  else if (command === "openDialog") openDialog();
  else if (command === "newDocument") menuActions.newDocument();
  else if (command === "closeTab") menuActions.closeTab();
  else if (command === "nextTab") menuActions.nextTab(1);
  else if (command === "previousTab") menuActions.nextTab(-1);
  else if (command === "toggleSidebar") toggleSidebar();
  else if (command === "toggleMemoMode") menuActions.setMemoMode(!settings.get("memoMode"));
};

// ── 그림·서식 파일 읽어 주기 (서비스 워커가 묻는다, public/sw.js) ──────

const answerAsset = async ({ data, ports }) => {
  if (data?.type !== "wenote-asset" || data.shellId !== SHELL_ID || !ports?.[0]) return;
  const port = ports[0];
  const filePath = typeof data.path === "string" ? data.path : "";
  // 그림·CSS·글꼴만 읽어 준다 (스크립트·HTML·문서는 읽지 않는다)
  if (!isDocumentAssetPath(filePath)) {
    port.postMessage({ ok: false, error: "읽지 않는 파일" });
    return;
  }
  try {
    if ((await vfs.permissionOf(filePath)) !== "granted") throw new Error("권한 없음");
    const bytes = await fs.promises.readFile(filePath);
    const ext = path.extname(filePath).toLowerCase();
    const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    port.postMessage({ ok: true, bytes: buffer, contentType: isImagePath(filePath) ? mimeTypeOf(filePath) : STYLE_TYPES[ext] || "application/octet-stream" }, [buffer]);
  } catch (error) {
    port.postMessage({ ok: false, error: error.message });
  }
};

const startServiceWorker = async () => {
  if (!("serviceWorker" in navigator)) return false;
  navigator.serviceWorker.addEventListener("message", answerAsset);
  navigator.serviceWorker.startMessages?.();
  try {
    await navigator.serviceWorker.register("sw.js", { scope: "./" });
    await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) {
      await Promise.race([
        new Promise((resolve) => navigator.serviceWorker.addEventListener("controllerchange", resolve, { once: true })),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
    }
    return true;
  } catch (error) {
    console.error("[wenote] 서비스 워커를 띄우지 못했어요. 문서 옆 그림이 보이지 않을 수 있어요.", error);
    return false;
  }
};

// ── 다른 브라우저 탭과 나누는 것 ──────────────────────────────────────

const UNTITLED_DRAFT_PREFIX = "editor-draft:desktop-untitled-";
const MAX_RECOVERY_TABS = 5;

const readLive = () => {
  try {
    return JSON.parse(localStorage.getItem(LIVE_KEY) || "{}") || {};
  } catch {
    return {};
  }
};

const writeLive = () => {
  try {
    const now = Date.now();
    const live = Object.fromEntries(Object.entries(readLive()).filter(([id, item]) => id !== SHELL_ID && now - (item?.at || 0) < LIVE_MS));
    live[SHELL_ID] = { at: now, untitled: host.tabs.filter((tab) => !tab.filePath).map((tab) => tab.untitledId) };
    localStorage.setItem(LIVE_KEY, JSON.stringify(live));
  } catch {
    // 적지 못해도 이 탭은 그대로 쓴다
  }
};

const dropLive = () => {
  try {
    const live = readLive();
    delete live[SHELL_ID];
    localStorage.setItem(LIVE_KEY, JSON.stringify(live));
  } catch {
    // 무시
  }
};

/** 지난번에 저장하지 않고 닫은 새 문서 보관본 (다른 브라우저 탭에서 쓰고 있는 것은 뺀다) */
const orphanUntitledIds = () => {
  const now = Date.now();
  const busy = new Set(Object.values(readLive()).filter((item) => now - (item?.at || 0) < LIVE_MS).flatMap((item) => item.untitled || []));
  return drafts
    .keys()
    .filter((key) => key.startsWith(UNTITLED_DRAFT_PREFIX))
    .map((key) => key.slice(UNTITLED_DRAFT_PREFIX.length))
    .filter((id) => !busy.has(id))
    .slice(0, MAX_RECOVERY_TABS);
};

// 권한을 다시 받아야 열 수 있던 지난번 파일 (그 폴더를 다시 열면 연다)
let pendingFiles = [];
const restorePendingFiles = (dir) => {
  const files = pendingFiles.filter((filePath) => isInside(dir, filePath));
  if (!files.length) return;
  pendingFiles = pendingFiles.filter((filePath) => !files.includes(filePath));
  openPaths(files, activeState(), { quiet: true });
};

// ── 시작 ──────────────────────────────────────────────────────────────

const buildLayout = () => {
  const bar = document.getElementById("menubar");
  menuBar = createMenuBar(bar);
  area = document.getElementById("area");
  tabsFrame = document.createElement("iframe");
  tabsFrame.className = "tabs-frame";
  tabsFrame.title = "열린 문서 탭";
  tabsFrame.src = "tabs.html";
  sidebarFrame = document.createElement("iframe");
  sidebarFrame.className = "sidebar-frame";
  sidebarFrame.title = "문서 목록";
  sidebarFrame.hidden = true;
  sidebarFrame.src = "sidebar.html";
  area.append(tabsFrame, sidebarFrame);
  if (!supported) {
    const notice = document.getElementById("notice");
    notice.hidden = false;
    notice.querySelector("span").textContent =
      "이 브라우저에서는 폴더를 열거나 그 자리에 저장할 수 없어요. 파일을 불러와 고친 뒤 내려받아 저장해요. Chrome 또는 Edge를 권해요.";
    notice.querySelector("button").addEventListener("click", () => {
      notice.hidden = true;
      layoutTabs();
    });
  }
  new ResizeObserver(() => layoutTabs()).observe(area);
};

const start = async () => {
  window.wenoteShell = {
    id: SHELL_ID,
    connectDocument,
    connectTabs,
    connectSidebar,
    handleKey,
    openHandles: (handles, win) => openHandles(handles, [...documents.values()].find((item) => item.frame.contentWindow === win) || activeState()),
    sidebarPointer: (x) => {
      sidebarBridge.pointerX = x;
    },
    documentFocused: (win) => {
      const state = [...documents.values()].find((item) => item.frame.contentWindow === win);
      if (state && host.sidebarMode === "overlay") setSidebarVisible(false);
      menuBar?.close();
    },
  };
  await Promise.all([vfs.loadRoots(), loadDrafts(), startServiceWorker()]);
  buildLayout();

  // 지난번 작업 폴더: 권한이 남아 있으면 바로 열고, 아니면 사이드바의 최근 폴더에서 눌러 다시 연다
  const savedWorkspace = settings.get("workspace");
  if (typeof savedWorkspace === "string" && savedWorkspace.startsWith("/") && (await vfs.permissionOf(savedWorkspace)) === "granted") {
    host.workspace = savedWorkspace;
  }
  // 지난번 열려 있던 파일: 권한이 남아 있는 것만 다시 연다
  const openFiles = (settings.get("openFiles") || []).filter((filePath) => typeof filePath === "string");
  const restorable = [];
  for (const filePath of openFiles) {
    if ((await vfs.permissionOf(filePath)) === "granted") restorable.push(filePath);
    else pendingFiles.push(filePath);
  }
  const orphans = orphanUntitledIds();
  let guide = null;
  if (!restorable.length && !orphans.length && !settings.get("guideShown")) {
    try {
      // 예제를 받는 동안에는 메뉴를 열지 않는다(뒤늦게 열린 예제가 사용자가 연 문서를 가리지 않게). 받기가 멈추면(끊긴 연결 등)
      // 메뉴 없는 화면에 머물지 않도록 기다리는 시간을 둔다. 그때는 예제 없이 시작하고 다음에 다시 연다.
      guide = await Promise.race([
        prepareGuide(),
        new Promise((_, reject) => setTimeout(() => reject(new Error("예제를 받는 데 너무 오래 걸려요.")), GUIDE_TIMEOUT_MS)),
      ]);
      settings.set("guideShown", true);
    } catch (error) {
      console.error("[wenote] 예제를 풀지 못했어요.", error);
    }
  }
  orphans.forEach((untitledId) => addTab({ untitledId }));
  const opening = guide ? [guide] : restorable;
  if (opening.length) await openPaths(opening, host.tabs.length ? null : addTab(), { quiet: true });
  if (!host.tabs.length) addTab();
  // 초기 예제/복원이 끝나기 전에 연 파일의 활성 탭을 뒤늦은 초기화가 빼앗지 않게 한다.
  refreshMenu();
  window.addEventListener("keydown", handleKey);
  layoutTabs();
  writeLive();
  setInterval(writeLive, LIVE_MS / 3);
  setInterval(checkActiveFile, CHECK_INTERVAL_MS);
  document.addEventListener("visibilitychange", checkActiveFile);

  // 브라우저 탭을 닫을 때: 저장하지 않은 문서가 있으면 브라우저가 묻게 하고, 열린 파일을 기억한다
  window.addEventListener("beforeunload", (event) => {
    if (host.tabs.some((tab) => tab.dirty)) {
      event.preventDefault();
      event.returnValue = "";
    }
  });
  window.addEventListener("pagehide", () => {
    settings.set("openFiles", host.tabs.map((tab) => tab.filePath).filter(Boolean));
    dropLive();
  });
};

start();
