import { useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from "react";
import { listMemos } from "../../editor/lib/memos";
import { countText, docText, markdownText } from "../../editor/lib/textStats";
import { findHeading } from "../../editor/lib/headingSlug";
import { smoothScrollBy } from "./smoothScroll";
import ContentEditor from "../../editor/components/ContentEditor";
import { renderMermaidSvg } from "./host/componentsHost";
import { writeLocalDraft } from "../../editor/lib/localDrafts";
import { restoreAssetUrls } from "./assetPaths";
import { blocksToHtml, htmlToBlocks } from "./html/htmlBlocks";
import { markdownToStandaloneHtml } from "./html/exportHtml";
import { EDITOR_STYLES } from "./html/exportStyles";
import { applyPageStyle, pageGeometry } from "./page/pageSetup";
import Paginator from "./page/Paginator";
import { createDomGaps, createEditorGaps } from "./page/pageGaps";

// 그래프 블록 도구: 올려 둘 곳이 없어 upload를 주지 않는다 (CSV는 블록 글 안으로 가져온다)
const CHART_TOOLS = {};

export const fileToDataUrl = (file) =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });

/** 쪽 윤곽 화면이 쓰는 CSS 변수 (mm) */
/**
 * 제목 요소를 창 위쪽(붙어 다니는 도구 막대 바로 아래)에 오게 부드럽게 굴린다 (smoothScroll.js).
 * frameTop: 요소가 iframe 안에 있으면 앱 창 기준 iframe 위쪽
 */
export const scrollBelowToolbar = (element, frameTop = 0) => {
  if (!element) return;
  const toolbar = document.querySelector("[role=toolbar]");
  const offset = (toolbar ? Math.max(0, toolbar.getBoundingClientRect().bottom) : 0) + 16;
  smoothScrollBy(window, frameTop + element.getBoundingClientRect().top - offset);
};

export const paperStyle = (pageSetup) => {
  const { paperWidth, paperHeight, contentWidth, contentHeight, margin } = pageGeometry(pageSetup);
  return {
    "--paper-width": `${paperWidth}mm`,
    "--paper-height": `${paperHeight}mm`,
    "--paper-content-width": `${contentWidth}mm`,
    "--paper-content-height": `${contentHeight}mm`,
    "--paper-margin-top": `${margin.top}mm`,
    "--paper-margin-right": `${margin.right}mm`,
    "--paper-margin-bottom": `${margin.bottom}mm`,
    "--paper-margin-left": `${margin.left}mm`,
  };
};

// 보이는 본문(편집 화면 또는 미리보기)의 용지
const visibleSheet = (wrap) => Array.from(wrap?.querySelectorAll(".mdRenderer") || []).find((sheet) => sheet.offsetParent) || null;

/**
 * 블록 편집기 화면. 마크다운 파일과, 블록으로 열 수 있는 단순한 HTML 파일(format "html-blocks")을 연다.
 * HTML은 열 때 마크다운으로 바꾸고, 저장할 때 고친 블록만 다시 HTML로 만든다 (html/htmlBlocks.js).
 * 쪽 윤곽(pageView)이면 편집 용지 크기의 종이 위에 그리고 쪽 나눔 자리를 보여 준다.
 *
 * @param {object} props
 * @param {{ format: "markdown"|"html-blocks", content: string, markdown?: string, layout?: object, loadKey: number, title: string }} props.doc
 * @param {{ current: object|null }} props.viewRef App이 저장·내보내기에 쓰는 통로
 */
const MarkdownView = ({
  doc,
  draftKey,
  bookMode,
  pageSetup,
  pageView,
  viewRef,
  onDirtyChange,
  onStats,
  onSelectionStats,
  onPages,
  uploadImage,
  renderPreview,
  docStyleCss = "",
  onOpenLink,
  onCreatePage,
  onLinkPage,
  userName = "",
}) => {
  const isHtml = doc.format === "html-blocks";
  const initialMarkdown = isHtml ? doc.markdown : doc.content;
  const [loaded, setLoaded] = useState({ value: initialMarkdown, base: undefined, key: 0 });
  const editorRef = useRef(null);
  const wrapRef = useRef(null);
  const paginatorRef = useRef(null);
  // 쪽 윤곽의 종이 사이 간격: 편집 화면은 편집기 장식으로, 미리보기는 DOM에 직접 넣는다
  const editorGaps = useMemo(() => createEditorGaps(() => editorRef.current?.getEditor() || null), []);
  const previewGaps = useMemo(() => createDomGaps(), []);
  const markdownRef = useRef(initialMarkdown);
  const savedRef = useRef(initialMarkdown);
  const layoutRef = useRef(doc.layout);
  // HTML 문서에서 편집 용지를 바꾸면 저장할 때 문서에 @page로 적는다
  const pageStyleRef = useRef(null);
  const draftKeyRef = useRef(draftKey);
  draftKeyRef.current = draftKey;

  const isDirty = (markdown) => markdown !== savedRef.current || !!pageStyleRef.current?.pending;

  // 글자 수 (상태 표시줄): 보이는 글자만 센다. 편집 보기는 편집기 문서로, 원문 보기는 마크다운을 읽어 센다.
  // 치기를 잠깐 멈췄을 때 센다 (큰 원고에서 칠 때마다 마크다운을 읽지 않게).
  const statsTimerRef = useRef(0);
  const reportStats = useCallback(() => {
    clearTimeout(statsTimerRef.current);
    statsTimerRef.current = setTimeout(() => {
      const editor = editorRef.current?.getEditor?.();
      const live = editor && !editor.isDestroyed && editorRef.current.getMode?.() === "wysiwyg";
      onStats(countText(live ? docText(editor.state.doc) : markdownText(markdownRef.current)));
    }, 200);
  }, [onStats]);
  useEffect(() => () => clearTimeout(statsTimerRef.current), []);

  // 고른 글자 수: 편집기가 새로 만들어져도(교재 모드 바꾸기 등) 따라 붙는다
  useEffect(() => {
    if (!onSelectionStats) return undefined;
    let attached = null;
    const report = () => {
      if (!attached || attached.isDestroyed) return;
      const { from, to, empty } = attached.state.selection;
      onSelectionStats(empty ? null : countText(attached.state.doc.textBetween(from, to, "\n", "")).chars);
    };
    const attach = () => {
      const editor = editorRef.current?.getEditor?.() || null;
      if (editor === attached) return;
      attached?.off?.("selectionUpdate", report);
      attached = editor;
      attached?.on("selectionUpdate", report);
      onSelectionStats(null);
    };
    attach();
    const timer = setInterval(attach, 1000);
    return () => {
      clearInterval(timer);
      attached?.off?.("selectionUpdate", report);
    };
  }, [onSelectionStats]);

  // 다른 파일을 불러왔다
  useEffect(() => {
    markdownRef.current = initialMarkdown;
    savedRef.current = initialMarkdown;
    layoutRef.current = doc.layout;
    pageStyleRef.current = null;
    setLoaded((current) => ({ value: initialMarkdown, base: undefined, key: current.key + 1 }));
    onDirtyChange(false);
    reportStats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.loadKey]);

  // 교재 모드를 바꾸면 편집기를 새로 만든다. 지금 내용을 넘기고, 저장하지 않은 내용이면 자동 보관을 이어 간다.
  const bookModeRef = useRef(bookMode);
  useEffect(() => {
    if (bookModeRef.current === bookMode) return;
    bookModeRef.current = bookMode;
    const current = markdownRef.current;
    if (current !== savedRef.current) writeLocalDraft(draftKeyRef.current, current, savedRef.current);
    setLoaded((state) => ({ value: current, base: savedRef.current, key: state.key + 1 }));
  }, [bookMode]);

  // 다른 내용을 불러오면 다시 나눈다
  useEffect(() => {
    paginatorRef.current?.run();
  }, [loaded.key]);

  // 문서 서식을 바꾸면 글 높이가 바뀌므로 다시 나눈다 (서식이 화면에 들어간 다음 프레임에)
  useEffect(() => {
    const frame = requestAnimationFrame(() => paginatorRef.current?.run());
    return () => cancelAnimationFrame(frame);
  }, [docStyleCss]);

  const handleChange = useCallback(
    (value) => {
      markdownRef.current = value;
      onDirtyChange(isDirty(value));
      reportStats();
      paginatorRef.current?.run();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [onDirtyChange, reportStats]
  );

  const flush = () => {
    const current = editorRef.current?.flush() ?? markdownRef.current;
    markdownRef.current = current;
    return current;
  };

  const fileContentOf = (markdown) => {
    const restored = restoreAssetUrls(markdown);
    if (!isHtml) return restored;
    const html = blocksToHtml(restored, layoutRef.current);
    return pageStyleRef.current ? applyPageStyle(html, pageStyleRef.current.setup) : html;
  };

  useImperativeHandle(viewRef, () => ({
    /** 저장할 파일 내용. snapshot은 저장한 뒤 markSaved에 돌려준다. */
    prepareSave: () => {
      const snapshot = flush();
      return { content: fileContentOf(snapshot), snapshot };
    },
    markSaved: (snapshot, content) => {
      savedRef.current = snapshot;
      if (pageStyleRef.current) pageStyleRef.current.pending = false;
      if (isHtml) {
        // 저장한 파일이 다음 저장의 기준이 된다. 블록으로 읽을 수 없게 되었으면 이전 기준을 그대로 쓴다.
        const next = htmlToBlocks(content);
        if (next.mode === "blocks") layoutRef.current = next.layout;
      }
      onDirtyChange(isDirty(markdownRef.current));
      // 저장하는 동안 더 고치지 않았으면 저장한 내용을 "불러온 내용"으로 삼아 자동 보관본을 정리한다
      if (markdownRef.current === snapshot) setLoaded((state) => ({ value: snapshot, base: undefined, key: state.key + 1 }));
    },
    /** 입력을 모두 반영한 뒤 저장하지 않은 내용이 있는지 (창을 닫기 전에 묻는다) */
    checkDirty: () => {
      // 한글을 조합하는 중이면 마지막 글자가 아직 문서에 없다. 고친 것으로 보고 묻는다.
      if (editorRef.current?.getEditor()?.view?.composing) return true;
      const current = flush();
      const dirty = isDirty(current);
      onDirtyChange(dirty);
      return dirty;
    },
    /** 보관본을 불러올지 묻는 중인지 */
    hasRecovery: () => !!editorRef.current?.hasRecovery?.(),
    /** 메뉴의 실행 취소·다시 실행. 편집 보기가 아니면 false (브라우저 이력을 쓴다) */
    history: (action) => {
      const editor = editorRef.current?.getEditor();
      if (!editor || editor.isDestroyed || editorRef.current.getMode() !== "wysiwyg") return false;
      editor.chain().focus()[action]().run();
      return true;
    },
    /** 목차: 문서 맨 위 단계의 제목(1~3단계). id는 제목 순서다 */
    getOutline: () => {
      const editor = editorRef.current?.getEditor();
      if (!editor || editor.isDestroyed) return [];
      const items = [];
      editor.state.doc.forEach((node) => {
        if (node.type.name === "heading" && node.attrs.level <= 3) {
          items.push({ level: node.attrs.level, text: node.textContent, id: items.length });
        }
      });
      return items;
    },
    /**
     * 목차에서 지금 읽고 있는 제목의 번호 (getOutline의 id). 화면 위쪽(도구 막대 바로 아래)을 지난 마지막 제목.
     * 편집 보기가 아니거나 제목이 없으면 -1.
     */
    getActiveHeading: () => {
      const editor = editorRef.current?.getEditor();
      if (!editor || editor.isDestroyed || editorRef.current.getMode() !== "wysiwyg") return -1;
      // 읽는 줄: 도구 막대 아래 화면의 위쪽 4분의 1 (적어도 120px). 이 줄을 지난 제목을 읽고 있는 것으로 본다.
      const toolbar = document.querySelector("[role=toolbar]");
      const top = toolbar ? Math.max(0, toolbar.getBoundingClientRect().bottom) : 0;
      const line = top + Math.max(120, (window.innerHeight - top) / 4);
      let active = -1;
      let index = 0;
      let past = false;
      editor.state.doc.forEach((node, offset) => {
        // 제목은 문서 순서대로 놓이므로, 읽는 줄 아래 제목을 만나면 그 뒤는 재지 않는다 (굴릴 때마다 부르므로)
        if (past || node.type.name !== "heading" || node.attrs.level > 3) return;
        const dom = editor.view.nodeDOM(offset);
        if (dom instanceof HTMLElement && dom.getBoundingClientRect().top > line) {
          past = true;
          // 첫 제목보다 위를 읽고 있으면 첫 제목을 가리킨다
          if (active < 0) active = 0;
          return;
        }
        active = index;
        index += 1;
      });
      return active;
    },
    /** 목차에서 고른 제목으로 간다 (편집 보기로 바꾸고 커서를 제목 끝에 둔다) */
    goToHeading: (id) => {
      if (editorRef.current?.getMode() !== "wysiwyg") editorRef.current?.setMode("wysiwyg");
      requestAnimationFrame(() => {
        const editor = editorRef.current?.getEditor();
        if (!editor || editor.isDestroyed) return;
        let target = null;
        let index = 0;
        editor.state.doc.forEach((node, offset) => {
          if (node.type.name !== "heading" || node.attrs.level > 3) return;
          if (index === id) target = { pos: offset, node };
          index += 1;
        });
        if (!target) return;
        editor.chain().focus(null, { scrollIntoView: false }).setTextSelection(target.pos + target.node.nodeSize - 1).run();
        scrollBelowToolbar(editor.view.nodeDOM(target.pos));
      });
    },
    /** 문서 안 제목 링크(#개요)가 가리키는 제목으로 간다. 찾지 못하면 false */
    goToAnchor: (fragment) => {
      const editor = editorRef.current?.getEditor();
      if (!editor || editor.isDestroyed) return false;
      const headings = [];
      editor.state.doc.descendants((node, pos) => {
        if (node.type.name === "heading") headings.push({ pos, node });
        return node.type.name !== "heading";
      });
      const index = findHeading(
        headings.map(({ node }) => node.textContent),
        fragment
      );
      if (index < 0) return false;
      if (editorRef.current.getMode() !== "wysiwyg") editorRef.current.setMode("wysiwyg");
      requestAnimationFrame(() => {
        const current = editorRef.current?.getEditor();
        const target = headings[index];
        if (!current || current.isDestroyed || !target) return;
        current.chain().focus(null, { scrollIntoView: false }).setTextSelection(target.pos + target.node.nodeSize - 1).run();
        scrollBelowToolbar(current.view.nodeDOM(target.pos));
      });
      return true;
    },
    /** 찾기(replace=false)·바꾸기 막대를 연다. seed: 처음 찾을 말 (없으면 고른 글자) */
    openFind: (replace, seed) => editorRef.current?.openFind?.(replace, seed),
    /**
     * 다른 프로그램(AI 연결 등)이 이 파일을 고쳤다: 바뀐 블록만 편집기에 바꿔 끼운다 (되돌리기 이력에 남는다).
     * 마크다운 문서를 편집 보기로 보고 있을 때만 된다. 못 하면 false (App이 통째로 다시 불러온다).
     * 들였으면 "undoable"(되돌릴 단계가 있다) · "layout"(빈 줄·표기만 바뀌어 화면은 그대로) · "same"(같은 내용)
     */
    applyExternal: (content) => {
      if (isHtml || markdownRef.current !== savedRef.current) return false;
      const result = editorRef.current?.applyExternal?.(content);
      if (!result) return false;
      markdownRef.current = content;
      savedRef.current = content;
      onDirtyChange(false);
      reportStats();
      paginatorRef.current?.run();
      // "undoable": 바뀐 블록을 들였다(Ctrl+Z로 되돌린다) · "layout": 빈 줄·표기만 바뀌었다 · "same": 같은 내용
      return result;
    },
    /** 오른쪽 클릭 메뉴 (contextMenu.cjs): 누른 자리의 링크·표, 고른 명령 */
    contextAt: (x, y) => editorRef.current?.contextAt?.(x, y) ?? null,
    pastePlain: (clip) => editorRef.current?.pastePlain?.(clip) ?? false,
    contextRun: (command) => editorRef.current?.contextRun?.(command) ?? false,
    setMode: (mode) => editorRef.current?.setMode(mode),
    /** 편집 용지를 바꿨다. HTML 문서는 문서에 적을 것이 생기므로 저장할 내용이 있다. */
    applyPageSetup: (setup) => {
      if (!isHtml) return;
      pageStyleRef.current = { setup, pending: true };
      onDirtyChange(true);
    },
    /** 메모 목록 (본문 순서). 내보낼 때 메모를 함께 넣을지 물을 때 쓴다 */
    getMemos: () => {
      const editor = editorRef.current?.getEditor();
      return editor && !editor.isDestroyed && !isHtml ? listMemos(editor.state.doc) : [];
    },
    exportHtml: async ({ includeMemos = false } = {}) => {
      const markdown = flush();
      if (isHtml) return fileContentOf(markdown);
      return markdownToStandaloneHtml(restoreAssetUrls(markdown), {
        fallbackTitle: doc.title,
        book: bookMode,
        // 인쇄를 전제로 색이 옅은 테마로 그린다
        renderMermaid: (source) => renderMermaidSvg(source, "neutral"),
        // 문서 서식(F6)도 같은 CSS로 넣어 화면과 같은 모양으로 내보낸다
        styles: docStyleCss ? `${EDITOR_STYLES}\n${docStyleCss}` : EDITOR_STYLES,
        pageSetup,
        includeMemos,
      });
    },
  }));

  // HTML 문서는 파일 하나로 두므로 이미지를 문서 안(data: 주소)에 넣는다
  const uploadFile = isHtml ? fileToDataUrl : uploadImage;
  const domain = !isHtml && bookMode ? "book" : "board";

  return (
    <div ref={wrapRef} className={pageView ? "paper-wrap paper-print" : undefined} style={pageView ? paperStyle(pageSetup) : undefined}>
      <ContentEditor
        key={`${domain}-${doc.format}`}
        className={pageView ? "paper-editor" : undefined}
        value={loaded.value}
        baseValue={loaded.base}
        resetKey={loaded.key}
        onChange={handleChange}
        uploadDomain={domain}
        uploadFile={uploadFile}
        renderPreview={renderPreview}
        placeholder={'내용을 입력하세요. "/"를 누르면 제목·목록·표·코드 같은 블록을 넣을 수 있어요.'}
        draftKey={draftKey}
        draftPlace="이 컴퓨터"
        draftHint={false}
        controllerRef={editorRef}
        // HTML 문서에는 칸 너비 메모를 남길 자리가 없다 (메모가 HTML 주석으로 남아 다음에 블록 편집으로 열리지 않는다)
        tableWidths={!isHtml}
        onOpenLink={onOpenLink}
        // 하위 문서는 마크다운 문서에서만 (HTML 문서 옆에 .md 문서를 만들어 링크하지 않는다)
        onCreatePage={isHtml ? undefined : onCreatePage}
        // 슬래시 '페이지 링크'와 [[ : 작업 폴더의 다른 노트를 골라 링크한다 (마크다운 문서에서만)
        onLinkPage={isHtml ? undefined : onLinkPage}
        noteLinkTrigger={!isHtml}
        // 슬래시 '그래프'(```chart): 자료는 블록 안에 적는다(CSV 파일은 올리지 않고 글 안으로 가져온다). HTML 문서에는 그릴 자리가 없다
        chartTools={isHtml ? undefined : CHART_TOOLS}
        // 메모는 쓴 사람과 함께 본문 오른쪽 여백에 보인다 (한글처럼)
        memoAuthor={userName}
        memoMargin
        // 문단에서 Tab을 눌러도 초점이 편집기 밖(용지 단추 등)으로 나가지 않는다. Esc 다음 Tab은 밖으로
        tabStop
        // 글 편집기 키 (취소선 Ctrl+Shift+X, ```js Enter, 원문 보기 Tab·Enter 목록 잇기·Ctrl+B/I/K·Alt+↑↓)
        editorShortcuts
      />
      {pageView && (
        <Paginator
          key={domain}
          controlRef={paginatorRef}
          getContainer={() => visibleSheet(wrapRef.current)}
          getRoot={() => visibleSheet(wrapRef.current)?.querySelector(".wmde-markdown") || null}
          getBackend={(root) => (root.classList.contains("ProseMirror") ? editorGaps : previewGaps)}
          pageSetup={pageSetup}
          onPages={onPages}
        />
      )}
    </div>
  );
};

export default MarkdownView;
