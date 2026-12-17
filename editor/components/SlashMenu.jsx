"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import classNames from "classnames";
import { useEditorState } from "@tiptap/react";
import { slashMenuKey } from "../lib/slashCommand";
import { BLOCK_GROUP_LABELS, filterBlockItems, usableBlockItems } from "../lib/blockCatalog";
import styles from "./EditorOverlays.module.scss";
import { stickyBottom, stickyTop, visibleBottom } from "./menuPlace";
import { IconOrText } from "./EditorIcon";

// EditorOverlays.module.scss .slashMenu의 max-height(36rem)와 같다
const MENU_MAX_HEIGHT = 360;
const MENU_MIN_HEIGHT = 160;
// 아래 자리가 이보다 좁고 위가 더 넓을 때만 위로 띄운다 (블록 메뉴 menuPlace.js와 같다)
const PREFER_BELOW = 240;
// 화면 위에 남길 자리 (붙어 다니는 도구 막대). 아래는 블록 메뉴와 같이 화면 아래에 붙은 줄(stickyBottom) + 이만큼
const TOP_SPACE = 80;
const BOTTOM_SPACE = 8;

/**
 * 슬래시(/) 메뉴: 줄 처음이나 공백 뒤에 "/"를 치면 넣을 블록을 고른다.
 * ↑↓로 고르고 Enter·Tab으로 넣는다. Esc로 닫는다. "/제목"처럼 이어 치면 거른다.
 */
const SlashMenu = ({ editor, surfaceRef, items, context }) => {
  const menu = useEditorState({
    editor,
    selector: ({ editor: current }) => (current ? slashMenuKey.getState(current.state) : null),
  });
  const [activeIndex, setActiveIndex] = useState(0);
  // 화면 읽기 프로그램: 포커스는 편집기에 둔 채 지금 고른 항목을 알린다 (aria-activedescendant)
  const listId = `wenote-slash-${useId().replace(/:/g, "")}`;
  const activeIndexRef = useRef(0);
  const listRef = useRef(null);
  const isOpen = Boolean(menu?.active);
  // 이 자리에 넣을 수 없는 블록은 숨긴다 (표 칸 안의 목록·제목, 목록 첫 줄의 인용 등, blockCatalog.js usableBlockItems)
  const filtered = useMemo(
    () => (isOpen ? usableBlockItems(editor, filterBlockItems(items, menu.query), { from: menu.from, to: menu.to }) : []),
    [isOpen, menu?.query, menu?.from, menu?.to, items, editor]
  );

  const selectIndex = (index) => {
    activeIndexRef.current = index;
    setActiveIndex(index);
  };

  useEffect(() => selectIndex(0), [menu?.query, menu?.from]);

  const run = useCallback(
    (item) => {
      const current = slashMenuKey.getState(editor.state);
      if (!current?.active) return;
      const range = { from: current.from, to: current.to };
      // 넣을 수 없게 된 블록이면(메뉴를 연 뒤 문서가 바뀜) "/검색어"만 지우고 끝나지 않게 아무것도 하지 않는다
      if (!usableBlockItems(editor, [item], range).length) return;
      const chain = editor.chain().focus().deleteRange(range);
      item.insert(chain, context).run();
    },
    [editor, context]
  );

  // ↑↓로 고르고 Enter·Tab으로 넣는다. 처리했으면 true
  const handleKey = (key) => {
    if (!filtered.length) return false;
    if (key === "ArrowDown" || key === "ArrowUp") {
      const step = key === "ArrowDown" ? 1 : -1;
      selectIndex((activeIndexRef.current + step + filtered.length) % filtered.length);
      return true;
    }
    if (key === "Enter" || key === "Tab") {
      run(filtered[activeIndexRef.current]);
      return true;
    }
    return false;
  };
  const handleKeyRef = useRef(handleKey);
  handleKeyRef.current = handleKey;

  useEffect(() => {
    if (!editor) return undefined;
    const storage = editor.storage.slashCommand;
    storage.onKeyDown = (event) => handleKeyRef.current(event.key);
    return () => {
      storage.onKeyDown = null;
    };
  }, [editor]);

  // 띄어 쓴 검색어("/링크 버튼")는 맞는 블록이 있을 때만 메뉴를 열어 둔다 (slashCommand.js)
  useEffect(() => {
    if (!editor) return undefined;
    const storage = editor.storage.slashCommand;
    storage.hasMatch = (query) => filterBlockItems(items, query).length > 0;
    return () => {
      storage.hasMatch = null;
    };
  }, [editor, items]);

  // "/하위"처럼 한글을 치다 바로 ↓·Enter를 누르면 그 키는 입력기가 조합을 끝내는 데 쓰고 ProseMirror도 넘겨주지 않는다.
  // 그 키를 받아 두었다가 조합이 끝나고 메뉴가 새 글자로 걸러진 뒤에 처리한다 (마우스로 고를 필요 없게)
  useEffect(() => {
    const dom = editor?.view?.dom;
    if (!dom || !isOpen) return undefined;
    const storage = editor.storage.slashCommand;
    let timer = null;
    const onKeyDown = (event) => {
      if (!event.isComposing && event.keyCode !== 229) return;
      // Windows 입력기는 키 이름 대신 "Process"를 주므로 자리(code)로 읽는다
      const key = event.key === "Process" ? event.code.replace("NumpadEnter", "Enter") : event.key;
      if (["ArrowDown", "ArrowUp", "Enter", "Tab"].includes(key)) storage.pendingKey = key;
    };
    const onCompositionEnd = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const key = storage.pendingKey;
        storage.pendingKey = null;
        if (key && slashMenuKey.getState(editor.state)?.active) handleKeyRef.current(key);
        // ProseMirror는 조합이 끝나고 20ms 뒤에 문서를 맞춘다. 그 뒤 메뉴가 다시 그려진 다음에 처리한다
      }, 80);
    };
    dom.addEventListener("keydown", onKeyDown, true);
    dom.addEventListener("compositionend", onCompositionEnd);
    return () => {
      clearTimeout(timer);
      storage.pendingKey = null;
      dom.removeEventListener("keydown", onKeyDown, true);
      dom.removeEventListener("compositionend", onCompositionEnd);
    };
  }, [editor, isOpen]);

  useEffect(() => {
    const dom = editor?.view?.dom;
    if (!dom) return undefined;
    if (!isOpen) return undefined;
    dom.setAttribute("aria-controls", listId);
    dom.setAttribute("aria-expanded", "true");
    if (filtered.length) dom.setAttribute("aria-activedescendant", `${listId}-${activeIndex}`);
    else dom.removeAttribute("aria-activedescendant");
    return () => {
      dom.removeAttribute("aria-controls");
      dom.removeAttribute("aria-expanded");
      dom.removeAttribute("aria-activedescendant");
    };
  }, [editor, isOpen, listId, activeIndex, filtered.length]);

  // 메뉴 안에서만 굴린다 (scrollIntoView는 문서 전체까지 굴린다)
  useEffect(() => {
    const list = listRef.current;
    const option = list?.querySelector(`[data-index="${activeIndex}"]`);
    if (!option) return;
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight;
  }, [activeIndex]);

  if (!isOpen || !surfaceRef.current) return null;

  // 슬래시 바로 아래에 띄우고, 화면 아래가 아주 모자라고 위가 더 넓을 때만 위로 띄운다. 높이는 남은 자리에 맞춘다.
  // 위 끝은 붙어 따라오는 서식 도구 줄 아래까지만 쓴다: 고정값(80px)으로 재면 도구 줄이 더 긴 위룸에서
  // 위로 띄운 메뉴의 윗줄(AI 쓰기·본문)이 도구 줄 밑에 가려졌다 (10/28 회의 캡처).
  const coords = editor.view.coordsAtPos(menu.from);
  const surface = surfaceRef.current.getBoundingClientRect();
  const below = visibleBottom() - BOTTOM_SPACE - stickyBottom(surfaceRef.current) - coords.bottom - 6;
  const above = coords.top - Math.max(TOP_SPACE, stickyTop(surfaceRef.current) + 8) - 6;
  const placeAbove = below < PREFER_BELOW && above > below;
  // 휴대폰에서 줄 오른쪽 끝의 '/'는 메뉴(30rem)가 화면 밖으로 나갔다 → 화면 안쪽으로 당긴다
  const menuWidth = Math.min(300, window.innerWidth - 16);
  const position = {
    left: Math.max(8, Math.min(coords.left, document.documentElement.clientWidth - 8 - menuWidth)) - surface.left,
    top: placeAbove ? coords.top - surface.top - 6 : coords.bottom - surface.top + 6,
    maxHeight: Math.max(Math.min(MENU_MIN_HEIGHT, Math.max(above, below)), Math.min(MENU_MAX_HEIGHT, placeAbove ? above : below)),
  };

  return (
    <div
      ref={listRef}
      className={classNames(styles.popover, styles.slashMenu, { [styles.above]: placeAbove })}
      style={position}
      role="listbox"
      id={listId}
      aria-label="넣을 블록"
      onMouseDown={(event) => event.preventDefault()}
    >
      {filtered.length === 0 ? (
        <p className={styles.empty}>맞는 블록이 없어요</p>
      ) : (
        filtered.map((item, index) => [
          // 따로 묶은 블록(웹 공개용 블록) 앞에 칸 이름을 단다
          item.group && item.group !== filtered[index - 1]?.group && (
            <p key={`group-${item.group}`} className={styles.menuGroup} role="presentation">
              {BLOCK_GROUP_LABELS[item.group] || item.group}
            </p>
          ),
          <button
            key={item.key}
            type="button"
            role="option"
            id={`${listId}-${index}`}
            aria-selected={index === activeIndex}
            data-index={index}
            className={classNames(styles.menuItem, { [styles.menuItemActive]: index === activeIndex })}
            onMouseEnter={() => selectIndex(index)}
            onClick={() => run(item)}
          >
            <span className={styles.menuIcon} aria-hidden="true">
              <IconOrText value={item.icon} />
            </span>
            <span className={styles.menuLabel}>{item.label}</span>
            {/* 문법(#, ```)은 코드 글꼴, 한글 설명은 본문 글꼴 (코드 글꼴이면 한글이 띄엄띄엄 보인다) */}
            <span className={classNames(styles.menuHint, { [styles.menuHintText]: /[가-힣]/.test(item.hint) })}>{item.hint}</span>
          </button>,
        ])
      )}
    </div>
  );
};

export default SlashMenu;
