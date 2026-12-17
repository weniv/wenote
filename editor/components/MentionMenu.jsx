"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import classNames from "classnames";
import { useEditorState } from "@tiptap/react";
import { filterPeople, insertMention, mentionMenuKey } from "../lib/mentions";
import styles from "./EditorOverlays.module.scss";
import { stickyBottom, stickyTop, visibleBottom } from "./menuPlace";

const MENU_MAX_HEIGHT = 320;
const MENU_MIN_HEIGHT = 120;
const PREFER_BELOW = 200;
const TOP_SPACE = 80;
const BOTTOM_SPACE = 8;
// 한 번에 보여 줄 사람 수 (더 있으면 이어 쳐서 거른다)
const MAX_ROWS = 30;

/**
 * @ 멘션 메뉴: 줄 처음이나 공백 뒤에 "@"를 치면 사람을 고른다 (mentions.js).
 * ↑↓로 고르고 Enter·Tab으로 넣는다. Esc로 닫는다. "@이름"처럼 이어 치면 거른다.
 * @param {{ load: () => Promise<object[]>|object[], onMention?: (person: object) => void }} props.mentions
 *   load: 고를 수 있는 사람 [{ id, name, hint?, avatar?, keywords? }]. 메뉴를 처음 열 때 한 번 부르고, 실패하면 다음에 다시 부른다.
 *   onMention: 사람을 골라 넣은 뒤 (알림 보내기 등)
 */
const MentionMenu = ({ editor, surfaceRef, mentions }) => {
  const menu = useEditorState({
    editor,
    selector: ({ editor: current }) => (current ? mentionMenuKey.getState(current.state) : null),
  });
  const [people, setPeople] = useState(null);
  const [failed, setFailed] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const listId = `wenote-mention-${useId().replace(/:/g, "")}`;
  const activeIndexRef = useRef(0);
  const listRef = useRef(null);
  const loadingRef = useRef(false);
  const mentionsRef = useRef(mentions);
  mentionsRef.current = mentions;
  const isOpen = Boolean(menu?.active);
  const filtered = useMemo(() => (isOpen && people ? filterPeople(people, menu.query).slice(0, MAX_ROWS) : []), [isOpen, people, menu?.query]);

  // 처음 열 때 사람 목록을 받는다 (쓰는 곳이 바뀌면 다시)
  useEffect(() => {
    setPeople(null);
    setFailed(false);
  }, [mentions?.load]);
  useEffect(() => {
    if (!isOpen || people || loadingRef.current || !mentions?.load) return;
    loadingRef.current = true;
    setFailed(false);
    Promise.resolve()
      .then(() => mentions.load())
      .then((list) => setPeople(Array.isArray(list) ? list.filter((person) => person && person.id != null && person.name) : []))
      .catch(() => setFailed(true))
      .finally(() => {
        loadingRef.current = false;
      });
  }, [isOpen, people, mentions]);

  const selectIndex = (index) => {
    activeIndexRef.current = index;
    setActiveIndex(index);
  };

  useEffect(() => selectIndex(0), [menu?.query, menu?.from]);

  const run = useCallback(
    (person) => {
      const current = mentionMenuKey.getState(editor.state);
      if (!current?.active || !person) return;
      const tr = insertMention(editor.state, { from: current.from, to: current.to }, person);
      if (!tr) return;
      editor.view.dispatch(tr);
      editor.view.focus();
      mentionsRef.current?.onMention?.(person);
    },
    [editor]
  );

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
    const storage = editor.storage.mentionTrigger;
    if (!storage) return undefined;
    storage.enabled = Boolean(mentions?.load);
    storage.onKeyDown = (event) => handleKeyRef.current(event.key);
    return () => {
      storage.enabled = false;
      storage.onKeyDown = null;
    };
  }, [editor, mentions?.load]);

  // 띄어 쓴 검색어("@Justin Yoo")는 맞는 사람이 있을 때만 메뉴를 열어 둔다 (목록을 받기 전에는 열어 둔다)
  useEffect(() => {
    const storage = editor?.storage?.mentionTrigger;
    if (!storage) return undefined;
    storage.hasMatch = people ? (query) => filterPeople(people, query).length > 0 : null;
    return () => {
      storage.hasMatch = null;
    };
  }, [editor, people]);

  // 한글을 치다 바로 ↓·Enter를 누르면 입력기가 그 키를 먹는다 → 받아 두었다가 조합이 끝난 뒤 처리 (SlashMenu.jsx와 같다)
  useEffect(() => {
    const dom = editor?.view?.dom;
    if (!dom || !isOpen) return undefined;
    const storage = editor.storage.mentionTrigger;
    let timer = null;
    const onKeyDown = (event) => {
      if (!event.isComposing && event.keyCode !== 229) return;
      const key = event.key === "Process" ? event.code.replace("NumpadEnter", "Enter") : event.key;
      if (["ArrowDown", "ArrowUp", "Enter", "Tab"].includes(key)) storage.pendingKey = key;
    };
    const onCompositionEnd = () => {
      clearTimeout(timer);
      timer = setTimeout(() => {
        const key = storage.pendingKey;
        storage.pendingKey = null;
        if (key && mentionMenuKey.getState(editor.state)?.active) handleKeyRef.current(key);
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
    if (!dom || !isOpen) return undefined;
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

  useEffect(() => {
    const list = listRef.current;
    const option = list?.querySelector(`[data-index="${activeIndex}"]`);
    if (!option) return;
    if (option.offsetTop < list.scrollTop) list.scrollTop = option.offsetTop;
    else if (option.offsetTop + option.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = option.offsetTop + option.offsetHeight - list.clientHeight;
  }, [activeIndex]);

  if (!isOpen || !surfaceRef.current || !mentions?.load) return null;

  const coords = editor.view.coordsAtPos(menu.from);
  const surface = surfaceRef.current.getBoundingClientRect();
  const below = visibleBottom() - BOTTOM_SPACE - stickyBottom(surfaceRef.current) - coords.bottom - 6;
  const above = coords.top - Math.max(TOP_SPACE, stickyTop(surfaceRef.current) + 8) - 6;
  const placeAbove = below < PREFER_BELOW && above > below;
  const menuWidth = Math.min(260, window.innerWidth - 16);
  const position = {
    left: Math.max(8, Math.min(coords.left, document.documentElement.clientWidth - 8 - menuWidth)) - surface.left,
    top: placeAbove ? coords.top - surface.top - 6 : coords.bottom - surface.top + 6,
    maxHeight: Math.max(Math.min(MENU_MIN_HEIGHT, Math.max(above, below)), Math.min(MENU_MAX_HEIGHT, placeAbove ? above : below)),
  };

  let empty = null;
  if (failed) empty = "사람 목록을 불러오지 못했어요";
  else if (!people) empty = "불러오는 중…";
  else if (!filtered.length) empty = people.length ? "맞는 사람이 없어요" : "멘션할 수 있는 사람이 없어요";

  return (
    <div
      ref={listRef}
      className={classNames(styles.popover, styles.mentionMenu, { [styles.above]: placeAbove })}
      style={position}
      role="listbox"
      id={listId}
      aria-label="멘션할 사람"
      onMouseDown={(event) => event.preventDefault()}
    >
      <p className={styles.menuGroup} role="presentation">
        사람
      </p>
      {empty ? (
        <p className={styles.empty}>{empty}</p>
      ) : (
        filtered.map((person, index) => (
          <button
            key={person.id}
            type="button"
            role="option"
            id={`${listId}-${index}`}
            aria-selected={index === activeIndex}
            data-index={index}
            className={classNames(styles.menuItem, { [styles.menuItemActive]: index === activeIndex })}
            onMouseEnter={() => selectIndex(index)}
            onClick={() => run(person)}
          >
            <span className={styles.mentionAvatar} aria-hidden="true">
              {person.avatar ? <img src={person.avatar} alt="" /> : String(person.name).trim().charAt(0)}
            </span>
            <span className={styles.mentionName}>{person.name}</span>
            {person.hint && <span className={classNames(styles.menuHint, styles.menuHintText)}>{person.hint}</span>}
          </button>
        ))
      )}
    </div>
  );
};

export default MentionMenu;
