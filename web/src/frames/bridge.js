// 문서·탭 줄·사이드바 화면(iframe)을 바깥 틀(shell/main.js)에 잇는 다리.
// 데스크톱 앱에서 preload가 하던 일이다: 통로(window.wenote 등)를 열고, 메뉴 단축키를 바깥 틀로 넘긴다.

/** 바깥 틀. 화면을 따로 열었으면(바깥 틀 없이) null */
export const shell = (() => {
  try {
    return window.parent !== window ? window.parent.wenoteShell || null : null;
  } catch {
    return null;
  }
})();

// 바깥 틀 없이 열면 바깥 틀로 간다
if (!shell) window.location.replace("./");

/** 메뉴 단축키: 화면이 쓰지 않은 키만 (편집기의 Ctrl+F 등은 화면이 먼저 쓴다) */
export const forwardKeys = (win) => {
  win.addEventListener("keydown", (event) => shell?.handleKey(event));
};

const DOCUMENT_FILE = /\.(md|markdown|mdown|mkd|txt|html?|svg)$/i;
// SVG는 그림이기도 하다. 편집기 본문에 떨어뜨리면 그림으로 넣고(편집기가 받는다), 그 밖에 떨어뜨리면 문서로 연다
const SVG_FILE = /\.svg$/i;

/**
 * 문서 파일·폴더를 끌어놓으면 연다 (폴더는 작업 폴더로). 그림 등 다른 파일은 화면(편집기)이 받는다.
 * File System Access를 쓰는 브라우저에서만 된다 (끌어놓은 파일의 손잡이를 받는다).
 */
export const openDroppedDocuments = (win, { blockOthers = false } = {}) => {
  win.addEventListener("dragover", (event) => {
    if (blockOthers && event.dataTransfer?.types?.includes("Files")) event.preventDefault();
  });
  win.addEventListener(
    "drop",
    (event) => {
      const items = [...(event.dataTransfer?.items || [])].filter((item) => item.kind === "file");
      if (!items.length) return;
      const intoEditor = !!event.target?.closest?.(".ProseMirror");
      const picked = items.filter((item) => {
        const entry = item.webkitGetAsEntry?.();
        const name = item.getAsFile()?.name || "";
        return entry?.isDirectory || (DOCUMENT_FILE.test(name) && !(intoEditor && SVG_FILE.test(name)));
      });
      if (!picked.length || typeof picked[0].getAsFileSystemHandle !== "function") {
        if (blockOthers) event.preventDefault();
        return;
      }
      event.preventDefault();
      event.stopImmediatePropagation();
      // 손잡이는 끌어놓는 순간에만 받을 수 있다
      const handles = picked.map((item) => item.getAsFileSystemHandle());
      Promise.all(handles).then((list) => shell?.openHandles(list.filter(Boolean), win));
    },
    true
  );
};
