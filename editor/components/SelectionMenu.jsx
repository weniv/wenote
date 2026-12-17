"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import classNames from "classnames";
import { useEditorState } from "@tiptap/react";
import { TextSelection } from "@tiptap/pm/state";
import { parseDirectiveAttributes, setDirectiveAttribute } from "../lib/bookSyntax";
import { fileLinkOf } from "../lib/fileLinks";
import { linkAtCursor } from "../lib/koreanLinks";
import { mentionIdOf } from "../lib/mentions";
import { isMemoPinCode, makeMemoPin } from "../lib/memos";
import MemoPinField from "./MemoPinField";
import { getMarkRange } from "@tiptap/core";
import { IconOrText } from "./EditorIcon";
import styles from "./EditorOverlays.module.scss";
import { chooseSide, stickyTop, visibleLimits } from "./menuPlace";

// 취소선 단축키 (editorExtensions.js StrikeShortcut, editorShortcuts를 켠 편집기만). 켰으면 단추 말풍선에 함께 적는다
const STRIKE_KEY = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "") ? "⌘⇧X" : "Ctrl+Shift+X";
const strikeLabel = (editor) => (editor?.extensionManager?.extensions.some((extension) => extension.name === "strikeShortcut") ? `취소선 (${STRIKE_KEY})` : "취소선");

const readSelection = ({ editor }) => {
  if (!editor) return null;
  const { selection } = editor.state;
  const { from, to, empty, $from } = selection;
  const parent = $from.parent;
  const inButton = parent.type.name === "directiveLeaf" && parent.attrs.name === "a";
  return {
    from,
    to,
    empty,
    isText: selection instanceof TextSelection,
    inCode: Boolean(parent.type.spec.code) || editor.isActive("code"),
    focused: editor.isFocused,
    bold: editor.isActive("bold"),
    italic: editor.isActive("italic"),
    strike: editor.isActive("strike"),
    code: editor.isActive("code"),
    kbd: editor.isActive("kbd"),
    highlight: editor.isActive("bookHighlight"),
    mark: editor.isActive("highlight"),
    link: editor.getAttributes("link").href || null,
    button: inButton ? { pos: $from.before(), attrs: parent.attrs.attrs } : null,
    // 빈 커서가 링크 안에 있을 때 그 링크 (링크 말풍선). 첨부 파일 카드는 제 단추(다운로드)가 있어 띄우지 않는다
    // (카드는 링크 맨 앞 "📎 " 표식을 숨겨서, 거기서 잰 자리로 그리면 말풍선이 화면 왼쪽 위로 간다)
    linkAt: empty && !fileLinkOf(parent) ? linkAtCursor(editor.state) : null,
  };
};

// 화면 가장자리와 띄울 틈 (px)
const EDGE = 8;
// 서식 막대 높이 (.formatBar: 단추 3.2rem + 안쪽 여백·테두리). 위에 이만큼 자리가 없으면 고른 글자 아래로 띄운다
const FORMAT_BAR_HEIGHT = 44;
// 메모 입력란 높이 (.memoForm: 입력란 7.2rem 이상 + 단추 줄 + 여백). 아래에 이만큼 자리가 없으면 위로 연다
const MEMO_FORM_HEIGHT = 150;

/**
 * 고른 글자 가운데에 띄운 막대가 화면 밖으로 나가면 안쪽으로 민다.
 * 휴대폰에서 줄 앞쪽 글자를 고르면 서식 막대 왼쪽 절반(굵게·기울임)이 화면 밖으로 잘렸다 (10/25 위룸 휴대폰 검토).
 */
const keepInside = (element) => {
  element.style.marginLeft = "0px";
  const rect = element.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  let shift = 0;
  if (rect.left < EDGE) shift = EDGE - rect.left;
  else if (rect.right > width - EDGE) shift = Math.max(EDGE - rect.left, width - EDGE - rect.right);
  if (shift) element.style.marginLeft = `${Math.round(shift)}px`;
};

// 새 탭으로 열어도 되는 주소 (openLink가 없을 때)
const WEB_LINK = /^https?:\/\//i;

// 마우스가 링크·말풍선을 떠난 뒤 말풍선을 닫기까지 (링크에서 말풍선으로 옮겨 가는 틈)
const HOVER_CLOSE_MS = 300;

/** 마우스를 올린 링크 글자(a)의 문서 범위. 멘션 이름표·첨부 파일 카드·문서 링크 블록은 말풍선을 띄우지 않는다 */
const hoveredLinkOf = (view, anchor) => {
  if (!anchor?.isConnected || !view.dom.contains(anchor)) return null;
  if (anchor.closest(".file-attachment, .page-link-block")) return null;
  const href = anchor.getAttribute("href") || "";
  if (mentionIdOf(href) !== null) return null;
  const type = view.state.schema.marks.link;
  if (!type) return null;
  let pos;
  try {
    pos = view.posAtDOM(anchor, 0);
  } catch {
    return null;
  }
  const $pos = view.state.doc.resolve(Math.min(pos, view.state.doc.content.size));
  const mark = type.isInSet($pos.nodeAfter?.marks || []);
  if (!mark) return null;
  const range = getMarkRange($pos, type, mark.attrs);
  return range ? { from: range.from, to: range.to, href: mark.attrs.href || "" } : null;
};

/** 말풍선에 보일 주소: 길면 가운데를 줄인다 (전체 주소는 title로 보인다) */
const shortHref = (href, max = 48) => (href.length > max ? `${href.slice(0, max - 16)}…${href.slice(-15)}` : href);

/**
 * 글자를 선택하면 위에 서식 메뉴(굵게·기울임·취소선·코드·키보드 키·형광펜·링크)를 띄운다.
 * 링크 버튼(::a[…]{.btn-link}) 안에 커서가 있으면 아래에 버튼 주소 입력란을 띄운다.
 * 링크 글자 안에 커서가 있으면 아래에 링크 말풍선(주소·열기·복사·고치기·지우기)을 띄운다.
 * openLink(href)를 주면 말풍선의 "열기"가 그것을 부르고, 주지 않으면 http(s) 주소만 새 탭으로 연다 (ContentEditor의 onOpenLink).
 * site: 위룸 편집기 (<mark> 형광펜 단추)
 * hoverLinks: 링크 글자에 마우스를 올리면 링크 말풍선을 띄운다 (위룸, 누르면 바로 열리므로 고치기는 여기서. pageLinks.js clickOpen)
 */
// memoPin: 메모를 달 때 비밀번호 4자리를 함께 받는다 (위룸 공개 편집의 방문자, ContentEditor memoPin)
const SelectionMenu = ({ editor, surfaceRef, isBook, site = false, memos = true, openLink = null, hoverLinks = false, memoPin = false }) => {
  const state = useEditorState({ editor, selector: readSelection });
  const [pointerDown, setPointerDown] = useState(false);
  const [linkDraft, setLinkDraft] = useState(null);
  // 메모 쓰기 (고른 글자에 메모를 단다, lib/memos.js)
  const [memoDraft, setMemoDraft] = useState(null);
  // 방문자 메모의 비밀번호 4자리 (memoPin), 비밀번호를 늘리는 중인지
  const [memoPinDraft, setMemoPinDraft] = useState("");
  const [memoSaving, setMemoSaving] = useState(false);
  const [hrefDraft, setHrefDraft] = useState(null);
  // 링크 말풍선: 고치는 중인 주소(null이면 보기만), 주소를 복사했는지
  const [bubbleDraft, setBubbleDraft] = useState(null);
  const [copied, setCopied] = useState(false);
  // 마우스를 올린 링크 { from, to, href } (hoverLinks). 커서가 든 링크보다 먼저 보인다
  const [hovered, setHovered] = useState(null);
  const hoverTimerRef = useRef(0);
  const anchorRef = useRef(null);
  // 스크롤하면 서식 막대 자리(위·아래 뒤집기, 숨기기)를 다시 정한다
  const [, setScrolled] = useState(0);

  useEffect(() => {
    if (!editor) return undefined;
    let frame = 0;
    const onScroll = () => {
      if (editor.isDestroyed || editor.state.selection.empty) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setScrolled((count) => count + 1));
    };
    window.addEventListener("scroll", onScroll, true);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [editor]);

  useEffect(() => {
    if (!editor) return undefined;
    const dom = editor.view.dom;
    const down = () => setPointerDown(true);
    const up = () => setPointerDown(false);
    dom.addEventListener("mousedown", down);
    document.addEventListener("mouseup", up);
    return () => {
      dom.removeEventListener("mousedown", down);
      document.removeEventListener("mouseup", up);
    };
  }, [editor]);

  // 링크 글자에 마우스를 올리면 말풍선을 띄우고, 링크·말풍선을 떠나면 잠시 뒤 닫는다 (주소를 고치는 중에는 닫지 않는다)
  useEffect(() => {
    if (!editor || !hoverLinks) return undefined;
    const dom = editor.view.dom;
    const over = (event) => {
      const anchor = event.target?.closest?.("a[href]");
      if (!anchor || !dom.contains(anchor)) return;
      clearTimeout(hoverTimerRef.current);
      if (anchorRef.current === anchor) return;
      const link = hoveredLinkOf(editor.view, anchor);
      if (!link) return;
      anchorRef.current = anchor;
      setHovered(link);
    };
    const out = (event) => {
      const anchor = event.target?.closest?.("a[href]");
      if (!anchor || anchor.contains(event.relatedTarget)) return;
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = setTimeout(() => editor.emit("wenote:link-hover-leave"), HOVER_CLOSE_MS);
    };
    dom.addEventListener("mouseover", over);
    dom.addEventListener("mouseout", out);
    return () => {
      clearTimeout(hoverTimerRef.current);
      dom.removeEventListener("mouseover", over);
      dom.removeEventListener("mouseout", out);
    };
  }, [editor, hoverLinks]);
  // 문서가 바뀌면(남이 고친 것 포함) 올린 링크 범위를 다시 읽는다. 링크가 없어졌으면 닫는다
  useEffect(() => {
    if (!editor || !hoverLinks) return undefined;
    const refresh = ({ transaction }) => {
      if (!transaction.docChanged || !anchorRef.current) return;
      const link = hoveredLinkOf(editor.view, anchorRef.current);
      if (!link) anchorRef.current = null;
      setHovered(link);
    };
    editor.on("transaction", refresh);
    return () => editor.off("transaction", refresh);
  }, [editor, hoverLinks]);

  // 선택이 바뀌면 쓰던 링크 입력을 닫는다
  useEffect(() => {
    setLinkDraft(null);
    setMemoDraft(null);
  }, [state?.from, state?.to]);

  // 메뉴(메모 달기)나 단축키에서 메모 입력란을 연다
  useEffect(() => {
    // 메모를 끈 편집기(memos=false)는 메모 입력란을 열지 않는다
    if (!editor || !memos) return undefined;
    const open = () => setMemoDraft("");
    editor.on("wenote:add-memo", open);
    return () => editor.off("wenote:add-memo", open);
  }, [editor, memos]);

  // 툴바의 링크 단추: 고른 글자 위에 같은 링크 입력란을 연다 (EditorToolbar.jsx)
  useEffect(() => {
    if (!editor) return undefined;
    const open = () => setLinkDraft(editor.getAttributes("link").href || "https://");
    editor.on("wenote:edit-link", open);
    return () => editor.off("wenote:edit-link", open);
  }, [editor]);
  useEffect(() => setHrefDraft(null), [state?.button?.pos]);
  // 그릴 때마다 막대가 화면 안에 있는지 본다 (자리는 고른 글자에 따라 매번 다시 정해진다)
  useLayoutEffect(() => {
    surfaceRef.current?.querySelectorAll("[data-keep-inside]").forEach(keepInside);
  });
  // 마우스가 떠났으면 닫는다. 주소를 고치는 중이면 그 링크를 붙든다
  const editingRef = useRef(false);
  editingRef.current = bubbleDraft !== null;
  useEffect(() => {
    if (!editor || !hoverLinks) return undefined;
    const leave = () => {
      if (editingRef.current) return;
      anchorRef.current = null;
      setHovered(null);
    };
    editor.on("wenote:link-hover-leave", leave);
    return () => editor.off("wenote:link-hover-leave", leave);
  }, [editor, hoverLinks]);
  // 말풍선에 띄울 링크: 마우스를 올린 링크, 없으면 커서가 든 링크
  const bubbleLink = (hoverLinks && hovered) || state?.linkAt || null;
  // 다른 링크로 옮기거나 링크 밖으로 나가면 말풍선 입력을 닫는다
  useEffect(() => {
    setBubbleDraft(null);
    setCopied(false);
  }, [bubbleLink?.from, bubbleLink?.to, bubbleLink?.href]);

  if (!state || !surfaceRef.current) return null;
  const surface = surfaceRef.current.getBoundingClientRect();
  const { view } = editor;

  const showFormat =
    !state.empty && state.isText && !state.button && !pointerDown && (state.focused || linkDraft !== null || memoDraft !== null);
  const showButton = Boolean(state.button) && (state.focused || hrefDraft !== null);
  const showBubble =
    !showFormat &&
    !showButton &&
    Boolean(bubbleLink) &&
    !pointerDown &&
    (state.focused || bubbleDraft !== null || Boolean(hoverLinks && hovered));
  if (!showFormat && !showButton && !showBubble) return null;

  const chain = () => editor.chain().focus();

  // 링크 입력란을 닫고 편집기로 돌아간다. focus 명령은 한 프레임 뒤에 포커스를 옮겨서,
  // 그 사이 입력란이 사라지면 포커스가 문서 밖(body)에 남아 되돌리기·입력이 먹지 않는다. 그래서 바로 옮긴다.
  const closeLinkInput = () => {
    editor.view.focus();
    setLinkDraft(null);
  };

  const closeMemoInput = () => {
    editor.view.focus();
    setMemoDraft(null);
    setMemoPinDraft("");
  };

  const memoReady = Boolean((memoDraft || "").trim()) && (!memoPin || isMemoPinCode(memoPinDraft));
  const applyMemo = async () => {
    if (!memoPin) {
      if ((memoDraft || "").trim()) editor.commands.addMemo(memoDraft);
      closeMemoInput();
      return;
    }
    if (!memoReady || memoSaving) return;
    // 비밀번호를 늘리는 동안(수십 ms) 고른 글자가 바뀌지 않게 자리를 잡아 두고 그 자리에 단다
    const { from, to } = editor.state.selection;
    setMemoSaving(true);
    try {
      const pin = await makeMemoPin(memoPinDraft);
      if (!editor.isDestroyed) editor.chain().setTextSelection({ from, to }).addMemo(memoDraft, undefined, { pin }).run();
    } finally {
      setMemoSaving(false);
    }
    if (!editor.isDestroyed) closeMemoInput();
  };

  const applyLink = () => {
    const href = (linkDraft || "").trim();
    if (href) chain().extendMarkRange("link").setLink({ href }).run();
    else chain().extendMarkRange("link").unsetLink().run();
    closeLinkInput();
  };

  let formatBar = null;
  // 붙어 따라오는 서식 도구 줄 아래 끝: 고른 글자가 그 바로 아래 줄이면 막대가 도구 줄 밑에 숨었다 (10/28 화면 점검)
  const toolbarBottom = showFormat ? stickyTop(surfaceRef.current) : 0;
  const formatStart = showFormat ? view.coordsAtPos(state.from) : null;
  const formatEnd = showFormat ? view.coordsAtPos(state.to) : null;
  // 고른 글자가 모두 도구 줄 밑으로 들어가면(스크롤) 막대를 숨긴다. 메모·링크를 쓰는 중이면 그대로 둔다
  const hiddenUnderToolbar = showFormat && memoDraft === null && linkDraft === null && formatEnd.bottom <= toolbarBottom;
  if (showFormat && !hiddenUnderToolbar) {
    const start = formatStart;
    const end = formatEnd;
    // 위에 막대 자리가 없으면 고른 글자 아래로 뒤집는다. 메모 입력란은 아래에 두되, 화면 아래쪽이라 자리가 모자라면 위로
    // (전에는 늘 아래라 단추가 상태 줄 밑·화면 밖에 들어갔다, 10/28 실사용 점검)
    const limits = visibleLimits(surfaceRef.current);
    const below =
      memoDraft !== null
        ? chooseSide({ anchorTop: start.top, anchorBottom: end.bottom, height: MEMO_FORM_HEIGHT, ...limits }) === "below"
        : start.top - 8 - FORMAT_BAR_HEIGHT < Math.max(EDGE, toolbarBottom + 4);
    const sameLine = Math.abs(start.top - end.top) < 4;
    const left = (sameLine ? (start.left + end.left) / 2 : start.left + 80) - surface.left;
    const buttons = [
      { key: "bold", text: "hero:bold", label: "굵게", active: state.bold, run: () => chain().toggleBold().run() },
      { key: "italic", text: "hero:italic", label: "기울임", active: state.italic, run: () => chain().toggleItalic().run() },
      { key: "strike", text: "hero:strikethrough", label: strikeLabel(editor), active: state.strike, run: () => chain().toggleStrike().run() },
      { key: "code", text: "hero:code-bracket", label: "인라인 코드", active: state.code, run: () => chain().toggleCode().run() },
      // 키보드 키(<kbd>): "Ctrl", "S"처럼 누를 키를 글자 상자로 보인다 (inlineTags.js)
      { key: "kbd", text: "키", label: "키보드 키 (<kbd>)", active: state.kbd, run: () => chain().toggleKbd().run() },
      isBook && {
        key: "highlight",
        text: "형광펜",
        label: "형광펜 (<highlight>)",
        active: state.highlight,
        run: () => chain().toggleMark("bookHighlight").run(),
      },
      // 위룸에서는 <mark> 형광펜 (다른 편집기는 전처럼 단추가 없다. 이미 있는 <mark>는 읽고 쓴다).
      // 교재에서 온 <highlight> 형광펜(분홍)도 같은 단추로 끈다: 어느 형광펜이든 있으면 모두 풀고, 없으면 <mark>를 칠한다.
      site && !isBook && editor.schema.marks.highlight && {
        key: "mark",
        text: "형광펜",
        label: "형광펜",
        active: state.mark || state.highlight,
        run: () => (state.mark || state.highlight ? chain().unsetMark("highlight").unsetMark("bookHighlight").run() : chain().toggleHighlight().run()),
      },
      {
        key: "link",
        text: "hero:link",
        label: "링크",
        active: Boolean(state.link),
        run: () => setLinkDraft(state.link || "https://"),
      },
      memos && editor.schema.marks.memo && {
        key: "memo",
        text: "hero:chat-bubble-left-ellipsis",
        label: "메모 달기",
        run: () => setMemoDraft(""),
      },
    ].filter(Boolean);

    formatBar = (
      <div
        // 메모 입력란은 키가 커서 툴바를 가리지 않게 되도록 고른 글자 아래에 연다
        className={classNames(styles.popover, styles.formatBar, { [styles.formatBarBelow]: below })}
        data-keep-inside=""
        style={{ top: below ? end.bottom - surface.top + 8 : start.top - surface.top - 8, left }}
        onMouseDown={(event) => !["INPUT", "TEXTAREA"].includes(event.target.tagName) && event.preventDefault()}
      >
        {memoDraft !== null ? (
          <div className={styles.memoForm}>
            <textarea
              autoFocus
              className={styles.memoInput}
              value={memoDraft}
              rows={3}
              onChange={(event) => setMemoDraft(event.target.value)}
              onKeyDown={(event) => {
                // Enter는 저장, Shift+Enter는 줄바꿈 (한글 입력 중인 Enter는 글자를 마무리할 뿐이다)
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  applyMemo();
                } else if (event.key === "Escape") {
                  event.preventDefault();
                  closeMemoInput();
                }
              }}
              placeholder="메모를 적어 주세요 (Enter 저장 · Shift+Enter 줄바꿈)"
              aria-label="메모"
            />
            {memoPin && <MemoPinField value={memoPinDraft} onChange={setMemoPinDraft} onEnter={applyMemo} label="비밀번호 4자리 (고치거나 지울 때 써요)" />}
            <div className={styles.memoActions}>
              <button type="button" className={styles.memoCancel} onClick={closeMemoInput}>
                취소
              </button>
              <button type="button" className={styles.inlineSubmit} onClick={applyMemo} disabled={!memoReady || memoSaving}>
                메모 달기
              </button>
            </div>
          </div>
        ) : linkDraft === null ? (
          buttons.map((button) => (
            <button
              key={button.key}
              type="button"
              className={classNames(styles.formatButton, { [styles.formatActive]: button.active })}
              onClick={button.run}
              title={button.label}
              aria-label={button.label}
              aria-pressed={button.active}
            >
              <IconOrText value={button.text} />
            </button>
          ))
        ) : (
          <div
            className={styles.inlineForm}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.stopPropagation();
                applyLink();
              }
            }}
          >
            <input
              autoFocus
              className={styles.inlineInput}
              value={linkDraft}
              onChange={(event) => setLinkDraft(event.target.value)}
              onKeyDown={(event) => event.key === "Escape" && closeLinkInput()}
              placeholder="링크 주소 (비우면 링크 해제)"
              aria-label="링크 주소"
            />
            <button type="button" className={styles.inlineSubmit} onClick={applyLink}>
              적용
            </button>
          </div>
        )}
      </div>
    );
  }

  let buttonBar = null;
  if (showButton) {
    const dom = view.nodeDOM(state.button.pos);
    const rect = dom instanceof HTMLElement ? dom.getBoundingClientRect() : null;
    const href = parseDirectiveAttributes(state.button.attrs).href || "";
    const buttonHref = (hrefDraft ?? href).trim();
    const applyHref = () => {
      const { pos, attrs } = state.button;
      const node = editor.state.doc.nodeAt(pos);
      if (node) {
        const next = setDirectiveAttribute(attrs, "href", (hrefDraft ?? href).trim());
        editor.view.dispatch(editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, attrs: next }));
      }
      setHrefDraft(null);
      editor.commands.focus();
    };
    buttonBar = rect && (
      <div
        className={classNames(styles.popover, styles.buttonBar)}
        data-keep-inside=""
        style={{ top: rect.bottom - surface.top + 6, left: rect.left - surface.left }}
        // 입력란을 누르면 편집기 포커스가 빠지므로, 그 전에 입력 상태로 바꿔 막대가 사라지지 않게 한다
        onMouseDown={() => setHrefDraft((value) => value ?? href)}
        onKeyDown={(event) => {
          // 단추(적용·열기)에서 누른 Enter는 그 단추를 누른 것으로 둔다
          if (event.key === "Enter" && !event.nativeEvent.isComposing && event.target.tagName === "INPUT") {
            event.preventDefault();
            event.stopPropagation();
            applyHref();
          }
        }}
      >
        <span className={styles.inlineLabel}>버튼 주소</span>
        <input
          className={styles.inlineInput}
          value={hrefDraft ?? href}
          onChange={(event) => setHrefDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              setHrefDraft(null);
              editor.commands.focus();
            }
          }}
          placeholder="https://"
          aria-label="버튼 링크 주소"
        />
        <button
          type="button"
          className={styles.inlineSubmit}
          onClick={applyHref}
          disabled={hrefDraft === null || hrefDraft === href}
        >
          적용
        </button>
        {/* 편집 화면에서는 버튼을 눌러도 글자 고치기만 되므로 여기서 연다. 고치는 중이면 입력한 주소로 (11/13 위룸 검토) */}
        {(openLink || WEB_LINK.test(buttonHref)) && buttonHref && (
          <button
            type="button"
            className={styles.formatButton}
            // 편집기 포커스를 지켜 막대가 닫히지 않게 한다
            onMouseDown={(event) => {
              event.preventDefault();
              event.stopPropagation();
            }}
            onClick={() => (openLink ? openLink(buttonHref) : window.open(buttonHref, "_blank", "noopener,noreferrer"))}
            title={openLink ? "버튼 링크 열기" : "새 탭에서 버튼 링크 열기"}
            aria-label="버튼 링크 열기"
          >
            열기
          </button>
        )}
      </div>
    );
  }

  let linkBubble = null;
  if (showBubble) {
    const { from, to, href } = bubbleLink;
    const start = view.coordsAtPos(from);
    const end = view.coordsAtPos(to);
    const sameLine = Math.abs(start.top - end.top) < 4;
    const cursor = editor.state.selection.from;
    // 링크 전체를 바꾼 뒤 커서는 원래 자리로 돌려놓는다 (링크 전체가 선택되면 서식 메뉴가 뜬다)
    const changeLink = (apply) => {
      apply(editor.chain().focus().setTextSelection({ from, to })).setTextSelection(cursor).run();
      setBubbleDraft(null);
      anchorRef.current = null;
      setHovered(null);
    };
    const applyBubble = () => {
      const next = (bubbleDraft ?? href).trim();
      if (!next) changeLink((chain) => chain.unsetLink());
      else if (next !== href) changeLink((chain) => chain.setLink({ href: next }));
      else {
        editor.view.focus();
        setBubbleDraft(null);
        anchorRef.current = null;
        setHovered(null);
      }
    };
    const copyHref = () => {
      navigator.clipboard?.writeText(href).then(
        () => setCopied(true),
        () => {}
      );
    };
    linkBubble = (
      <div
        className={classNames(styles.popover, styles.buttonBar, styles.linkBubble)}
        data-keep-inside=""
        style={{ top: (sameLine ? Math.max(start.bottom, end.bottom) : start.bottom) - surface.top + 6, left: start.left - surface.left }}
        // 마우스가 말풍선 위에 있는 동안은 닫지 않는다 (hoverLinks)
        onMouseEnter={() => clearTimeout(hoverTimerRef.current)}
        onMouseLeave={() => {
          if (!hoverLinks || !hovered) return;
          clearTimeout(hoverTimerRef.current);
          hoverTimerRef.current = setTimeout(() => editor.emit("wenote:link-hover-leave"), HOVER_CLOSE_MS);
        }}
        // 단추를 눌러도 편집기 포커스를 지킨다. 입력란은 누르기 전에 고치는 상태로 바꿔 말풍선이 사라지지 않게 한다
        onMouseDown={(event) => {
          if (event.target.tagName === "INPUT") setBubbleDraft((value) => value ?? href);
          else event.preventDefault();
        }}
      >
        {bubbleDraft === null ? (
          <>
            <span className={styles.linkBubbleHref} title={href}>
              {href ? shortHref(href) : "(주소 없음)"}
            </span>
            {(openLink || WEB_LINK.test(href)) && href && (
              <button
                type="button"
                className={styles.formatButton}
                // openLink를 주지 않은 곳(위니버시티 등)은 http(s) 주소만 새 탭으로 연다
                onClick={() => (openLink ? openLink(href) : window.open(href, "_blank", "noopener,noreferrer"))}
                title={openLink ? "링크 열기" : "새 탭에서 링크 열기"}
                aria-label="링크 열기"
              >
                열기
              </button>
            )}
            {href && (
              <button type="button" className={styles.formatButton} onClick={copyHref} title="주소 복사" aria-label="주소 복사">
                {copied ? "복사됨" : "복사"}
              </button>
            )}
            <button type="button" className={styles.formatButton} onClick={() => setBubbleDraft(href)} title="주소 고치기" aria-label="주소 고치기">
              고치기
            </button>
            <button
              type="button"
              className={styles.formatButton}
              onClick={() => changeLink((chain) => chain.unsetLink())}
              title="링크 지우기 (글자는 남는다)"
              aria-label="링크 지우기"
            >
              지우기
            </button>
          </>
        ) : (
          <div
            className={styles.inlineForm}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                event.stopPropagation();
                applyBubble();
              } else if (event.key === "Escape") {
                event.preventDefault();
                editor.view.focus();
                setBubbleDraft(null);
                anchorRef.current = null;
                setHovered(null);
              }
            }}
          >
            <input
              autoFocus
              className={styles.inlineInput}
              value={bubbleDraft}
              onChange={(event) => setBubbleDraft(event.target.value)}
              placeholder="링크 주소 (비우면 링크 해제)"
              aria-label="링크 주소"
            />
            <button type="button" className={styles.inlineSubmit} onClick={applyBubble}>
              적용
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <>
      {formatBar}
      {buttonBar}
      {linkBubble}
    </>
  );
};

export default SelectionMenu;
