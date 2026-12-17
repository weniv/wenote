import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { fromDom } from "hast-util-from-dom";
import { clearLocalDraft, readLocalDraft, writeLocalDraft } from "../../editor/lib/localDrafts";
import { assetBaseUrl, assetUrlToPath, documentFrameHead, getDocumentDir, noFolderBaseUrl, pathToFileUrl } from "./assetPaths";
import { buildPageShell, EDITOR_MARK } from "./html/pageShell";
import { parseHtmlDocument, spliceBody } from "./html/htmlSplice";
import { fileToDataUrl, paperStyle, scrollBelowToolbar } from "./MarkdownView";
import { notify } from "./toast";
import { smoothScrollBy } from "./smoothScroll";
import EditorIcon from "../../editor/components/EditorIcon";
import FindBar from "../../editor/components/FindBar";
import { createFrameSearch } from "./html/frameSearch";
import { emulatePrintMedia, restoreMedia, revealScriptedDocument } from "./html/printLayout";
import { applyPageStyle, MM_TO_PX, pageGeometry } from "./page/pageSetup";
import Paginator from "./page/Paginator";
import { clearDomGaps, createDomGaps } from "./page/pageGaps";

const api = window.wenote;
const MODES = [
  { value: "edit", label: "편집" },
  { value: "source", label: "HTML 원문" },
  { value: "preview", label: "미리보기" },
];
// 메뉴의 보기 명령(편집·원문·미리보기)을 이 화면의 보기로
const MENU_MODES = { wysiwyg: "edit", markdown: "source", preview: "preview" };
const DOCUMENT_FILE = /\.(md|markdown|mdown|mkd|txt|html?)$/i;

const imageFilesOf = (dataTransfer) => Array.from(dataTransfer?.files || []).filter((file) => file.type.startsWith("image/"));

/** <body>를 원본에 끼워 넣지 못할 때: 덧붙인 요소를 빼고 문서 전체를 다시 쓴다 */
const serializeWholeDocument = (frameDoc, source) => {
  const root = frameDoc.documentElement.cloneNode(true);
  root.querySelectorAll(`[${EDITOR_MARK}]`).forEach((node) => node.remove());
  // 쪽 윤곽 간격과 표시는 문서에 넣지 않는다
  clearDomGaps(root);
  root.classList.remove("paper-view", "paper-measuring");
  if (!root.getAttribute("class")) root.removeAttribute("class");
  const doctype = source.match(/^\s*<!doctype[^>]*>\s*/i)?.[0] || "";
  return `${doctype}${root.outerHTML}\n`;
};

/**
 * "문서 모양 그대로" HTML 편집 화면. 문서를 자기 CSS 그대로 iframe에 그리고 그 위에서 고친다.
 * 스크립트는 실행하지 않는다(sandbox). 고친 내용은 <body>에서 달라진 부분만 원본에 되돌려 넣는다 (html/htmlSplice.js).
 *
 * @param {object} props
 * @param {{ content: string, loadKey: number }} props.doc
 * @param {string} props.fontCss 앱에 든 글꼴 @font-face (인터넷 없이도 문서 글꼴이 깨지지 않게)
 * @param {boolean} props.pageView 쪽 윤곽: 인쇄할 때와 같은 본문 폭으로 용지 위에 그리고 쪽 나눔 자리를 보여 준다
 */
const HtmlPageView = ({ doc, draftKey, pageSetup, pageView, viewRef, onDirtyChange, onStats, onPages, fontCss }) => {
  const [mode, setMode] = useState("edit");
  const [frame, setFrame] = useState({ srcdoc: "", key: 0 });
  const [text, setText] = useState(doc.content);
  const [recovery, setRecovery] = useState(null);
  const [linkEditor, setLinkEditor] = useState(null);
  const iframeRef = useRef(null);
  const sheetRef = useRef(null);
  // 인쇄 모양으로 펼쳤다고 알린 문서 (다시 그릴 때마다 알리지 않게)
  const revealNoticeRef = useRef(null);
  const [frameHeight, setFrameHeight] = useState(0);
  const imageInputRef = useRef(null);
  const renderedRef = useRef(null);
  const sourceRef = useRef(doc.content);
  const savedRef = useRef(doc.content);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const syncTimerRef = useRef(null);
  const draftTimerRef = useRef(null);
  const draftKeyRef = useRef(draftKey);
  draftKeyRef.current = draftKey;

  const frameDoc = () => iframeRef.current?.contentDocument || null;
  /** 문서 안 요소로 부드럽게 간다. 쪽 윤곽이면 iframe이 늘어나 있으므로 앱 창을, 아니면 iframe 안을 굴린다 */
  const scrollToElement = (element) => {
    if (!element) return;
    // iframe 안 요소의 위치는 iframe 기준이라 쪽 윤곽에서는 iframe 위치를 더한다
    if (pageViewRef.current) scrollBelowToolbar(element, iframeRef.current?.getBoundingClientRect().top || 0);
    else smoothScrollBy(element.ownerDocument.defaultView, element.getBoundingClientRect().top);
  };

  const render = useCallback(
    (source) => {
      renderedRef.current = { source, tree: parseHtmlDocument(source) };
      const dir = getDocumentDir();
      setFrame((current) => ({ srcdoc: buildPageShell(source, { baseUrl: dir ? assetBaseUrl(dir) : noFolderBaseUrl(), fontCss, head: documentFrameHead(source, dir) }), key: current.key + 1 }));
    },
    [fontCss]
  );

  const storeDraft = useCallback(() => {
    clearTimeout(draftTimerRef.current);
    draftTimerRef.current = null;
    const key = draftKeyRef.current;
    if (!key) return;
    if (sourceRef.current === savedRef.current) clearLocalDraft(key);
    else writeLocalDraft(key, sourceRef.current, savedRef.current);
  }, []);

  const changeSource = useCallback(
    (next) => {
      sourceRef.current = next;
      onDirtyChange(next !== savedRef.current);
      clearTimeout(draftTimerRef.current);
      draftTimerRef.current = setTimeout(storeDraft, 1000);
    },
    [onDirtyChange, storeDraft]
  );

  const countText = () => onStats(frameDoc()?.body?.innerText.length ?? sourceRef.current.length);

  // 쪽 윤곽: 종이 사이 간격을 iframe 문서에 직접 넣는다 (저장할 때 htmlSplice.js가 걷어 낸다)
  const paginatorRef = useRef(null);
  const composingRef = useRef(false);
  const frameGaps = useMemo(() => createDomGaps({ composing: () => composingRef.current }), []);
  const pageViewRef = useRef(pageView);
  pageViewRef.current = pageView;
  useEffect(() => {
    const current = frameDoc();
    if (!current) return;
    current.documentElement.classList.toggle("paper-view", !!pageView);
    // 쪽 윤곽은 인쇄(PDF) 서식으로 그린다 (html/printLayout.js). 끄면 화면 서식으로 되돌린다
    if (pageView) emulatePrintMedia(current);
    else {
      restoreMedia(current);
      revealScriptedDocument(current);
    }
  }, [pageView]);

  // 쪽 윤곽에서는 문서를 iframe 안에서 스크롤하지 않고 내용 높이만큼 늘린다
  const measureFrame = useCallback(() => {
    const root = frameDoc()?.documentElement;
    if (root) setFrameHeight(Math.ceil(root.getBoundingClientRect().height));
  }, []);
  useEffect(() => {
    if (!pageView) return undefined;
    measureFrame();
    const timer = setInterval(measureFrame, 1000);
    return () => clearInterval(timer);
  }, [pageView, measureFrame, frame.key]);

  /** 편집 화면의 내용을 원본 HTML에 되돌려 넣는다 */
  const sync = useCallback(() => {
    clearTimeout(syncTimerRef.current);
    syncTimerRef.current = null;
    const current = frameDoc();
    const rendered = renderedRef.current;
    if (!current?.body || !rendered || modeRef.current === "source") return sourceRef.current;
    const next = spliceBody(rendered.source, rendered.tree, fromDom(current.body)) ?? serializeWholeDocument(current, rendered.source);
    if (next !== sourceRef.current) changeSource(next);
    countText();
    measureFrame();
    paginatorRef.current?.run();
    return next;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [changeSource]);

  // 찾기·바꾸기 (Ctrl+F, Ctrl+H): 편집 화면(iframe)에서 찾는다. 원문 보기에서 부르면 편집 화면으로 돌아간다.
  const [findRequest, setFindRequest] = useState(null);
  const frameSearch = useMemo(() => createFrameSearch({ getDocument: () => iframeRef.current?.contentDocument || null, onEdit: () => sync() }), [sync]);
  const closeFind = () => {
    setFindRequest(null);
    iframeRef.current?.contentWindow?.focus();
  };
  // 문서를 다시 그리면(원문에서 돌아옴 등) 찾은 자리가 사라지므로, 다 그린 뒤 다시 찾는다 (FindBar refreshKey)
  const [frameLoads, setFrameLoads] = useState(0);

  const scheduleSync = useCallback(() => {
    clearTimeout(syncTimerRef.current);
    syncTimerRef.current = setTimeout(sync, 300);
  }, [sync]);

  // 다른 파일을 불러왔다
  useEffect(() => {
    sourceRef.current = doc.content;
    savedRef.current = doc.content;
    setText(doc.content);
    setMode("edit");
    render(doc.content);
    onDirtyChange(false);
    const draft = readLocalDraft(draftKeyRef.current);
    if (draft && draft.markdown !== doc.content) setRecovery(draft);
    else {
      if (draft) clearLocalDraft(draftKeyRef.current);
      setRecovery(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.loadKey]);

  // 창을 닫을 때 기다리던 보관을 바로 한다
  useEffect(() => {
    const flush = () => {
      if (syncTimerRef.current) sync();
      if (draftTimerRef.current) storeDraft();
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [sync, storeDraft]);

  const insertImages = async (files, range) => {
    const current = frameDoc();
    if (!current) return;
    iframeRef.current.contentWindow.focus();
    if (range) {
      const selection = current.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
    for (const file of files) {
      try {
        current.execCommand("insertImage", false, await fileToDataUrl(file));
      } catch {
        notify(`'${file.name}'을(를) 넣지 못했어요.`, "error");
      }
    }
    scheduleSync();
  };

  const openLink = (anchor) => {
    const href = anchor.getAttribute("href") || "";
    if (href.startsWith("#")) {
      let id = href.slice(1);
      try {
        id = decodeURIComponent(id);
      } catch {
        // 잘못 인코딩된 주소는 그대로 찾는다
      }
      scrollToElement(frameDoc()?.getElementById(id));
      return;
    }
    // 문서 기준 상대 주소는 <base> 때문에 wenote-asset 주소로 풀린다. 메인 프로세스가 열 수 있게 file: 주소로 바꾼다.
    const url = anchor.href.startsWith("wenote-asset:") ? pathToFileUrl(assetUrlToPath(anchor.href)) : anchor.href;
    api.openLink(url);
  };

  const handleFrameLoad = () => {
    const current = frameDoc();
    if (!current) return;
    setFrameLoads((count) => count + 1);
    current.designMode = modeRef.current === "edit" ? "on" : "off";
    current.documentElement.classList.toggle("paper-view", !!pageViewRef.current);
    // 쪽 윤곽은 인쇄(PDF) 서식으로 그린다: 화면 1쪽·PDF 13쪽처럼 달라지지 않게 (html/printLayout.js)
    if (pageViewRef.current) emulatePrintMedia(current);
    // 스크립트가 한 장씩 보여 주는 문서(슬라이드 등)는 숨은 채로 보이므로 인쇄 모양으로 펼친다 (html/printLayout.js)
    const revealed = revealScriptedDocument(current);
    if (revealed && revealNoticeRef.current !== doc.loadKey) {
      revealNoticeRef.current = doc.loadKey;
      notify(
        revealed === "print"
          ? "스크립트로 한 장씩 보여 주는 문서라, 편집 화면에서는 인쇄(PDF) 모양으로 모두 펼쳐 보여요. 파일의 서식은 바뀌지 않아요."
          : "스크립트가 내용을 보여 주는 문서라 편집 화면에서는 내용이 보이지 않아요. HTML 원문에서 고쳐 주세요.",
        revealed === "print" ? "info" : "warning"
      );
    }
    current.addEventListener("compositionstart", () => {
      composingRef.current = true;
    });
    current.addEventListener("compositionend", () => {
      composingRef.current = false;
    });
    current.addEventListener("input", scheduleSync);
    // Safari(WebKit)는 스크립트를 막은 문서(sandbox)에서는 바깥 화면이 단 이벤트(input·keydown)도 부르지 않는다.
    // 그러면 고쳐도 "저장하지 않은 변경"이 표시되지 않고 자동 보관·닫을 때 묻기도 하지 않는다. 바뀐 DOM을 지켜보다가
    // input이 오지 않았는데 글자나 요소 수가 달라졌으면 맞춘다 (쪽 윤곽 간격을 넣고 빼는 것은 세지 않는다).
    let lastInput = 0;
    current.addEventListener("input", () => {
      lastInput = Date.now();
    }, true);
    const signatureOf = () => {
      const body = current.body;
      return body ? `${body.querySelectorAll("*").length - body.querySelectorAll("[data-page-gap]").length}:${body.textContent}` : "";
    };
    let signature = signatureOf();
    let mutationTimer = null;
    new MutationObserver(() => {
      if (modeRef.current !== "edit") return;
      const at = Date.now();
      clearTimeout(mutationTimer);
      mutationTimer = setTimeout(() => {
        if (lastInput >= at || !current.defaultView) return;
        const next = signatureOf();
        if (next === signature) return;
        signature = next;
        scheduleSync();
      }, 400);
    }).observe(current.documentElement, { subtree: true, childList: true, characterData: true });
    // Ctrl+휠 확대·축소: 문서 화면(iframe)의 휠은 앱 창까지 올라가지 않으므로 앱 창으로 넘긴다 (preload.cjs가 받는다)
    current.addEventListener(
      "wheel",
      (event) => {
        if (!(event.ctrlKey || event.metaKey)) return;
        event.preventDefault();
        window.dispatchEvent(new WheelEvent("wheel", { deltaY: event.deltaY, deltaMode: event.deltaMode, ctrlKey: event.ctrlKey, metaKey: event.metaKey, cancelable: true }));
      },
      { passive: false }
    );
    current.addEventListener("paste", (event) => {
      if (modeRef.current !== "edit") return;
      event.preventDefault();
      const files = imageFilesOf(event.clipboardData);
      if (files.length) {
        insertImages(files);
        return;
      }
      // 다른 곳의 서식이 문서 CSS를 흐트러뜨리지 않게 글자만 붙인다
      const plain = event.clipboardData.getData("text/plain");
      if (plain) current.execCommand("insertText", false, plain);
    });
    current.addEventListener("dragover", (event) => {
      if (event.dataTransfer?.types?.includes("Files")) event.preventDefault();
    });
    current.addEventListener("drop", (event) => {
      const files = Array.from(event.dataTransfer?.files || []);
      if (!files.length) return;
      event.preventDefault();
      const documents = files.filter((file) => DOCUMENT_FILE.test(file.name));
      if (documents.length) {
        api.openPaths(documents.map((file) => api.pathForFile(file)).filter(Boolean));
        return;
      }
      const images = imageFilesOf(event.dataTransfer);
      if (images.length && modeRef.current === "edit") insertImages(images, current.caretRangeFromPoint(event.clientX, event.clientY));
    });
    current.addEventListener(
      "click",
      (event) => {
        // 편집 중에 접기 제목(<summary>)을 눌러 글자를 고치려 하면 브라우저가 <details>를 접고 펴며 open 속성을 바꾼다.
        // 그러면 고치지 않은 접기 상태가 파일에 저장된다. 편집 중에는 접고 펴지 않는다 (미리보기에서는 그대로).
        if (modeRef.current === "edit" && event.target.closest?.("summary")) event.preventDefault();
        const anchor = event.target.closest?.("a[href]");
        if (!anchor) return;
        // 편집 중에는 Ctrl(Mac은 Cmd)을 누르고 눌러야 링크를 연다
        if (modeRef.current === "edit" && !(event.ctrlKey || event.metaKey)) return;
        event.preventDefault();
        openLink(anchor);
      },
      true
    );
    countText();
    measureFrame();
    paginatorRef.current?.run();
  };

  const changeMode = (next) => {
    if (next === mode) return;
    if (mode === "source") {
      // 원문에서 고쳤으면 그 내용으로 다시 그린다
      if (text !== renderedRef.current?.source) render(text);
    } else {
      setText(sync());
    }
    const current = frameDoc();
    if (current && next !== "source") current.designMode = next === "edit" ? "on" : "off";
    setLinkEditor(null);
    setMode(next);
  };

  useImperativeHandle(viewRef, () => ({
    prepareSave: () => {
      const content = mode === "source" ? sourceRef.current : sync();
      return { content, snapshot: content };
    },
    markSaved: (snapshot) => {
      savedRef.current = snapshot;
      onDirtyChange(sourceRef.current !== snapshot);
      if (sourceRef.current === snapshot) {
        clearTimeout(draftTimerRef.current);
        clearLocalDraft(draftKeyRef.current);
      }
    },
    /** 입력을 모두 반영한 뒤 저장하지 않은 내용이 있는지 (창을 닫기 전에 묻는다) */
    checkDirty: () => {
      // 기다리던 반영만 한다 (sync는 문서를 다시 읽어 원문과 한 글자라도 다르면 고친 것으로 만든다)
      if (mode !== "source" && syncTimerRef.current) sync();
      return sourceRef.current !== savedRef.current;
    },
    /** 보관본을 불러올지 묻는 중인지 */
    hasRecovery: () => recovery !== null,
    setMode: (menuMode) => MENU_MODES[menuMode] && changeMode(MENU_MODES[menuMode]),
    /** 목차: 문서의 제목(h1~h3). id는 제목 순서다 */
    getOutline: () =>
      Array.from(frameDoc()?.body?.querySelectorAll("h1, h2, h3") || []).map((element, id) => ({
        level: Number(element.tagName[1]),
        text: element.textContent.trim(),
        id,
      })),
    /** 목차에서 고른 제목으로 간다. 쪽 윤곽이면 iframe이 늘어나 있으므로 앱 창을 굴린다 */
    goToHeading: (id) => {
      if (mode !== "edit") changeMode("edit");
      requestAnimationFrame(() => {
        scrollToElement(frameDoc()?.body?.querySelectorAll("h1, h2, h3")[id]);
      });
    },
    /** 찾기(replace=false)·바꾸기 막대를 연다. seedText: 처음 찾을 말 (없으면 고른 글자) */
    openFind: (replace, seedText) => {
      if (mode !== "edit") changeMode("edit");
      const seed = (seedText || frameDoc()?.getSelection()?.toString() || "").split("\n")[0].slice(0, 200);
      setFindRequest({ replace, seed, key: Date.now() });
    },
    exportHtml: async () => (mode === "source" ? sourceRef.current : sync()),
    /** 편집 용지를 문서의 인쇄 서식(@page)으로 적는다. <head>가 바뀌므로 편집 화면을 새로 그린다. */
    applyPageSetup: (setup) => {
      const next = applyPageStyle(mode === "source" ? sourceRef.current : sync(), setup);
      changeSource(next);
      setText(next);
      render(next);
    },
  }));

  // ── 서식 도구 ──────────────────────────────────────────────────────

  const exec = (command, value) => {
    const current = frameDoc();
    if (!current) return;
    iframeRef.current.contentWindow.focus();
    current.execCommand(command, false, value);
    scheduleSync();
  };

  const selectedCell = () => {
    const node = frameDoc()?.getSelection()?.anchorNode;
    const element = node?.nodeType === 1 ? node : node?.parentElement;
    return element?.closest?.("td, th") || null;
  };

  // 표 행·열 바꾸기. 병합한 칸이 있는 표는 칸 위치가 어긋나므로 하지 않는다.
  const changeTable = (action) => {
    const cell = selectedCell();
    if (!cell) {
      notify("표 칸 안에 커서를 두고 눌러 주세요.");
      return;
    }
    const table = cell.closest("table");
    const rows = Array.from(table.rows);
    if (rows.some((row) => Array.from(row.cells).some((item) => item.rowSpan > 1 || item.colSpan > 1))) {
      notify("병합한 칸이 있는 표는 행·열을 바꿀 수 없어요. HTML 원문에서 고쳐 주세요.");
      return;
    }
    const row = cell.parentElement;
    const column = cell.cellIndex;
    const blank = (item) => {
      const copy = item.cloneNode(false);
      copy.appendChild(item.ownerDocument.createElement("br"));
      return copy;
    };
    if (action === "addRow") {
      const copy = row.cloneNode(false);
      Array.from(row.cells).forEach((item) => copy.appendChild(blank(item)));
      row.after(copy);
    } else if (action === "removeRow") {
      if (rows.length <= 1) return;
      row.remove();
    } else if (action === "addColumn") {
      rows.forEach((item) => item.cells[column] && item.cells[column].after(blank(item.cells[column])));
    } else if (action === "removeColumn") {
      if (row.cells.length <= 1) return;
      rows.forEach((item) => item.cells[column]?.remove());
    }
    scheduleSync();
  };

  const startLink = () => {
    const selection = frameDoc()?.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed) {
      notify("링크로 만들 글자를 먼저 골라 주세요.");
      return;
    }
    setLinkEditor({ range: selection.getRangeAt(0).cloneRange(), url: "https://" });
  };

  const applyLink = (event) => {
    event.preventDefault();
    const { range, url } = linkEditor;
    setLinkEditor(null);
    const current = frameDoc();
    if (!current) return;
    iframeRef.current.contentWindow.focus();
    const selection = current.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    current.execCommand(url.trim() ? "createLink" : "unlink", false, url.trim());
    scheduleSync();
  };

  const tool = (label, title, onClick) => (
    <button type="button" className="page-tool" title={title} onMouseDown={(event) => event.preventDefault()} onClick={onClick}>
      {label}
    </button>
  );

  const restoreDraft = () => {
    const { markdown } = recovery;
    setRecovery(null);
    setText(markdown);
    changeSource(markdown);
    render(markdown);
  };

  const paper = pageView;
  const { contentHeight } = pageGeometry(pageSetup);

  return (
    <div className={paper ? "page-view is-paper" : "page-view"}>
      <div className="page-modes" role="tablist" aria-label="편집 방식">
        {MODES.map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={mode === item.value}
            className={mode === item.value ? "page-mode is-active" : "page-mode"}
            onClick={() => changeMode(item.value)}
          >
            {item.label}
          </button>
        ))}
        <span className="page-hint">
          문서 모양 그대로 편집 · 스크립트는 실행하지 않아요 · 링크는 {api?.platform === "darwin" ? "Cmd" : "Ctrl"}+클릭으로 열어요
        </span>
      </div>

      {/* 불러올지 버릴지 먼저 고르게 창 가운데에 띄운다 (마크다운 편집기의 안내와 같은 모양) */}
      {recovery && (
        <div className="dialog-backdrop">
          <div
            className="dialog recovery-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="page-recovery-title"
            aria-describedby="page-recovery-text"
          >
            <h2 id="page-recovery-title">저장하지 않은 글이 있어요</h2>
            <p id="page-recovery-text">
              이 컴퓨터에 {new Date(recovery.savedAt).toLocaleString("ko-KR")}에 보관한 글이 남아 있어요. 불러올까요?
            </p>
            <div className="dialog-actions">
              <button
                type="button"
                onClick={() => {
                  clearLocalDraft(draftKeyRef.current);
                  setRecovery(null);
                }}
              >
                버리기
              </button>
              <button type="button" className="is-primary" onClick={restoreDraft} autoFocus>
                불러오기
              </button>
            </div>
          </div>
        </div>
      )}

      {mode === "edit" && (
        <div className="page-toolbar" role="toolbar" aria-label="서식">
          {tool(<EditorIcon name="arrow-uturn-left" />, "실행 취소", () => exec("undo"))}
          {tool(<EditorIcon name="arrow-uturn-right" />, "다시 실행", () => exec("redo"))}
          <span className="page-divider" />
          {tool(<EditorIcon name="bold" />, "굵게", () => exec("bold"))}
          {tool(<EditorIcon name="italic" />, "기울임", () => exec("italic"))}
          {tool(<EditorIcon name="underline" />, "밑줄", () => exec("underline"))}
          {tool(<EditorIcon name="strikethrough" />, "취소선", () => exec("strikeThrough"))}
          {tool("서식 지우기", "고른 글자의 서식 지우기", () => exec("removeFormat"))}
          <span className="page-divider" />
          {tool(<EditorIcon name="list-bullet" />, "글머리 기호 목록", () => exec("insertUnorderedList"))}
          {tool(<EditorIcon name="numbered-list" />, "번호 목록", () => exec("insertOrderedList"))}
          {tool(<EditorIcon name="link" />, "링크 넣기·지우기", startLink)}
          {tool(<EditorIcon name="photo" />, "이미지 넣기 (문서 안에 들어가요)", () => imageInputRef.current?.click())}
          <span className="page-divider" />
          {tool("행+", "아래에 행 넣기", () => changeTable("addRow"))}
          {tool("행−", "행 지우기", () => changeTable("removeRow"))}
          {tool("열+", "오른쪽에 열 넣기", () => changeTable("addColumn"))}
          {tool("열−", "열 지우기", () => changeTable("removeColumn"))}
          <button
            type="button"
            className="page-tool page-tool-end"
            title="찾기·바꾸기 (Ctrl+F)"
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => setFindRequest({ replace: false, seed: "", key: Date.now() })}
          >
            <EditorIcon name="magnifying-glass" />
          </button>
          {findRequest && (
            <FindBar
              request={findRequest}
              backend={frameSearch}
              onClose={closeFind}
              refreshKey={frameLoads}
              onHistory={(action) => {
                frameDoc()?.execCommand(action);
                sync();
              }}
            />
          )}
          {linkEditor && (
            <form className="page-link" onSubmit={applyLink}>
              <input
                autoFocus
                value={linkEditor.url}
                onChange={(event) => setLinkEditor({ ...linkEditor, url: event.target.value })}
                onKeyDown={(event) => event.key === "Escape" && setLinkEditor(null)}
                aria-label="링크 주소 (비우면 링크를 지워요)"
                placeholder="주소 (비우면 링크 지우기)"
              />
              <button type="submit">적용</button>
            </form>
          )}
        </div>
      )}

      {/* 편집 화면은 원문 보기에서도 남겨 둔다 (되돌리기 이력을 지키려고). 쪽 윤곽을 켜고 꺼도 iframe을 새로 만들지 않도록
          감싸는 요소의 모양만 바꾼다. */}
      <div className={paper ? "page-paper-desk" : "page-frame-box"} hidden={mode === "source"}>
        <div ref={sheetRef} className={paper ? "page-paper-sheet" : "page-frame-box"} style={paper ? paperStyle(pageSetup) : undefined}>
          <iframe
            key={frame.key}
            ref={iframeRef}
            title="HTML 문서"
            className={paper ? "page-frame is-paper" : "page-frame"}
            style={paper ? { height: Math.max(frameHeight, contentHeight * MM_TO_PX) } : undefined}
            sandbox="allow-same-origin"
            srcDoc={frame.srcdoc}
            onLoad={handleFrameLoad}
          />
        </div>
      </div>
      {paper && mode !== "source" && (
        <Paginator
          key={frame.key}
          controlRef={paginatorRef}
          getContainer={() => sheetRef.current}
          getRoot={() => frameDoc()?.documentElement || null}
          getBackend={() => frameGaps}
          pageSetup={pageSetup}
          onPages={onPages}
          onLayout={measureFrame}
        />
      )}
      {mode === "source" && (
        <textarea
          className="page-source"
          value={text}
          spellCheck={false}
          aria-label="HTML 원문"
          onChange={(event) => {
            setText(event.target.value);
            changeSource(event.target.value);
          }}
        />
      )}
      <input
        ref={imageInputRef}
        type="file"
        accept="image/png,image/jpeg,image/gif,image/webp,image/svg+xml"
        multiple
        hidden
        onChange={(event) => {
          const files = Array.from(event.target.files || []);
          event.target.value = "";
          if (files.length) insertImages(files);
        }}
      />
    </div>
  );
};

export default HtmlPageView;
