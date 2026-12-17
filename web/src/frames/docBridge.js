// 문서 화면의 통로 (데스크톱 preload.cjs의 window.wenote). desktop/renderer/main.jsx보다 먼저 불러야 한다.
import { forwardKeys, openDroppedDocuments, shell } from "./bridge.js";

window.wenote = shell?.connectDocument(window) || null;

forwardKeys(window);
openDroppedDocuments(window);

// HTML 문서 편집 화면은 문서를 안쪽 iframe에 그린다. 그 안에서 누른 단축키(Ctrl+S 등)도 바깥 틀로 넘긴다.
const watchFrame = (frame) => {
  const attach = () => {
    try {
      const inner = frame.contentWindow;
      if (!inner || inner.__wenoteKeys) return;
      inner.__wenoteKeys = true;
      forwardKeys(inner);
      inner.addEventListener("focus", () => shell?.documentFocused(window));
    } catch {
      // 다른 주소의 화면은 건드리지 않는다
    }
  };
  frame.addEventListener("load", attach);
  attach();
};
new MutationObserver((records) => {
  for (const record of records) {
    for (const node of record.addedNodes) {
      if (node.nodeName === "IFRAME") watchFrame(node);
      else node.querySelectorAll?.("iframe").forEach(watchFrame);
    }
  }
}).observe(document, { childList: true, subtree: true });

// 문서를 누르면 그 위에 떠 있던 사이드바(좁은 창)와 펼친 메뉴를 접는다
window.addEventListener("focus", () => shell?.documentFocused(window));
window.addEventListener("pointerdown", () => shell?.documentFocused(window), true);
