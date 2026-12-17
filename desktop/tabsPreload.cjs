// 탭 줄 화면(renderer/tabs.html)에 열어 주는 통로. 문서 화면의 preload.cjs와 따로 둔다.
const { contextBridge, ipcRenderer } = require("electron");

// 문서 화면을 확대하면 같은 주소인 탭 줄도 함께 커진다(main.cjs zoomContents). 그만큼 되돌려 줄여 늘 같은 크기로 보인다.
ipcRenderer.on("tabs:zoom", (_event, factor) => {
  if (Number.isFinite(factor) && factor > 0) document.documentElement.style.zoom = String(1 / factor);
});

// 창 왼쪽 사이드바가 탭 줄 왼쪽을 덮는 폭(px). 탭은 그 오른쪽부터 놓는다 (main.cjs layoutTabs).
ipcRenderer.on("tabs:inset", (_event, inset) => {
  const value = Number.isFinite(inset) && inset > 0 ? inset : 0;
  document.documentElement.style.setProperty("--sidebar-inset", `${value}px`);
});

// 사이드바를 숨겼으면 탭 줄 왼쪽 끝에 사이드바 열기 단추를 보인다 (tabs.css의 .is-sidebar-hidden)
ipcRenderer.on("tabs:sidebar", (_event, visible) => {
  document.documentElement.classList.toggle("is-sidebar-hidden", !visible);
});

contextBridge.exposeInMainWorld("wenoteTabs", {
  /** 탭 목록이 바뀌면 { tabs: [{ id, title, dirty, path }], activeId }를 받는다 */
  onUpdate: (listener) => ipcRenderer.on("tabs:update", (_event, payload) => listener(payload)),
  /** 탭 줄이 그릴 준비가 됐다 (지금 목록을 보내 달라) */
  ready: () => ipcRenderer.send("tabs:ready"),
  activate: (id) => ipcRenderer.send("tabs:activate", id),
  close: (id) => ipcRenderer.send("tabs:close", id),
  newTab: () => ipcRenderer.send("tabs:new"),
  move: (id, index) => ipcRenderer.send("tabs:move", id, index),
  toggleSidebar: () => ipcRenderer.send("tabs:toggle-sidebar"),
  /** 탭 오른쪽 클릭 메뉴 (다른 탭 닫기·경로 복사 등). 메인이 그 자리에 띄운다 */
  contextMenu: (id) => ipcRenderer.send("tabs:context-menu", id),
});
