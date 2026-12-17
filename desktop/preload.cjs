// 화면(renderer)에 열어 주는 통로. 화면은 Node·파일 시스템에 직접 닿지 않고 window.wenote만 쓴다.
const { contextBridge, ipcRenderer, webUtils } = require("electron");

const EVENTS = ["doc:load", "doc:find", "doc:external", "doc:dirty-query", "app:toast", "menu:command", "app:close-request", "settings:book-mode", "settings:page-view", "settings:memo-mode", "settings:auto-save", "settings:user-name", "sidebar:status", "folder:ask-new-document", "folder:ask-rename", "folder:ask-new-folder", "folder:ask-delete", "folder:ask-move", "doc:paste-plain"];

// 자동 보관 저장소: 처음에 디스크의 보관본을 모두 읽어 두고, 읽기는 메모리에서, 쓰기는 메인 프로세스가 바로 디스크에 한다
let draftCache = null;
const loadDrafts = () => {
  if (!draftCache) draftCache = new Map(Object.entries(ipcRenderer.sendSync("drafts:load-all") || {}));
  return draftCache;
};

// Ctrl(Mac은 Cmd)+휠로 확대·축소한다 (메뉴 보기 → 확대·축소와 같은 단계). 마우스 휠은 한 칸에 한 단계,
// 터치패드처럼 작은 휠 신호가 연달아 오면 모아서 한 단계씩 바꾼다. 화면에서 받아 처리하므로 Chromium 기본 확대는 일어나지 않는다.
const WHEEL_STEP = 100;
let wheelSum = 0;
const zoomByWheel = (event) => {
  if (!(event.ctrlKey || event.metaKey) || event.shiftKey) return;
  event.preventDefault();
  const delta = event.deltaMode === 1 ? event.deltaY * 33 : event.deltaY;
  if (!delta) return;
  // 마우스 휠 한 칸 (보통 100px 남짓)
  if (Math.abs(delta) >= WHEEL_STEP / 2) {
    wheelSum = 0;
    ipcRenderer.send("view:zoom", delta < 0 ? 1 : -1);
    return;
  }
  wheelSum += delta;
  if (Math.abs(wheelSum) < WHEEL_STEP) return;
  ipcRenderer.send("view:zoom", wheelSum < 0 ? 1 : -1);
  wheelSum = 0;
};
window.addEventListener("wheel", zoomByWheel, { capture: true, passive: false });

contextBridge.exposeInMainWorld("wenote", {
  platform: process.platform,
  /** 이 창이 열 문서: { filePath, name, content, windowId, bookMode } */
  getInitialDocument: () => ipcRenderer.invoke("doc:initial"),
  /** 저장. 경로가 없거나 saveAs면 저장 창을 띄운다. 취소하면 null, 실패하면 { error }. auto(자동 저장)면 다른 프로그램이 고친 파일에 { conflict: true } */
  save: (content, saveAs = false, { auto = false } = {}) => ipcRenderer.invoke("doc:save", { content, saveAs, auto }),
  setDirty: (dirty) => ipcRenderer.send("doc:dirty", dirty),
  /** 이미지를 문서 옆 images/에 저장하고 { src } (문서 기준 상대 경로)를 받는다 */
  saveImage: (image) => ipcRenderer.invoke("image:save", image),
  /** 문서를 연다 (이미 열려 있으면 그 탭으로). options.find: 연 뒤 그 말을 찾는다 */
  openPaths: (paths, options) => ipcRenderer.invoke("doc:open-paths", paths, options || null),
  /** 창 왼쪽 사이드바(작업 폴더의 문서 목록) 보이기·숨기기 */
  toggleSidebar: () => ipcRenderer.send("view:sidebar"),
  /** 문서 이름 바꾸기 계획: 무엇이 바뀌는지 (아직 바꾸지 않는다). { token, from, to, folderFrom, folderTo, edits, unsaved } | { error } */
  planRename: (filePath, name, scopeRoot) => ipcRenderer.invoke("folder:rename-plan", { filePath, name, scopeRoot }),
  /** 계획대로 이름을 바꾸고 링크를 고친다. { to, updated, failed } | { error } */
  applyRename: (token) => ipcRenderer.invoke("folder:rename-apply", token),
  /** 서식 없이 붙여넣기를 편집기가 받지 않았을 때 브라우저 동작으로 붙인다 */
  pasteAndMatchStyle: () => ipcRenderer.send("doc:paste-match-style"),
  /** 끌어 옮기기 계획: 문서(하위 문서 폴더 함께)·폴더를 destDir로. 이름 바꾸기와 같은 모양이고 applyRename으로 옮긴다 */
  planMove: (filePath, destDir, scopeRoot) => ipcRenderer.invoke("folder:move-plan", { filePath, destDir, scopeRoot }),
  /** 빠르게 열기·노트 링크: 작업 폴더(없으면 이 문서의 폴더) 아래 문서. { root, rootName, files: [{ path, rel }], truncated } */
  listDocuments: () => ipcRenderer.invoke("folder:documents"),
  /** 사이드바: 그 폴더 안에 새 폴더. { dirPath, name } 또는 { error } */
  createFolder: (dir, name) => ipcRenderer.invoke("folder:new-folder", { dir, name }),
  /** 지우기 계획: 무엇이 사라지는지 (아직 지우지 않는다). { token, kind, name, files, folders, subpageFolder, open, unsaved, trash } | { error } */
  planDelete: (target, scopeRoot) => ipcRenderer.invoke("folder:delete-plan", { target, scopeRoot }),
  /** 계획대로 지운다 (데스크톱은 휴지통으로). { name, kind } | { error } */
  applyDelete: (token) => ipcRenderer.invoke("folder:delete-apply", token),
  /** 사이드바: 그 폴더에 새 문서(# 제목)를 만들고 탭으로 연다. { filePath } 또는 { error } */
  createDocument: (dir, title) => ipcRenderer.invoke("folder:new-document", { dir, title }),
  /** GitHub 저장소 (파일 → GitHub 저장소) */
  github: {
    /** 이 문서·폴더가 든 연결. { link: { folder, name, repo, branch } | null, folder, hasToken } */
    info: (target) => ipcRenderer.invoke("github:info", target || null),
    /** 주고받을 폴더를 고른다. 취소하면 null */
    pickFolder: (current) => ipcRenderer.invoke("github:pick-folder", current || null),
    /** 폴더와 저장소를 잇는다. token을 비우면 넣어 둔 토큰. { link, empty } | { error } */
    connect: (options) => ipcRenderer.invoke("github:connect", options),
    /** 연결을 푼다 (파일은 그대로). { ok, hasToken } */
    disconnect: (folder) => ipcRenderer.invoke("github:disconnect", folder),
    /** direction "upload" | "download". { ok, downloaded, uploaded, copies, … } | { needsSetup } | { error } */
    sync: (filePath, direction) => ipcRenderer.invoke("github:sync", { filePath, direction }),
    /** 토큰 만들기부터 올리기까지 그림으로 짚어 주는 안내 문서를 새 탭에 연다 */
    openGuide: () => ipcRenderer.invoke("github:open-guide"),
  },
  /** 이 문서 아래에 하위 문서를 만든다 (문서 옆 "문서 이름" 폴더). { filePath, href, title } 또는 { error } */
  createSubpage: (title) => ipcRenderer.invoke("doc:create-subpage", title),
  /** 내보내기. format "html" | "pdf". 취소하면 null, 실패하면 { error } */
  exportDocument: (format, html, fontCss, pageSetup) => ipcRenderer.invoke("doc:export", { format, html, fontCss, pageSetup }),
  /** 인쇄 창을 띄운다 (PDF 내보내기와 같은 HTML·용지). { success } | { canceled } | { error } */
  printDocument: (html, fontCss, pageSetup) => ipcRenderer.invoke("doc:print", { html, fontCss, pageSetup }),
  /** 편집 용지를 기억한다 (마크다운은 파일별, asDefault면 새 문서 기본값으로도) */
  setPageSetup: (setup, asDefault = false) => ipcRenderer.invoke("page:set", { setup, asDefault }),
  /** 문서 서식(제목·본문 글꼴 등)을 이 문서에 기억한다. asDefault면 새 문서에도 쓴다 */
  setDocStyle: (style, asDefault = false) => ipcRenderer.invoke("style:set", { style, asDefault }),
  /** 쪽 윤곽 켜고 끄기 (모든 창) */
  setPageView: (enabled) => ipcRenderer.send("settings:page-view", enabled),
  /** 메모장 모드 켜고 끄기 (모든 창) */
  setMemoMode: (enabled) => ipcRenderer.send("settings:memo-mode", enabled),
  /** 메모를 쓴 사람 이름을 정한다. 빈 값이면 컴퓨터 사용자 이름. 적용된 이름을 돌려준다 */
  setUserName: (name) => ipcRenderer.invoke("settings:user-name", name),
  openLink: (url) => ipcRenderer.send("shell:open-link", url),
  /** 창 닫기 요청에 답한다. confirmed=false면 닫지 않는다(저장 취소). discardDraftKey: 닫은 뒤 지울 자동 보관본 */
  answerClose: (confirmed, discardDraftKey) => ipcRenderer.send("window:close", confirmed, discardDraftKey || null),
  /** 다른 프로그램이 파일을 고쳤을 때 다시 불러와도 되는지 묻는 것에 답한다 */
  answerDirty: (id, dirty) => ipcRenderer.send("doc:dirty-answer", id, !!dirty),
  /** 닫기 전 확인에 답한다: 입력을 모두 반영한 뒤 저장하지 않은 내용이 있는지, 불러오지 않은 보관본의 키 */
  answerCloseCheck: (dirty, pendingDraftKey) => ipcRenderer.send("window:close-check", dirty, pendingDraftKey || null),
  /** 끌어놓은 파일의 경로 */
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file) || "";
    } catch {
      return "";
    }
  },
  /** 편집기 자동 보관 저장소 (editor/lib/localDrafts.js가 쓰는 localStorage 모양) */
  drafts: {
    getItem: (key) => loadDrafts().get(String(key)) ?? null,
    setItem: (key, value) => {
      loadDrafts().set(String(key), String(value));
      ipcRenderer.send("drafts:set", String(key), String(value));
    },
    removeItem: (key) => {
      if (!loadDrafts().delete(String(key))) return;
      ipcRenderer.send("drafts:remove", String(key));
    },
  },
  /** 메인에서 오는 알림을 듣는다. 듣기를 멈추는 함수를 돌려준다. */
  on: (channel, listener) => {
    if (!EVENTS.includes(channel)) throw new Error(`알 수 없는 이벤트: ${channel}`);
    const wrapped = (_event, payload) => listener(payload);
    ipcRenderer.on(channel, wrapped);
    return () => ipcRenderer.removeListener(channel, wrapped);
  },
});
