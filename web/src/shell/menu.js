// 바깥 틀 위쪽의 메뉴 막대 (데스크톱 앱의 앱 메뉴 desktop/main/menu.cjs를 웹에 맞게 옮긴 것)
// 브라우저가 먼저 가져가는 단축키(Ctrl+N·Ctrl+W·Ctrl+Tab)는 Alt 조합으로 바꿨다 (keys.js와 같다).
// GitHub 저장소·AI 연결은 데스크톱과 같은 자리에 두고, 누르면 PC 설치형에서만 된다고 알린다 (새 창·파일 탐색기에서 보기는 뺀다).

const isMac = /Mac/i.test(navigator.platform || navigator.userAgent || "");
// Heroicons (24 outline): check, chevron-right
const ICONS = { check: "m4.5 12.75 6 6 9-13.5", chevron: "m8.25 4.5 7.5 7.5-7.5 7.5" };
const icon = (name) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "2");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  path.setAttribute("d", ICONS[name]);
  svg.append(path);
  return svg;
};
/** PC 설치형 wenote를 내려받는 곳 */
export const DOWNLOAD_URL = "https://weniversity.co.kr/store/wenote/";
/** 메뉴 "다운로드": wenote 가족 PC 설치형 5개 (위니버시티 스토어). 다른 네 웹판의 client/host/family.js와 같은 목록 */
const FAMILY = [
  { name: "wenote", kind: "마크다운", url: DOWNLOAD_URL },
  { name: "wepdf", kind: "PDF", url: "https://weniversity.co.kr/store/wepdf/" },
  { name: "wedocs", kind: "한글(HWPX)", url: "https://weniversity.co.kr/store/wedocs/" },
  { name: "wecut", kind: "영상", url: "https://weniversity.co.kr/store/wecut/" },
  { name: "wesheet", kind: "시트(xlsx)", url: "https://weniversity.co.kr/store/wesheet/" },
];
const PC_ONLY = "PC 설치형";
const shortcut = (combo) => (isMac ? combo.replace(/Ctrl\+/g, "⌘").replace(/Alt\+/g, "⌥").replace(/Shift\+/g, "⇧") : combo);

/**
 * @param {object} options
 * @param {{ path: string, name: string, dir: string }[]} options.recentFiles
 * @param {boolean} options.bookMode
 * @param {boolean} options.pageView
 * @param {boolean} [options.memoMode] 보기 → 메모장 모드
 * @param {boolean} options.autoSave
 * @param {boolean} options.supported 이 브라우저가 폴더·파일을 바로 열고 저장할 수 있는지
 * @param {object} options.actions 메뉴에서 부르는 함수 (main.js)
 */
export const menuTemplate = ({ recentFiles, bookMode, pageView, memoMode = false, autoSave, supported, actions }) => [
  {
    label: "파일",
    submenu: [
      { label: "새 탭", accelerator: "Alt+N", click: actions.newDocument },
      // 탭 줄의 +와 새 탭은 마크다운이다. HTML·SVG는 여기서 만든다
      { label: "새 HTML 문서", click: actions.newHtmlDocument },
      { label: "새 SVG 그림", click: actions.newSvgDocument },
      { label: "열기…", accelerator: "Ctrl+O", click: actions.openDialog },
      { label: "폴더 열기…", click: actions.openFolder, enabled: supported },
      // Ctrl+Shift+P는 Firefox가 먼저 가져가므로(새 사생활 보호 창) 웹판은 메뉴로만
      { label: "빠르게 열기…", click: () => actions.send("quick-open") },
      {
        label: "최근 파일",
        submenu: recentFiles.length
          ? [
              ...recentFiles.map((file) => ({ label: file.name, detail: file.dir, click: () => actions.openPaths([file.path]) })),
              { type: "separator" },
              { label: "목록 지우기", click: actions.clearRecent },
            ]
          : [{ label: "최근 파일 없음", enabled: false }],
      },
      { type: "separator" },
      { label: "저장", accelerator: "Ctrl+S", click: () => actions.send("save") },
      { label: "다른 이름으로 저장…", accelerator: "Ctrl+Shift+S", click: () => actions.send("saveAs") },
      { label: "자동 저장", type: "checkbox", checked: autoSave, enabled: supported, click: () => actions.setAutoSave(!autoSave) },
      {
        label: "내보내기",
        submenu: [
          { label: "HTML (파일 하나로)…", click: () => actions.send("export:html") },
          { label: "PDF (인쇄)…", click: () => actions.send("export:pdf") },
        ],
      },
      { label: "인쇄…", accelerator: "Ctrl+P", click: () => actions.send("export:print") },
      // 데스크톱 앱과 같은 자리에 두되, 누르면 PC 설치형에서만 된다고 알린다
      {
        label: "GitHub 저장소",
        detail: PC_ONLY,
        submenu: [
          { label: "올리기", click: () => actions.desktopOnly("GitHub 저장소 연결") },
          { label: "내려받기", click: () => actions.desktopOnly("GitHub 저장소 연결") },
          { type: "separator" },
          { label: "폴더 연결…", click: () => actions.desktopOnly("GitHub 저장소 연결") },
          { label: "연결 안내", click: () => actions.desktopOnly("GitHub 저장소 연결") },
        ],
      },
      { type: "separator" },
      { label: "편집 용지…", accelerator: "F7", click: () => actions.send("page:setup") },
      { label: "문서 서식…", accelerator: "F6", click: () => actions.send("style:setup") },
      { label: "사용자 이름…", click: () => actions.send("user:name") },
      { type: "separator" },
      { label: "탭 닫기", accelerator: "Alt+W", click: actions.closeTab },
      // Ctrl+Shift+T는 브라우저가 먼저 가져가므로 메뉴로만
      { label: "닫은 탭 다시 열기", click: actions.reopenClosedTab },
    ],
  },
  {
    label: "편집",
    submenu: [
      { label: "실행 취소", accelerator: "Ctrl+Z", click: () => actions.send("edit:undo") },
      { label: "다시 실행", accelerator: isMac ? "Ctrl+Shift+Z" : "Ctrl+Y", click: () => actions.send("edit:redo") },
      { type: "separator" },
      { label: "찾기…", accelerator: "Ctrl+F", click: () => actions.send("edit:find") },
      { label: "바꾸기…", accelerator: isMac ? "Ctrl+Alt+F" : "Ctrl+H", click: () => actions.send("edit:replace") },
    ],
  },
  {
    label: "보기",
    submenu: [
      { label: "편집", accelerator: "Ctrl+1", click: () => actions.send("mode:wysiwyg") },
      { label: "원문 (마크다운·HTML)", accelerator: "Ctrl+2", click: () => actions.send("mode:markdown") },
      { label: "미리보기", accelerator: "Ctrl+3", click: () => actions.send("mode:preview") },
      { type: "separator" },
      { label: "목차 보기·숨기기", accelerator: "Ctrl+Shift+O", click: () => actions.send("view:outline") },
      { label: "메모장 단추 보기·숨기기", click: () => actions.send("view:memo-button") },
      { label: "사이드바 보기·숨기기", accelerator: "Ctrl+\\", click: actions.toggleSidebar },
      { label: "메모장 모드", type: "checkbox", checked: memoMode, accelerator: "Ctrl+Shift+H", click: () => actions.setMemoMode(!memoMode) },
      { label: "쪽 윤곽", type: "checkbox", checked: pageView && !memoMode, click: () => actions.setPageView(!(pageView && !memoMode)) },
      { label: "위니북스 문법 (교재 모드)", type: "checkbox", checked: bookMode, click: () => actions.setBookMode(!bookMode) },
      { type: "separator" },
      { label: "다음 탭", accelerator: "Alt+PageDown", click: () => actions.nextTab(1) },
      { label: "이전 탭", accelerator: "Alt+PageUp", click: () => actions.nextTab(-1) },
      { type: "separator" },
      { label: "전체 화면", accelerator: "F11", click: actions.toggleFullScreen },
    ],
  },
  {
    label: "AI",
    submenu: [
      { label: "Claude Desktop에 연결…", detail: PC_ONLY, click: () => actions.desktopOnly("Claude Desktop 연결") },
      { label: "Claude Code에 연결…", detail: PC_ONLY, click: () => actions.desktopOnly("Claude Code 연결") },
      { label: "Claude Code 열기", detail: PC_ONLY, click: () => actions.desktopOnly("Claude Code 열기") },
      { label: "ChatGPT Desktop에 연결…", detail: PC_ONLY, click: () => actions.desktopOnly("ChatGPT Desktop 연결") },
      { label: "Codex에 연결…", detail: PC_ONLY, click: () => actions.desktopOnly("Codex 연결") },
      { label: "Codex 열기", detail: PC_ONLY, click: () => actions.desktopOnly("Codex 열기") },
      { label: "AI가 볼 노트 폴더…", detail: PC_ONLY, click: () => actions.desktopOnly("AI 연결") },
      { type: "separator" },
      { label: "Claude Desktop 연결 끊기", enabled: false },
      { label: "Claude Code 연결 끊기", enabled: false },
      { label: "ChatGPT Desktop 연결 끊기", enabled: false },
      { label: "Codex 연결 끊기", enabled: false },
    ],
  },
  {
    label: "도움말",
    submenu: [
      { label: "마크다운 문법 예제 열기", click: actions.openGuide },
      { label: "단축키", accelerator: "Ctrl+/", click: () => actions.send("help:shortcuts") },
      { label: "사용 라이선스", click: actions.showLicense },
      { label: "제3자 라이선스 고지", click: actions.showNotices },
      { type: "separator" },
      { label: "wenote 정보", click: actions.about },
    ],
  },
  // wenote 가족 5개의 PC 설치형 내려받는 곳. 지금 쓰는 wenote에 체크 표시
  {
    label: "다운로드",
    submenu: FAMILY.map((app) => ({
      label: app.name,
      detail: app.kind,
      ...(app.name === "wenote" ? { type: "checkbox", checked: true } : {}),
      click: () => window.open(app.url, "_blank", "noopener"),
    })),
  },
];

/**
 * 메뉴 막대를 그린다. 누르면 펼치고, 펼친 채 옆 메뉴에 마우스를 올리면 그 메뉴로 바뀐다 (데스크톱 메뉴처럼).
 * @returns {{ update(template): void, close(): void }}
 */
export const createMenuBar = (bar) => {
  let template = [];
  let openIndex = -1;
  let popup = null;
  let subPopup = null;
  // 열린 하위 메뉴를 연 항목 (ArrowLeft로 닫으면 초점을 돌려준다)
  let subOwner = null;

  const closeSub = () => {
    subPopup?.remove();
    subPopup = null;
  };
  const close = () => {
    closeSub();
    popup?.remove();
    popup = null;
    openIndex = -1;
    bar.querySelectorAll(".menubar-item").forEach((item) => item.classList.remove("is-open"));
  };

  // 오른쪽 클릭 메뉴 (탭 줄): 메뉴 막대와 같은 모양으로 그 자리에 띄운다
  let contextPopup = null;
  const closeContext = () => {
    closeSub();
    contextPopup?.remove();
    contextPopup = null;
  };

  const renderItems = (items, onPick) => {
    const list = document.createElement("div");
    list.className = "menubar-popup";
    list.setAttribute("role", "menu");
    for (const item of items) {
      if (item.type === "separator") {
        const line = document.createElement("div");
        line.className = "menubar-separator";
        line.setAttribute("role", "separator");
        list.append(line);
        continue;
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "menubar-entry";
      button.setAttribute("role", item.type === "checkbox" ? "menuitemcheckbox" : "menuitem");
      if (item.type === "checkbox") button.setAttribute("aria-checked", String(!!item.checked));
      button.disabled = item.enabled === false;
      const check = document.createElement("span");
      check.className = "menubar-check";
      if (item.type === "checkbox" && item.checked) check.append(icon("check"));
      const label = document.createElement("span");
      label.className = "menubar-label";
      label.textContent = item.label;
      button.append(check, label);
      if (item.detail) {
        const detail = document.createElement("span");
        detail.className = "menubar-detail";
        detail.textContent = item.detail;
        button.append(detail);
      }
      const accel = document.createElement("span");
      accel.className = "menubar-accel";
      if (item.submenu) accel.append(icon("chevron"));
      else accel.textContent = item.accelerator ? shortcut(item.accelerator) : "";
      button.append(accel);
      if (item.submenu) {
        button.setAttribute("aria-haspopup", "menu");
        const showSub = () => {
          closeSub();
          subOwner = button;
          subPopup = renderItems(item.submenu, onPick);
          subPopup.classList.add("is-sub");
          document.body.append(subPopup);
          const rect = button.getBoundingClientRect();
          const width = subPopup.offsetWidth;
          const left = rect.right + width > window.innerWidth ? rect.left - width : rect.right;
          subPopup.style.left = `${Math.max(4, left)}px`;
          subPopup.style.top = `${Math.max(4, Math.min(rect.top - 5, window.innerHeight - subPopup.offsetHeight - 4))}px`;
        };
        button.addEventListener("mouseenter", showSub);
        button.addEventListener("click", (event) => {
          showSub();
          // 키보드(Enter·Space)로 열었으면 첫 항목으로 초점을 옮긴다
          if (event.detail === 0) subPopup?.querySelector(".menubar-entry:not(:disabled)")?.focus({ preventScroll: true });
        });
      } else {
        button.addEventListener("mouseenter", () => {
          if (list === popup) closeSub();
        });
        button.addEventListener("click", () => onPick(item));
      }
      list.append(button);
    }
    return list;
  };

  const openMenu = (index) => {
    close();
    openIndex = index;
    const item = bar.children[index];
    item.classList.add("is-open");
    popup = renderItems(template[index].submenu, (picked) => {
      close();
      picked.click?.();
    });
    document.body.append(popup);
    const rect = item.getBoundingClientRect();
    popup.style.left = `${Math.max(4, Math.min(rect.left, window.innerWidth - popup.offsetWidth - 4))}px`;
    popup.style.top = `${rect.bottom}px`;
    popup.querySelector(".menubar-entry:not(:disabled)")?.focus({ preventScroll: true });
  };

  const render = () => {
    bar.replaceChildren();
    template.forEach((menu, index) => {
      if (menu.href) {
        const link = document.createElement("a");
        link.className = "menubar-item";
        link.textContent = menu.label;
        link.href = menu.href;
        link.target = "_blank";
        link.rel = "noopener";
        if (menu.title) link.title = menu.title;
        link.addEventListener("mouseenter", () => {
          if (openIndex >= 0) close();
        });
        link.addEventListener("click", close);
        bar.append(link);
        return;
      }
      const button = document.createElement("button");
      button.type = "button";
      button.className = "menubar-item";
      button.textContent = menu.label;
      button.setAttribute("aria-haspopup", "menu");
      button.addEventListener("mousedown", (event) => {
        event.preventDefault();
        if (openIndex === index) close();
        else openMenu(index);
      });
      // 키보드로 열기: Enter·Space·↓(·↑)로 열고 첫 항목에 초점을 둔다
      button.addEventListener("keydown", (event) => {
        if (!["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        if (openIndex === index && event.key !== "ArrowDown" && event.key !== "ArrowUp") close();
        else openMenu(index);
      });
      button.addEventListener("mouseenter", () => {
        if (openIndex >= 0 && openIndex !== index) openMenu(index);
      });
      bar.append(button);
    });
  };

  document.addEventListener(
    "mousedown",
    (event) => {
      if (openIndex < 0) return;
      if (bar.contains(event.target) || popup?.contains(event.target) || subPopup?.contains(event.target)) return;
      close();
    },
    true
  );
  document.addEventListener("keydown", (event) => {
    if (openIndex < 0) return;
    if (event.key === "Escape") {
      event.preventDefault();
      close();
      return;
    }
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      if (subPopup && event.key === "ArrowLeft") {
        event.preventDefault();
        closeSub();
        subOwner?.focus({ preventScroll: true });
        return;
      }
      // 하위 메뉴가 있는 항목에서 →는 그 메뉴를 연다
      const active = document.activeElement;
      if (event.key === "ArrowRight" && !subPopup && active?.getAttribute?.("aria-haspopup") === "menu" && popup?.contains(active)) {
        event.preventDefault();
        active.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }));
        return;
      }
      event.preventDefault();
      const menus = template.map((menu, index) => (menu.submenu ? index : -1)).filter((index) => index >= 0);
      const at = menus.indexOf(openIndex);
      openMenu(menus[(at + (event.key === "ArrowRight" ? 1 : -1) + menus.length) % menus.length]);
      return;
    }
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const list = subPopup && subPopup.contains(document.activeElement) ? subPopup : popup;
      const entries = [...list.querySelectorAll(".menubar-entry:not(:disabled)")];
      const at = entries.indexOf(document.activeElement);
      entries[(at + (event.key === "ArrowDown" ? 1 : -1) + entries.length) % entries.length]?.focus();
    }
  });
  window.addEventListener("blur", close);
  window.addEventListener("resize", close);

  // 오른쪽 클릭 메뉴: 밖을 누르거나(다른 화면을 누르면 이 창의 초점이 빠진다) Esc를 누르면 닫는다
  document.addEventListener(
    "mousedown",
    (event) => {
      if (contextPopup && !contextPopup.contains(event.target) && !subPopup?.contains(event.target)) closeContext();
    },
    true
  );
  document.addEventListener("keydown", (event) => {
    if (!contextPopup) return;
    if (event.key === "Escape") {
      event.preventDefault();
      closeContext();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const entries = [...contextPopup.querySelectorAll(".menubar-entry:not(:disabled)")];
      const at = entries.indexOf(document.activeElement);
      entries[(at + (event.key === "ArrowDown" ? 1 : -1) + entries.length) % entries.length]?.focus();
    }
  });
  window.addEventListener("blur", closeContext);
  window.addEventListener("resize", closeContext);

  /** items(메뉴 항목 모양)를 화면 좌표 left·top에 띄운다 */
  const popupAt = (items, left, top) => {
    close();
    closeContext();
    contextPopup = renderItems(items, (picked) => {
      closeContext();
      picked.click?.();
    });
    contextPopup.classList.add("is-context");
    document.body.append(contextPopup);
    contextPopup.style.left = `${Math.max(4, Math.min(left, window.innerWidth - contextPopup.offsetWidth - 4))}px`;
    contextPopup.style.top = `${Math.max(4, Math.min(top, window.innerHeight - contextPopup.offsetHeight - 4))}px`;
    window.focus();
    contextPopup.querySelector(".menubar-entry:not(:disabled)")?.focus({ preventScroll: true });
  };

  return {
    popupAt,
    update(next) {
      template = next;
      const reopen = openIndex;
      close();
      render();
      if (reopen >= 0 && template[reopen]?.submenu) openMenu(reopen);
    },
    close,
    isOpen: () => openIndex >= 0,
  };
};
