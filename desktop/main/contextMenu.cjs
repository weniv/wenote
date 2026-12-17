// 오른쪽 클릭 메뉴. Electron은 스스로 메뉴를 띄우지 않으므로 화면마다 붙인다.
// - 글을 고칠 수 있는 곳(편집기·원문 입력란·찾기 칸 등): 잘라내기·복사·붙여넣기·서식 없이 붙여넣기·모두 선택
// - 고칠 수 없는 곳에서 글자를 골랐으면: 복사·모두 선택
// - 문서 화면의 편집기: 링크 위면 링크 항목, 표 안이면 행·열 항목을 더한다. 무엇이 있는지는 화면에 묻는다
//   (renderer/App.jsx의 window.wenoteContextMenu). 고른 항목은 메뉴 명령(menu:command "context:…")으로 화면에 보낸다.
const { Menu, clipboard } = require("electron");

const isMac = process.platform === "darwin";
const SEPARATOR = { type: "separator" };

/** 편집 항목. Electron의 역할(role)은 초점이 있는 화면에 한다 (편집 메뉴와 같다) */
const editItems = (params, inEditor = false) => {
  const flags = params.editFlags || {};
  if (params.isEditable) {
    const plainAccelerator = isMac ? "Alt+Shift+CmdOrCtrl+V" : "CmdOrCtrl+Shift+V";
    return [
      { role: "cut", label: "잘라내기", accelerator: "CmdOrCtrl+X", enabled: flags.canCut !== false },
      { role: "copy", label: "복사", accelerator: "CmdOrCtrl+C", enabled: flags.canCopy !== false },
      { role: "paste", label: "붙여넣기", accelerator: "CmdOrCtrl+V", enabled: flags.canPaste !== false },
      // 편집기: Chromium의 '서식 없이'는 글자판의 마크다운 글을 그대로 보내 편집기가 서식 있는 블록으로 붙였다.
      // 편집기에 직접 기호 없는 글을 넣게 한다 (ContentEditor pastePlain). 글 칸(원문 입력란·찾기 칸)은 브라우저 동작 그대로
      inEditor
        ? { label: "서식 없이 붙여넣기", accelerator: plainAccelerator, command: "paste-plain", enabled: flags.canPaste !== false }
        : { role: "pasteAndMatchStyle", label: "서식 없이 붙여넣기", accelerator: plainAccelerator, enabled: flags.canPaste !== false },
      SEPARATOR,
      { role: "selectAll", label: "모두 선택", accelerator: "CmdOrCtrl+A" },
    ];
  }
  if (params.selectionText && params.selectionText.trim()) {
    return [
      { role: "copy", label: "복사", accelerator: "CmdOrCtrl+C" },
      { role: "selectAll", label: "모두 선택", accelerator: "CmdOrCtrl+A" },
    ];
  }
  return [];
};

// 표 안에서 더하는 항목: [명령, 이름]. 명령 이름은 화면(ContentEditor contextRun)이 받는 것과 같다
const TABLE_ITEMS = [
  ["addRowBefore", "위에 행 넣기"],
  ["addRowAfter", "아래에 행 넣기"],
  ["addColumnBefore", "왼쪽에 열 넣기"],
  ["addColumnAfter", "오른쪽에 열 넣기"],
  null,
  ["deleteRow", "행 지우기"],
  ["deleteColumn", "열 지우기"],
  ["deleteTable", "표 지우기"],
];

/**
 * 오른쪽 클릭에 띄울 메뉴 항목을 만든다 (Electron 없이 시험할 수 있게 click 대신 command를 단다).
 * @param {object} params webContents의 context-menu 정보 (isEditable, editFlags, selectionText)
 * @param {{ link?: string|null, table?: boolean, editable?: boolean }|null} info 편집기가 알려 준 것 (편집기 밖이면 null)
 * @returns {object[]} 메뉴 항목. command: "context:…"이면 화면에 보낼 명령, copyText: 글자판에 넣을 글
 */
const contextMenuItems = (params, info) => {
  const items = [];
  if (info?.link) {
    items.push({ label: "링크 열기", command: "context:link-open" }, { label: "링크 주소 복사", copyText: info.link });
    if (info.editable) items.push({ label: "링크 지우기", command: "context:link-unset" });
    items.push(SEPARATOR);
  }
  items.push(...editItems(params, Boolean(info?.editable)));
  if (info?.table && info.editable) {
    items.push(SEPARATOR, ...TABLE_ITEMS.map((item) => (item ? { label: item[1], command: `context:${item[0]}` } : SEPARATOR)));
  }
  // 맨 끝·맨 앞의 구분선은 뺀다
  while (items[0]?.type === "separator") items.shift();
  while (items.at(-1)?.type === "separator") items.pop();
  return items;
};

/** 서식 없이 붙여넣기: 글자판의 HTML·글을 화면에 보내 편집기가 기호 없는 글로 넣게 한다 (편집기 밖이면 화면이 브라우저 동작으로 돌린다) */
const sendPlainPaste = (contents) => {
  if (contents.isDestroyed()) return;
  contents.send("doc:paste-plain", { html: clipboard.readHTML(), text: clipboard.readText() });
};

/**
 * 화면에 오른쪽 클릭 메뉴를 붙인다.
 * @param {Electron.WebContents} contents
 * @param {{ getWindow: () => Electron.BrowserWindow|null, document?: boolean }} options document: 문서 화면이면 편집기에 링크·표를 묻는다
 */
const attachContextMenu = (contents, { getWindow, document = false }) => {
  contents.on("context-menu", async (_event, params) => {
    let info = null;
    if (document) {
      // 메뉴 자리는 화면 좌표(확대 반영 전)로 온다. 화면의 clientX·Y로 바꿔 묻는다
      const zoom = contents.getZoomFactor() || 1;
      const x = Math.round(params.x / zoom);
      const y = Math.round(params.y / zoom);
      info = await contents
        .executeJavaScript(`window.wenoteContextMenu ? window.wenoteContextMenu.at(${x}, ${y}) : null`, true)
        .catch(() => null);
    }
    if (contents.isDestroyed()) return;
    const items = contextMenuItems(params, info).map((item) => {
      if (item.command === "paste-plain") return { label: item.label, accelerator: item.accelerator, enabled: item.enabled, click: () => sendPlainPaste(contents) };
      if (item.command) return { label: item.label, click: () => !contents.isDestroyed() && contents.send("menu:command", item.command) };
      if (item.copyText !== undefined) return { label: item.label, click: () => clipboard.writeText(item.copyText) };
      return item;
    });
    if (!items.length) return;
    const win = getWindow();
    if (!win || win.isDestroyed()) return;
    Menu.buildFromTemplate(items).popup({ window: win });
  });
};

module.exports = { attachContextMenu, contextMenuItems, sendPlainPaste };
