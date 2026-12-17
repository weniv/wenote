"use client";

import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import classNames from "classnames";
import { useEditorState } from "@tiptap/react";
import { TextSelection } from "@tiptap/pm/state";
import styles from "./ContentEditor.module.scss";
import overlayStyles from "./EditorOverlays.module.scss";
import { IconOrText } from "./EditorIcon";
import { SIZE_CHOICES, fontChoiceOf, fontLabelOf } from "../lib/fontChoices";
import { useFontChoices } from "../lib/useFontChoices";
import { matchesKorean } from "../lib/hangulSearch";
import { calloutDepthAt, toggleCallout } from "../lib/blockCatalog";

// 취소선 단축키 (editorExtensions.js StrikeShortcut, editorShortcuts를 켠 편집기만). 켰으면 단추 말풍선에 함께 적는다
const STRIKE_KEY = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "") ? "⌘⇧X" : "Ctrl+Shift+X";
const strikeLabel = (editor) => (editor?.extensionManager?.extensions.some((extension) => extension.name === "strikeShortcut") ? `취소선 (${STRIKE_KEY})` : "취소선");

// 커서가 표의 첫 행(제목 행)에 있는지. 마크다운 표는 제목 행이 하나뿐이라 그 위에는 행을 넣지 않는다.
const isInHeaderRow = ({ $from }) => {
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type.name === "tableRow") return $from.index(depth - 1) === 0;
  }
  return false;
};

/**
 * 툴바 단추(표·글꼴·크기)를 누르면 단추 아래에 여는 메뉴. 바깥을 누르거나 Esc·스크롤하면 닫는다.
 * 항목: { key, label, icon?, checked?, labelStyle?, title?, disabled?, run(anchor) } 또는 "divider"
 */
const ToolbarMenu = ({ position, items, onClose, label, width = "24rem", searchable = false }) => {
  const ref = useRef(null);
  const [query, setQuery] = useState("");
  // 툴바는 편집할 때마다 다시 그려진다. 열 때 한 번만 포커스를 두고(고른 항목, 없으면 첫 항목), 닫기 함수는 최신 것을 쓴다.
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    const target = ref.current?.querySelector("[aria-checked='true']") || ref.current?.querySelector("button:not(:disabled)");
    target?.focus();
    target?.scrollIntoView({ block: "nearest" });
    const close = (event) => {
      if (!ref.current?.contains(event.target) && !event.target.closest?.("[data-toolbar-menu-button]")) onCloseRef.current();
    };
    const onScroll = (event) => {
      if (!ref.current?.contains(event.target)) onCloseRef.current();
    };
    document.addEventListener("mousedown", close);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, []);

  const onKeyDown = (event) => {
    const buttons = [...ref.current.querySelectorAll("button:not(:disabled)")];
    const index = buttons.indexOf(document.activeElement);
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      buttons[(index + step + buttons.length) % buttons.length]?.focus();
    }
  };

  return (
    <div
      ref={ref}
      className={classNames(overlayStyles.popover, overlayStyles.blockMenu)}
      // 고른 글자 위의 서식 메뉴보다 위에 그린다
      style={{
        position: "fixed",
        zIndex: 30,
        top: position.top,
        left: `clamp(8px, ${position.left}px, max(8px, calc(100vw - ${width} - 8px)))`,
        width,
        maxWidth: "calc(100vw - 16px)",
      }}
      role="menu"
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {searchable && <input type="search" aria-label="글꼴 검색" placeholder="글꼴 검색" value={query} onChange={(event) => setQuery(event.target.value)} style={{ width: "100%", padding: "8px", boxSizing: "border-box" }} />}
      {items.filter((item) => !searchable || !query || item === "divider" || item.keepOpen || matchesKorean(item.label, query)).map((item, index) =>
        item === "divider" ? (
          <hr key={`divider-${index}`} className={overlayStyles.menuDivider} />
        ) : (
          <button
            key={item.key}
            type="button"
            role={item.checked === undefined ? "menuitem" : "menuitemradio"}
            aria-checked={item.checked}
            className={classNames(overlayStyles.menuItem, { [overlayStyles.menuItemActive]: item.checked })}
            disabled={item.disabled}
            title={item.title}
            onClick={(event) => {
              // 메뉴가 닫히면 항목이 화면에서 빠지므로 위치를 먼저 잰다 (새 표 넣기 창을 그 자리에 띄운다)
              const rect = event.currentTarget.getBoundingClientRect();
              if (!item.keepOpen) onClose();
              item.run({ getBoundingClientRect: () => rect });
            }}
          >
            {item.icon && (
              <span className={overlayStyles.menuIcon} aria-hidden="true">
                <IconOrText value={item.icon} />
              </span>
            )}
            <span className={overlayStyles.menuLabel} style={item.labelStyle}>
              {item.label}
            </span>
            {item.checked && (
              <span className={overlayStyles.menuCheck} aria-hidden="true">
                <IconOrText value="hero:check" />
              </span>
            )}
          </button>
        )
      )}
    </div>
  );
};

/**
 * 커서 자리 글자에 실제로 입혀진 글꼴·크기 (제목·본문 서식, 문서 서식(F6)까지 반영된 값).
 * 크기는 pt로 0.5 단위로 보인다 (CSS 1px = 0.75pt). 편집기가 화면에 붙기 전에는 null.
 */
const appliedTextStyle = (editor) => {
  try {
    const { node } = editor.view.domAtPos(editor.state.selection.from);
    const element = node.nodeType === Node.TEXT_NODE ? node.parentElement : node;
    if (!(element instanceof Element)) return null;
    const style = window.getComputedStyle(element);
    const points = Math.round(parseFloat(style.fontSize) * 0.75 * 2) / 2;
    return { family: style.fontFamily, size: Number.isFinite(points) ? `${points}pt` : null };
  } catch {
    return null;
  }
};

// 표·이미지·링크·목록·코드 등을 작성하는 툴바 (TOAST UI Editor 작성 경험 참고)
/**
 * @param {{ editor: object, onPickImage: Function, onPickTable: Function, onFind?: Function, fontStyles?: boolean, scrollable?: boolean, leading?: any, children?: any }} props
 *   onFind: 찾기 단추 (없으면 단추를 그리지 않는다). leading: 맨 앞에 놓고 세로선으로 나눌 것 (편집 방식 탭).
 *   fontStyles: 글꼴·크기 메뉴를 보일지 (기본 true, ContentEditor의 fontStyles)
 *   callout: 콜아웃 단추를 보일지 (교재·위룸처럼 지시문 상자를 그리는 편집기만, 기본 false)
 *   scrollable: 탭은 고정하고 서식 도구만 한 줄로 좌우 이동한다. 메뉴·찾기 막대는 이동 영역 밖에 둔다.
 *   children: 막대에 붙여 띄울 것 (찾기 막대)
 */
const EditorToolbar = ({ editor, onPickImage, onPickTable, onFind, fontStyles = true, scrollable = false, callout = false, leading, children }) => {
  const fonts = useFontChoices();
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) =>
      current
        ? {
            bold: current.isActive("bold"),
            italic: current.isActive("italic"),
            strike: current.isActive("strike"),
            code: current.isActive("code"),
            h1: current.isActive("heading", { level: 1 }),
            h2: current.isActive("heading", { level: 2 }),
            h3: current.isActive("heading", { level: 3 }),
            bulletList: current.isActive("bulletList"),
            orderedList: current.isActive("orderedList"),
            taskList: current.isActive("taskList"),
            blockquote: current.isActive("blockquote"),
            codeBlock: current.isActive("codeBlock"),
            callout: callout && calloutDepthAt(current.state.selection) > 0,
            link: current.isActive("link"),
            // 글자를 고른 때만 (칸·그림 선택에서는 링크 입력 메뉴가 뜨지 않는다)
            canLink: (current.state.selection instanceof TextSelection && !current.state.selection.empty) || current.isActive("link"),
            inTable: current.isActive("table"),
            inHeaderRow: isInHeaderRow(current.state.selection),
            // 글자 서식 (글꼴·크기). 코드 블록 안에서는 쓸 수 없다.
            fontFamily: current.getAttributes("fontStyle").fontFamily || null,
            fontSize: current.getAttributes("fontStyle").fontSize || null,
            // 글자에 직접 준 서식이 없을 때 툴바에 보일, 커서 자리 글자의 실제 글꼴·크기 (한글처럼)
            applied: appliedTextStyle(current),
            canFontStyle: Boolean(current.schema.marks.fontStyle) && !current.isActive("codeBlock"),
            canUndo: current.can().undo(),
            canRedo: current.can().redo(),
          }
        : {},
  });

  // 열린 툴바 메뉴: { kind: "table" | "font" | "size", top, left }
  const [menu, setMenu] = useState(null);
  // 메뉴는 툴바 밖(편집기 틀)에 그린다. 툴바(sticky)는 겹침 순서를 따로 가져 메뉴가 본문 위 메뉴들에 가려진다.
  const toolbarRef = useRef(null);
  const scrollGroupRef = useRef(null);
  const viewportRef = useRef(null);
  const viewportId = useId();
  const [scrollState, setScrollState] = useState({ overflow: false, start: true, end: true });
  const hasEditor = Boolean(editor);
  useEffect(() => {
    if (!scrollable || !hasEditor) return undefined;
    const group = scrollGroupRef.current;
    const viewport = viewportRef.current;
    if (!group || !viewport) return undefined;
    const measure = () => {
      const next = {
        // 이동 단추를 보일 때 폭이 달라져도 깜빡이지 않게 전체 자리로 판단한다.
        overflow: viewport.scrollWidth > group.clientWidth + 1,
        start: viewport.scrollLeft <= 1,
        end: viewport.scrollLeft + viewport.clientWidth >= viewport.scrollWidth - 1,
      };
      setScrollState((current) =>
        current.overflow === next.overflow && current.start === next.start && current.end === next.end ? current : next
      );
    };
    const observer = new ResizeObserver(measure);
    observer.observe(group);
    observer.observe(viewport);
    viewport.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => {
      observer.disconnect();
      viewport.removeEventListener("scroll", measure);
    };
  }, [scrollable, hasEditor, fontStyles]);
  const scrollTools = (direction) => {
    setMenu(null);
    const viewport = viewportRef.current;
    viewport?.scrollBy({
      left: direction * Math.max(32, viewport.clientWidth * 0.8),
      behavior: window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
  };
  const toggleMenu = (kind, anchor) => {
    const rect = anchor.getBoundingClientRect();
    setMenu((current) => (current?.kind === kind ? null : { kind, top: rect.bottom + 6, left: rect.left }));
  };

  if (!editor) return null;
  const chain = () => editor.chain().focus();

  // 링크는 고른 글자 위의 서식 메뉴에서 주소를 받는다 (SelectionMenu.jsx). 데스크톱 앱에는 prompt 창이 없다.
  const setLink = () => {
    if (state.link) chain().extendMarkRange("link").run();
    // 링크 전체를 고른 뒤에 연다 (선택이 바뀌면 서식 메뉴가 쓰던 입력을 닫기 때문)
    requestAnimationFrame(() => editor.emit("wenote:edit-link"));
  };

  const buttons = [
    { key: "bold", label: "굵게", text: "hero:bold", active: state.bold, run: () => chain().toggleBold().run() },
    { key: "italic", label: "기울임", text: "hero:italic", active: state.italic, run: () => chain().toggleItalic().run() },
    { key: "strike", label: strikeLabel(editor), text: "hero:strikethrough", active: state.strike, run: () => chain().toggleStrike().run() },
    { key: "code", label: "인라인 코드", text: "hero:code-bracket", active: state.code, run: () => chain().toggleCode().run() },
    "divider",
    { key: "h1", label: "제목 1 (#)", text: "hero:h1", active: state.h1, run: () => chain().toggleHeading({ level: 1 }).run() },
    { key: "h2", label: "제목 2 (##)", text: "hero:h2", active: state.h2, run: () => chain().toggleHeading({ level: 2 }).run() },
    { key: "h3", label: "제목 3 (###)", text: "hero:h3", active: state.h3, run: () => chain().toggleHeading({ level: 3 }).run() },
    "divider",
    { key: "ul", label: "글머리 목록", text: "hero:list-bullet", active: state.bulletList, run: () => chain().toggleBulletList().run() },
    { key: "ol", label: "번호 목록", text: "hero:numbered-list", active: state.orderedList, run: () => chain().toggleOrderedList().run() },
    { key: "task", label: "할 일 목록 (- [ ])", text: "hero:check-circle", active: state.taskList, run: () => chain().toggleTaskList().run() },
    { key: "quote", label: "인용", text: "hero:chat-bubble-bottom-center-text", active: state.blockquote, run: () => chain().toggleBlockquote().run() },
    ...(callout
      ? [
          {
            key: "callout",
            // 표 칸에는 글 한 줄만 들어가므로 상자를 넣지 않는다
            label: state.inTable ? "콜아웃 (표 밖에서 쓸 수 있어요)" : state.callout ? "콜아웃 풀기" : "콜아웃",
            text: "hero:information-circle",
            active: state.callout,
            disabled: state.inTable,
            run: () => {
              editor.commands.focus();
              toggleCallout(editor.state, editor.view.dispatch);
            },
          },
        ]
      : []),
    { key: "codeblock", label: "코드 블록", text: "hero:code-bracket-square", active: state.codeBlock, run: () => chain().toggleCodeBlock().run() },
    { key: "hr", label: "구분선", text: "hero:minus", run: () => chain().setHorizontalRule().run() },
    "divider",
    {
      key: "link",
      label: state.canLink ? "링크" : "링크 (글자를 고른 뒤 누르세요)",
      text: "hero:link",
      active: state.link,
      disabled: !state.canLink,
      run: setLink,
    },
    { key: "image", label: "이미지 올리기", text: "hero:photo", run: onPickImage },
    {
      key: "table",
      // 표 안에서는 행·열 추가 메뉴를 열고, 표 밖에서는 표 크기를 골라 넣는다
      label: state.inTable ? "표 (행·열 추가)" : "표 넣기 (행·열 수 고르기)",
      text: "hero:table-cells",
      active: menu?.kind === "table",
      menu: state.inTable ? "table" : undefined,
      run: (event) => (state.inTable ? toggleMenu("table", event.currentTarget) : onPickTable(event.currentTarget)),
    },
    {
      key: "raw",
      label: "원문 블록 넣기 (지시문·HTML 등 마크다운 원문)",
      text: "hero:document-text",
      run: () => chain().insertContent({ type: "rawMarkdown", attrs: { source: "", kind: "원문" } }).run(),
    },
    "divider",
    { key: "undo", label: "되돌리기", text: "hero:arrow-uturn-left", disabled: !state.canUndo, run: () => chain().undo().run() },
    { key: "redo", label: "다시 실행", text: "hero:arrow-uturn-right", disabled: !state.canRedo, run: () => chain().redo().run() },
  ];

  // 표 단추 메뉴 (표 안에 커서가 있을 때). 지우기는 표 위의 행·열 핸들 메뉴에서 한다.
  const tableMenuItems = [
    {
      key: "rowBefore",
      label: "위에 행 추가",
      title: state.inHeaderRow ? "제목 행 위에는 행을 넣을 수 없어요" : undefined,
      icon: "hero:arrow-up",
      disabled: state.inHeaderRow,
      run: () => chain().addRowBefore().run(),
    },
    { key: "rowAfter", label: "아래에 행 추가", icon: "hero:arrow-down", run: () => chain().addRowAfter().run() },
    { key: "colBefore", label: "왼쪽에 열 추가", icon: "hero:arrow-left", run: () => chain().addColumnBefore().run() },
    { key: "colAfter", label: "오른쪽에 열 추가", icon: "hero:arrow-right", run: () => chain().addColumnAfter().run() },
    "divider",
    { key: "newTable", label: "표 아래에 새 표 넣기", icon: "hero:table-cells", run: (anchor) => onPickTable(anchor) },
  ];

  // 글꼴·크기 (한글처럼 툴바 맨 앞). 고른 글자에 <span style>로 붙는다 (lib/inlineStyles.js).
  const setFontStyle = (attrs) => chain().setFontStyle(attrs).run();
  const currentFont = fontChoiceOf(state.fontFamily);
  const fontMenuItems = [
    { key: "default", label: "기본 글꼴", checked: !state.fontFamily, run: () => setFontStyle({ fontFamily: null }) },
    "divider",
    { key: "load-local", label: fonts.loading ? "글꼴 불러오는 중…" : fonts.error ? "글꼴 불러오기 실패 — 다시 시도" : fonts.loaded ? "컴퓨터 글꼴 새로고침" : "컴퓨터 글꼴 불러오기…", title: fonts.error || "컴퓨터에 설치된 글꼴을 선택할 수 있어요", disabled: fonts.loading, keepOpen: true, run: fonts.load },
    ...fonts.choices.map((choice) => ({
      key: choice.key,
      label: choice.label,
      labelStyle: { fontFamily: choice.family },
      checked: currentFont?.key === choice.key || state.fontFamily?.replace(/'/g, '"') === choice.family,
      run: () => setFontStyle({ fontFamily: choice.family }),
    })),
  ];
  const sizeMenuItems = [
    { key: "default", label: "기본 크기", checked: !state.fontSize, run: () => setFontStyle({ fontSize: null }) },
    "divider",
    ...SIZE_CHOICES.map((size) => ({
      key: String(size),
      label: `${size}pt`,
      checked: state.fontSize === `${size}pt`,
      run: () => setFontStyle({ fontSize: `${size}pt` }),
    })),
  ];
  const menus = {
    table: { label: "표 메뉴", items: tableMenuItems },
    font: { label: "글꼴", items: fontMenuItems, width: "26rem", searchable: true },
    size: { label: "글자 크기", items: sizeMenuItems, width: "14rem" },
  };
  const openMenu = menu && (menu.kind !== "table" || state.inTable) ? menus[menu.kind] : null;

  const fontButtons = fontStyles && editor.schema.marks.fontStyle
    ? [
        {
          key: "font",
          label: "글꼴",
          display: fontLabelOf(state.fontFamily || state.applied?.family) || "기본 글꼴",
          wide: "font",
          menu: "font",
          disabled: !state.canFontStyle,
        },
        {
          key: "size",
          label: "글자 크기",
          display: state.fontSize || state.applied?.size || "기본",
          wide: "size",
          menu: "size",
          disabled: !state.canFontStyle,
        },
      ]
    : [];

  const tools = (
    <>
      {fontButtons.map((button) => (
        <button
          key={button.key}
          type="button"
          className={classNames(styles.toolButton, styles.toolSelect, styles[`toolSelect-${button.wide}`], styles.toolFont, {
            [styles.toolActive]: menu?.kind === button.menu,
          })}
          data-toolbar-menu-button=""
          aria-haspopup="menu"
          aria-expanded={menu?.kind === button.menu}
          disabled={button.disabled}
          title={button.label}
          aria-label={`${button.label}: ${button.display}`}
          onClick={(event) => toggleMenu(button.menu, event.currentTarget)}
        >
          <span className={styles.toolSelectText}>{button.display}</span>
          <IconOrText value="hero:chevron-down" />
        </button>
      ))}
      {fontButtons.length > 0 && <span className={classNames(styles.divider, styles.toolFontDivider)} aria-hidden="true" />}
      {buttons.map((button, index) =>
        button === "divider" ? (
          <span key={`divider-${index}`} className={styles.divider} aria-hidden="true" />
        ) : (
          <button
            key={button.key}
            type="button"
            className={classNames(styles.toolButton, { [styles.toolActive]: button.active })}
            data-toolbar-menu-button={button.menu ? "" : undefined}
            aria-haspopup={button.menu ? "menu" : undefined}
            aria-expanded={button.menu ? menu?.kind === button.menu : undefined}
            onClick={button.run}
            disabled={button.disabled}
            title={button.label}
            aria-label={button.label}
            aria-pressed={button.active ?? undefined}
          >
            <IconOrText value={button.text} />
          </button>
        )
      )}
      {onFind && (
        <button
          type="button"
          className={classNames(styles.toolButton, styles.toolEnd)}
          onClick={() => onFind(false)}
          title="찾기·바꾸기 (Ctrl+F)"
          aria-label="찾기·바꾸기"
        >
          <IconOrText value="hero:magnifying-glass" />
        </button>
      )}
    </>
  );

  return (
    <div
      ref={toolbarRef}
      className={classNames(styles.toolbar, { [styles.toolbarScrollable]: scrollable })}
      role="toolbar"
      aria-label="서식 도구"
    >
      {openMenu &&
        toolbarRef.current?.parentElement &&
        createPortal(
          <ToolbarMenu
            key={menu.kind}
            position={menu}
            label={openMenu.label}
            items={openMenu.items}
            width={openMenu.width}
            searchable={openMenu.searchable}
            onClose={() => setMenu(null)}
          />,
          toolbarRef.current.parentElement
        )}
      {leading && (
        <>
          {leading}
          <span className={styles.divider} aria-hidden="true" />
        </>
      )}
      {scrollable ? (
        <div ref={scrollGroupRef} className={styles.toolbarScrollGroup}>
          {scrollState.overflow && (
            <button
              type="button"
              className={classNames(styles.toolButton, styles.scrollButton)}
              aria-label="이전 도구"
              aria-controls={viewportId}
              disabled={scrollState.start}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => scrollTools(-1)}
            >
              <IconOrText value="hero:chevron-left" />
            </button>
          )}
          <div
            ref={viewportRef}
            id={viewportId}
            className={styles.toolbarViewport}
            data-more-left={!scrollState.start ? "" : undefined}
            data-more-right={!scrollState.end ? "" : undefined}
            onFocusCapture={(event) => event.target.scrollIntoView({ block: "nearest", inline: "nearest" })}
          >
            {tools}
          </div>
          {scrollState.overflow && (
            <button
              type="button"
              className={classNames(styles.toolButton, styles.scrollButton)}
              aria-label="다음 도구"
              aria-controls={viewportId}
              disabled={scrollState.end}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => scrollTools(1)}
            >
              <IconOrText value="hero:chevron-right" />
            </button>
          )}
        </div>
      ) : tools}
      {children}
    </div>
  );
};

export default EditorToolbar;
