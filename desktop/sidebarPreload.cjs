// 사이드바 화면(renderer/sidebar.html)에 열어 주는 통로. 창 왼쪽에서 작업 폴더의 문서 목록을 보여 준다.
// 문서를 열고 이름을 묻는 일은 메인 프로세스와 고른 탭의 문서 화면이 한다 (사이드바는 부탁만 한다).
const { contextBridge, ipcRenderer } = require("electron");

// 문서 화면을 확대하면 같은 주소인 사이드바도 함께 커진다(main.cjs zoomContents). 탭 줄처럼 그만큼 되돌려 줄인다.
ipcRenderer.on("sidebar:zoom", (_event, factor) => {
  if (Number.isFinite(factor) && factor > 0) document.documentElement.style.zoom = String(1 / factor);
});

contextBridge.exposeInMainWorld("wenoteSidebar", {
  platform: process.platform,
  /** 사이드바가 그릴 준비가 됐다 (지금 상태를 보내 달라) */
  ready: () => ipcRenderer.send("sidebar:ready"),
  /** 상태가 바뀌면 { workspace, recent, active, overlay }를 받는다 */
  onState: (listener) => ipcRenderer.on("sidebar:state", (_event, payload) => listener(payload)),
  /** 폴더 하나의 문서·하위 폴더 목록. { dir, name, parent, entries, truncated } | { error } */
  list: (dir) => ipcRenderer.invoke("folder:list", dir),
  /** dir과 하위 폴더의 문서에서 query를 찾는다. { results, truncated } | { error } */
  search: (dir, query) => ipcRenderer.invoke("folder:search", { dir, query }),
  /** 문서를 이 창의 탭으로 연다 (이미 열려 있으면 그 탭으로). options.find: 연 뒤 그 말을 찾는다 */
  open: (filePath, options) => ipcRenderer.send("sidebar:open", filePath, options || null),
  /** 폴더 고르기 창을 띄워 작업 폴더로 연다 */
  openFolder: () => ipcRenderer.send("sidebar:open-folder"),
  /** 이 폴더를 작업 폴더로 연다 (최근 폴더, 지금 문서의 폴더) */
  setWorkspace: (dir) => ipcRenderer.send("sidebar:set-workspace", dir),
  /** 작업 폴더를 닫는다 (파일은 그대로) */
  closeWorkspace: () => ipcRenderer.send("sidebar:close-workspace"),
  /** 파일 탐색기(Finder)에서 이 폴더를 연다 */
  showFolder: (dir) => ipcRenderer.send("sidebar:show-folder", dir),
  /** 이 폴더에 새 문서: 고른 탭이 이름을 묻고 만든다 */
  newDocument: (dir, name) => ipcRenderer.send("sidebar:new-document", { dir, name }),
  /** 저장하지 않은 새 문서 탭 */
  newTab: () => ipcRenderer.send("sidebar:new-tab"),
  /** 이름 바꾸기: 고른 탭이 새 이름을 묻고 링크까지 고친다 */
  rename: (target) => ipcRenderer.send("sidebar:rename", target),
  /** 이 폴더 안에 새 폴더: 고른 탭이 이름을 묻고 만든다 */
  newFolder: (dir, name) => ipcRenderer.send("sidebar:new-folder", { dir, name }),
  /** 지우기: 고른 탭이 무엇이 사라지는지 보여 주고 확인을 받는다. target: { path, name, kind } */
  remove: (target) => ipcRenderer.send("sidebar:delete", target),
  /** 끌어 옮기기: 고른 탭이 링크를 고칠 문서를 보여 주고 확인을 받는다. target: { path, name, destDir } */
  move: (target) => ipcRenderer.send("sidebar:move", target),
  /** 문서를 같은 폴더에 '이름 복사본'으로 복제한다 */
  duplicate: (filePath) => ipcRenderer.send("sidebar:duplicate", filePath),
  /** 경로를 글자판에 복사한다 */
  copyPath: (filePath) => ipcRenderer.send("sidebar:copy-path", filePath),
  /** 고른 탭의 문서에서 이 말을 찾는다 */
  findInDocument: (text) => ipcRenderer.send("sidebar:find", text),
  /** GitHub 저장소: 문서가 든 연결 { link } 과 올리기·내려받기 (고른 탭이 한다) */
  github: {
    info: (target) => ipcRenderer.invoke("github:info", target || null),
    run: (direction) => ipcRenderer.send("sidebar:github", direction),
  },
  /** 사이드바를 닫는다 (보기 → 사이드바, Ctrl+\로 다시 연다) */
  hide: () => ipcRenderer.send("sidebar:toggle"),
  /** 폭 바꾸기: "start"로 시작해 "move"마다 메인이 마우스 자리로 폭을 정하고 "end"에 기억한다 */
  resize: (phase) => ipcRenderer.send("sidebar:resize", phase),
});
