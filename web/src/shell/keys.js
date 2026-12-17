// 웹판 단축키 → 할 일 (menu.js의 메뉴와 같다). 문서 화면이 이미 쓴 키(편집기의 찾기 등)는 frames/bridge.js가 넘기지 않는다.
// 브라우저가 먼저 가져가 웹 페이지가 받을 수 없는 키(Ctrl+N·Ctrl+W·Ctrl+Tab·Ctrl+PageUp/Down)는 Alt 조합으로 바꿨다.

/**
 * @param {KeyboardEvent} event
 * @param {boolean} isMac
 * @returns {string|null} "send:<문서 화면 명령>" 또는 바깥 틀 할 일 이름
 */
export const matchShortcut = (event, isMac) => {
  const mod = isMac ? event.metaKey : event.ctrlKey;
  const { code, shiftKey: shift, altKey: alt } = event;
  // Windows의 AltGr(Ctrl+Alt)로 치는 글자는 건드리지 않는다
  if (mod && alt && !isMac && code !== "KeyF") return null;
  if (mod && !alt) {
    if (code === "KeyS") return shift ? "send:saveAs" : "send:save";
    if (shift) {
      if (code === "KeyO") return "send:view:outline";
      if (code === "KeyH") return "toggleMemoMode";
      return null;
    }
    if (code === "KeyO") return "openDialog";
    if (code === "KeyP") return "send:export:print";
    if (code === "KeyF") return "send:edit:find";
    if (code === "KeyH" && !isMac) return "send:edit:replace";
    if (code === "Digit1") return "send:mode:wysiwyg";
    if (code === "Digit2") return "send:mode:markdown";
    if (code === "Digit3") return "send:mode:preview";
    if (code === "Backslash" || code === "IntlYen") return "toggleSidebar";
    if (code === "Slash") return "send:help:shortcuts";
    return null;
  }
  if (isMac && mod && alt && code === "KeyF") return "send:edit:replace";
  if (alt && !mod && !shift) {
    if (code === "KeyN") return "newDocument";
    if (code === "KeyW") return "closeTab";
    if (code === "PageDown") return "nextTab";
    if (code === "PageUp") return "previousTab";
    return null;
  }
  if (!mod && !alt && !shift) {
    if (code === "F6") return "send:style:setup";
    if (code === "F7") return "send:page:setup";
  }
  return null;
};
