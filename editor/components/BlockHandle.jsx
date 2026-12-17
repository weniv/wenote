"use client";

import { useEffect, useRef, useState } from "react";
import classNames from "classnames";
import styles from "./EditorOverlays.module.scss";
import { IconOrText } from "./EditorIcon";
import { beginBlockDrag, itemAt } from "./blockDrag";
import { deleteRows, rowsBetween, selectedRows, setBlockSelection } from "../lib/blockSelection";
import { placeMenu, watchOutsideScroll } from "./menuPlace";
import { isRemoteChange, mapNodeThroughEvent } from "../lib/remoteChanges";
import { turnBlockInto } from "../lib/blockCatalog";
import { pageLinkHrefOf, setPageLinkText } from "../lib/pageLinks";
import { BLOCK_DUPLICATE_META, duplicateContent } from "../lib/blockKeys";
import { blockKeyOf, blockLabelOf } from "../lib/blockLinks";
import { columnsAround } from "../lib/blockMove";

const HANDLE_SIZE = 24;
// 블록 메뉴 옆 단축키 (blockKeys.js)
const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "");
const KEY_HINTS = IS_MAC
  ? { up: "⌘⇧↑", down: "⌘⇧↓", duplicate: "⌘D" }
  : { up: "Ctrl+Shift+↑", down: "Ctrl+Shift+↓", duplicate: "Ctrl+D" };
// 핸들과 블록 사이 간격 (본문 왼쪽 여백 6.4rem 안에 들어간다)
const HANDLE_GAP = 14;
const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta"]);

const DragDots = () => (
  <svg width="10" height="16" viewBox="0 0 10 16" aria-hidden="true">
    {[2, 8, 14].flatMap((cy) => [2, 8].map((cx) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="1.5" fill="currentColor" />))}
  </svg>
);

// 이 노드 안의 블록은 각각 핸들을 받는다 (콜아웃·박스 안 문단, 인용 안 문단). 목록은 항목 단위로 받는다.
const BLOCK_PARENTS = new Set(["doc", "directiveContainer", "blockquote", "subpageCards"]);
const ITEM_TYPES = new Set(["listItem", "taskItem"]);

/** 문서 위치에서 핸들을 달 가장 안쪽 블록의 시작 위치를 찾는다 */
const handlePosFrom = (doc, pos, inside) => {
  if (inside >= 0) {
    const atom = doc.nodeAt(inside);
    if (atom?.isAtom && atom.isBlock) return inside;
  }
  const $pos = doc.resolve(pos);
  // 목차처럼 내용이 있어도 통째로 다루는 블록은 안쪽 목록 항목보다 먼저 찾는다.
  for (let depth = 1; depth <= $pos.depth; depth += 1) {
    if ($pos.node(depth).isAtom && $pos.node(depth).isBlock) return $pos.before(depth);
  }
  for (let depth = $pos.depth; depth >= 1; depth -= 1) {
    const node = $pos.node(depth);
    if (ITEM_TYPES.has(node.type.name)) return $pos.before(depth);
    if (node.isBlock && BLOCK_PARENTS.has($pos.node(depth - 1).type.name)) return $pos.before(depth);
  }
  return null;
};

/** 마우스 위치에 있는 블록을 찾는다. 왼쪽 여백(핸들 자리)에 있어도 그 높이의 블록을 고른다. */
const findBlockAt = (view, clientX, clientY) => {
  const prose = view.dom.getBoundingClientRect();
  const style = window.getComputedStyle(view.dom);
  const left = prose.left + (parseFloat(style.paddingLeft) || 0) + 2;
  const right = prose.right - (parseFloat(style.paddingRight) || 0) - 2;
  const hit = view.posAtCoords({ left: Math.min(Math.max(clientX, left), right), top: clientY });
  if (!hit) return null;
  const found = handlePosFrom(view.state.doc, hit.pos, hit.inside);
  if (found === null) return null;
  // 체크 상자·글머리 자리에서는 목록 위치가 잡힌다. 목록 전체가 아니라 그 높이의 항목을 고른다.
  const pos = itemAt(view, found, clientY);
  const dom = view.nodeDOM(pos);
  if (!(dom instanceof HTMLElement)) return null;
  return { pos, dom, rect: dom.getBoundingClientRect() };
};

let measureContext = null;
const textWidth = (text, font) => {
  measureContext ||= document.createElement("canvas").getContext("2d");
  measureContext.font = font;
  return measureContext.measureText(text).width;
};

const ALPHA = "abcdefghijklmnopqrstuvwxyz";
const alphaCounter = (n) => {
  let text = "";
  for (let rest = n; rest > 0; rest = Math.floor((rest - 1) / 26)) text = ALPHA[(rest - 1) % 26] + text;
  return text;
};

/**
 * 목록 항목의 기호(글머리·번호·체크 상자)가 시작하는 왼쪽 끝.
 * 핸들을 목록 상자 끝이 아니라 기호 바로 앞에 붙여 문단과 같은 간격으로 보이게 한다.
 * 번호는 항목마다 잰다. 가장 긴 번호에 맞추면 10번이 넘는 목록에서 1~9번 핸들이 다시 멀어진다.
 */
const markerLeft = (item) => {
  const box = item.querySelector(":scope > label");
  if (box) return box.getBoundingClientRect().left;
  const list = item.parentElement;
  const style = window.getComputedStyle(item);
  const itemLeft = item.getBoundingClientRect().left;
  if (style.listStyleType === "none" || style.listStylePosition !== "outside") return list?.getBoundingClientRect().left ?? itemLeft;
  let marker = "• ";
  if (list?.tagName === "OL") {
    const number = Number(list.getAttribute("start") || 1) + [...list.children].indexOf(item);
    marker = `${style.listStyleType === "lower-alpha" ? alphaCounter(number) : number}. `;
  }
  // 계산된 style.font 줄임 속성은 빈 문자열일 때가 있어 낱낱의 속성으로 만든다
  return itemLeft - textWidth(marker, `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`);
};

const CONTAINER_TYPES = new Set(["blockquote", "directiveContainer", "subpageCards"]);

/**
 * 블록을 감싼 가장 바깥 인용·상자의 왼쪽 끝 (없으면 Infinity).
 * 단 나누기 안이면 블록이 든 단부터 본다. 바깥 단 나누기 상자까지 보면 둘째·셋째 단 블록의 핸들이
 * 본문 왼쪽 끝(첫째 단 앞)에 떴다 (12/4 위룸).
 */
const containerLeft = (view, pos) => {
  const $pos = view.state.doc.resolve(pos);
  const column = columnsAround(view.state.doc, pos).at(-1)?.column;
  const from = column === undefined ? 1 : view.state.doc.resolve(column).depth + 1;
  for (let depth = from; depth <= $pos.depth; depth += 1) {
    if (!CONTAINER_TYPES.has($pos.node(depth).type.name)) continue;
    const dom = view.nodeDOM($pos.before(depth));
    if (dom instanceof HTMLElement) return dom.getBoundingClientRect().left;
  }
  return Infinity;
};

/** 핸들 줄의 왼쪽 끝(화면 x). 목록 항목은 기호 앞, 인용·상자·단 안 블록은 그 테두리 바깥에 둔다 */
const handleLeftFor = (view, pos, dom, rect, readOnly) => {
  const node = view.state.doc.nodeAt(pos);
  const anchor = Math.min(ITEM_TYPES.has(node?.type.name) ? markerLeft(dom) : rect.left, containerLeft(view, pos));
  return anchor - HANDLE_SIZE * (readOnly ? 1 : 2) - HANDLE_GAP;
};

/** 블록 첫 줄 가운데에 핸들을 맞춘다 */
const handleTopFor = (dom, rect) => {
  const style = window.getComputedStyle(dom);
  const lineHeight = parseFloat(style.lineHeight) || parseFloat(style.fontSize) * 1.6 || HANDLE_SIZE;
  const paddingTop = parseFloat(style.paddingTop) || 0;
  return rect.top + paddingTop + Math.min(lineHeight, rect.height) / 2 - HANDLE_SIZE / 2;
};

/**
 * 블록 핸들: 블록에 마우스를 올리면 왼쪽에 + 와 ⋮⋮ 가 나온다.
 * + 는 아래에 새 줄을 만들고 슬래시 메뉴를 연다. ⋮⋮ 는 끌어서 옮기거나, 눌러서 블록 메뉴(바꾸기·이동·복제·삭제)를 연다.
 *
 * blockLinks(쓰는 곳이 줄 때만, 위룸): 블록 메뉴에 '링크 복사'·'즐겨찾기에 넣기'를 더한다 (lib/blockLinks.js 이름표).
 *   { copy(key, label), isFavorite?(key) → boolean, toggleFavorite?(key, label, on) }
 * readOnly: 보기만 하는 문서. + 와 끌기 없이 ⋮⋮ 를 누르면 링크 메뉴만 연다 (blockLinks가 있을 때만 그린다)
 */
const BlockHandle = ({ editor, surfaceRef, items, copyOnAlt = false, blockLinks = null, readOnly = false }) => {
  const [block, setBlock] = useState(null);
  const [menuOpen, setMenuOpen] = useState(false);
  // 문서 링크 블록 '이름 바꾸기' 입력 (null이면 메뉴 목록)
  const [rename, setRename] = useState(null);
  const menuOpenRef = useRef(false);
  menuOpenRef.current = menuOpen;
  const blockRef = useRef(null);
  blockRef.current = block;
  // 끄는 동안에는 핸들을 숨기고 마우스를 따라 핸들을 옮기지 않는다
  const draggingRef = useRef(false);
  const readOnlyRef = useRef(readOnly);
  readOnlyRef.current = readOnly;

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || !editor) return undefined;
    let frame = 0;
    const onMove = (event) => {
      if (menuOpenRef.current || draggingRef.current || event.target.closest?.(`.${styles.handleBar}, .${styles.popover}`)) return;
      const { clientX, clientY } = event;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const found = findBlockAt(editor.view, clientX, clientY);
        // 핸들 쪽(블록 왼쪽)으로 옮겨 가는 동안 그 자리에서 잡히는 것이 지금 블록을 감싼 상자뿐이면 지금 블록을 지킨다.
        // 콜아웃·박스 안 블록에서 왼쪽으로 가면 상자 여백(아이콘 자리)에서 상자 전체가 잡혀 핸들이 상자 첫 줄로 튀어
        // 잡을 수 없었다 (11/13 위룸 검토). 옆 단·옆 그림·하위 목록 항목처럼 다른 블록이 잡히면 그리로 옮긴다.
        const current = blockRef.current;
        if (current?.dom.isConnected && current.pos < editor.state.doc.content.size) {
          const rect = current.dom.getBoundingClientRect();
          const outer = found && editor.state.doc.nodeAt(found.pos);
          const wraps = !found || (outer && found.pos < current.pos && current.pos < found.pos + outer.nodeSize);
          // 둘째 단 블록의 핸들은 첫째 단 위에 걸친다. 핸들로 가는 길(핸들 왼쪽 끝 ~ 블록 왼쪽)에서는 옆 단 블록이 잡혀도 지금 블록을 지킨다
          const onWay = clientX < rect.left && clientX >= handleLeftFor(editor.view, current.pos, current.dom, rect, readOnlyRef.current) - 4;
          if ((wraps || onWay) && clientX < rect.left && clientY >= rect.top && clientY < rect.bottom) {
            if (rect.top !== current.rect.top || rect.left !== current.rect.left) setBlock({ ...current, rect });
            return;
          }
        }
        setBlock(found);
      });
    };
    const onLeave = () => {
      if (!menuOpenRef.current) setBlock(null);
    };
    // 글을 쓰는 동안에는 핸들을 숨긴다. Shift 등 보조 키만 누른 것은 아니다 (Shift+누르기로 넓히기)
    const onKeyDown = (event) => {
      if (!menuOpenRef.current && !MODIFIER_KEYS.has(event.key)) setBlock(null);
    };
    // 되돌리기·원문 전환 등으로 문서가 바뀌면 저장해 둔 위치와 DOM은 더 이상 유효하지 않다.
    // 함께 쓰는 사람이 고친 것이면 위치를 옮겨 핸들·메뉴를 그대로 둔다 (남이 한 글자 칠 때마다 메뉴가 닫혔다). 그 블록이 지워졌으면 닫는다
    const onTransaction = (event) => {
      const { transaction } = event;
      if (!transaction.docChanged) return;
      const current = blockRef.current;
      if (current && isRemoteChange(transaction)) {
        const pos = mapNodeThroughEvent(event, current.pos);
        const dom = pos === null ? null : editor.view.nodeDOM(pos);
        if (dom instanceof HTMLElement) {
          setBlock({ pos, dom, rect: dom.getBoundingClientRect() });
          return;
        }
      }
      cancelAnimationFrame(frame);
      setBlock(null);
      setMenuOpen(false);
    };
    editor.on("transaction", onTransaction);
    surface.addEventListener("mousemove", onMove);
    surface.addEventListener("mouseleave", onLeave);
    surface.addEventListener("keydown", onKeyDown);
    return () => {
      cancelAnimationFrame(frame);
      editor.off("transaction", onTransaction);
      surface.removeEventListener("mousemove", onMove);
      surface.removeEventListener("mouseleave", onLeave);
      surface.removeEventListener("keydown", onKeyDown);
    };
  }, [editor, surfaceRef]);

  useEffect(() => {
    if (!menuOpen) setRename(null);
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const close = (event) => {
      if (!event.target.closest?.(`.${styles.blockMenu}, .${styles.handleBar}`)) setMenuOpen(false);
    };
    // Esc는 메뉴만 닫고 고른 블록은 둔다 (한 번 더 누르면 본문이 받아 고른 것을 푼다)
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.stopPropagation();
      setMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey, true);
    // 바깥이 스크롤되면 닫는다 (메뉴가 본문과 함께 서식 도구 줄 밑으로 들어가 눌리지 않았다). 고른 블록은 둬서 Delete는 된다
    const stopWatching = watchOutsideScroll((target) => Boolean(target.closest(`.${styles.blockMenu}`)), () => setMenuOpen(false));
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey, true);
      stopWatching();
    };
  }, [menuOpen]);

  if (
    !block ||
    !surfaceRef.current ||
    block.pos >= editor.state.doc.content.size ||
    !editor.state.doc.nodeAt(block.pos)
  ) return null;
  const node = editor.state.doc.nodeAt(block.pos);
  const surface = surfaceRef.current.getBoundingClientRect();
  const top = handleTopFor(block.dom, block.rect) - surface.top;
  // 목록 항목은 번호·글머리 기호가 항목 밖(목록 왼쪽 여백)에 그려지므로 그 기호의 왼쪽 끝을 기준으로 둔다.
  // 인용·상자 안 블록은 인용 막대·상자 테두리를 덮지 않게 그 바깥에 둔다. 보기만 하는 문서는 ⋮⋮ 하나만 그린다
  const left = Math.max(0, handleLeftFor(editor.view, block.pos, block.dom, block.rect, readOnly) - surface.left);
  const end = block.pos + node.nodeSize;

  const closeMenu = () => {
    setMenuOpen(false);
    setBlock(null);
  };

  const addBelow = () => {
    // 빈 문단이면 그 자리에서, 아니면 아래에 새 줄을 만들고 "/"를 넣어 슬래시 메뉴를 연다. 목록 항목이면 새 항목을 만든다.
    const slashParagraph = { type: "paragraph", content: [{ type: "text", text: "/" }] };
    // 하위 페이지 카드 묶음 안의 페이지 블록이면 묶음 아래에 (묶음에는 페이지 블록만 둔다)
    const $block = editor.state.doc.resolve(block.pos);
    if ($block.parent.type.name === "subpageCards") {
      const after = $block.after();
      editor.chain().insertContentAt(after, slashParagraph).setTextSelection(after + 2).focus().run();
    } else if (node.type.name === "paragraph" && node.content.size === 0) {
      editor.chain().focus().insertContentAt(block.pos + 1, "/").run();
    } else if (ITEM_TYPES.has(node.type.name)) {
      const item = { type: node.type.name, content: [slashParagraph] };
      editor.chain().insertContentAt(end, item).setTextSelection(end + 3).focus().run();
    } else {
      editor.chain().insertContentAt(end, slashParagraph).setTextSelection(end + 2).focus().run();
    }
    setBlock(null);
  };

  // 누른 채 끌면 옮기고(blockDrag.js), 움직이지 않고 떼면 블록 메뉴를 연다
  const onHandleMouseDown = (event) => {
    if (event.button !== 0) return;
    // 보기만 하는 문서: 옮기거나 고르지 않고 링크 메뉴만 연다
    if (readOnly || !editor.isEditable) {
      if (!blockLinks) return;
      event.preventDefault();
      setMenuOpen((value) => !value);
      return;
    }
    event.preventDefault();
    beginBlockDrag({
      editor,
      surface: surfaceRef.current,
      pos: block.pos,
      event,
      // 고른 블록 중 하나의 핸들을 끌면 고른 블록을 모두 옮긴다
      selected: selectedRows(editor.state),
      // Alt를 누른 채 놓으면 복제 (위룸, blockDrag.js)
      copyOnAlt,
      onStart: () => {
        draggingRef.current = true;
        setMenuOpen(false);
        setBlock(null);
      },
      onEnd: () => {
        draggingRef.current = false;
      },
      onClick: () => {
        // 누른 블록을 고른다 (Delete·Backspace로 지우기, Ctrl+C로 복사). Shift를 누르고 누르면 고른 블록부터 여기까지.
        const current = selectedRows(editor.state);
        const rows = event.shiftKey && current ? rowsBetween(editor.state.doc, current[0], block.pos) : [block.pos];
        editor.view.dispatch(setBlockSelection(editor.state.tr, rows));
        editor.view.focus();
        setMenuOpen((value) => !(value && !event.shiftKey));
      },
    });
  };

  // 블록 첫 글 줄만 바꾼다 (blockCatalog.js turnBlockInto). 바꿀 수 없는 모양이어도 메뉴는 닫는다
  const turnInto = (item) => {
    try {
      turnBlockInto(editor, block.pos, item);
    } finally {
      closeMenu();
    }
  };

  // 같은 상위 블록 안의 형제 블록 (옮기기·삭제 기준)
  const $block = editor.state.doc.resolve(block.pos);
  const parent = $block.parent;
  const siblings = [];
  parent.forEach((child, offset) => siblings.push({ node: child, pos: $block.start() + offset }));
  const index = siblings.findIndex((entry) => entry.pos === block.pos);

  const move = (direction) => {
    const target = siblings[index + direction];
    if (!target) return;
    const tr = editor.state.tr.delete(block.pos, end);
    const insertAt = direction < 0 ? target.pos : block.pos + target.node.nodeSize;
    tr.insert(insertAt, node);
    editor.view.dispatch(tr.scrollIntoView());
    closeMenu();
  };

  // 복제본에는 메모가 따라가지 않는다 (메모 하나가 두 곳에 붙지 않게). 하위까지 새 객체로 (Ctrl+D와 같음, blockKeys.js duplicateContent)
  const duplicate = () => {
    editor.view.dispatch(editor.state.tr.insert(end, duplicateContent(node)).setMeta(BLOCK_DUPLICATE_META, true));
    closeMenu();
  };

  // 블록 링크 (위룸): 이름표는 누를 때 지금 문서로 만든다 (함께 쓰는 사람이 위에 블록을 더해도 맞게)
  const linkTarget = () => {
    const key = blockKeyOf(editor.state.doc, block.pos);
    return key ? { key, label: blockLabelOf(node) } : null;
  };
  const copyLink = () => {
    const target = linkTarget();
    if (target) blockLinks.copy(target.key, target.label);
    closeMenu();
  };
  // 이름표는 문서 전체를 훑어 만드므로 메뉴를 열었을 때만 만든다
  const favoriteKey = menuOpen && blockLinks?.toggleFavorite ? blockKeyOf(editor.state.doc, block.pos) : null;
  const favorite = Boolean(favoriteKey && blockLinks.isFavorite?.(favoriteKey));
  const flipFavorite = () => {
    const target = linkTarget();
    if (target) blockLinks.toggleFavorite(target.key, target.label, !favorite);
    closeMenu();
  };

  const remove = () => {
    // 여러 블록을 골라 둔 채 그 중 하나의 메뉴에서 지우면 고른 블록을 모두 지운다
    const rows = selectedRows(editor.state);
    if (rows && rows.length > 1 && rows.includes(block.pos)) {
      const tr = deleteRows(editor.state, rows);
      if (tr) editor.view.dispatch(tr);
      closeMenu();
      return;
    }
    // 상자·목록의 마지막 하나를 지우면 빈 상자가 남으므로 상위 블록째 지운다
    const lastChild = parent.type.name !== "doc" && parent.childCount === 1;
    const from = lastChild ? $block.before() : block.pos;
    const to = lastChild ? $block.after() : end;
    editor.view.dispatch(editor.state.tr.delete(from, to));
    closeMenu();
  };

  // 잠근 문서 링크 블록(위룸 하위 페이지)은 이름을 여기서만 바꾼다 (pageLinks.js lock)
  const pageHref = editor.storage.pageLinks?.rename ? pageLinkHrefOf(editor, node) : null;
  const startRename = () => setRename({ value: node.textContent, error: "", busy: false });
  const submitRename = async (event) => {
    event.preventDefault();
    const title = rename.value.trim();
    if (!title) {
      setRename((current) => ({ ...current, error: "이름을 적어 주세요." }));
      return;
    }
    if (title === node.textContent) {
      closeMenu();
      return;
    }
    setRename((current) => ({ ...current, busy: true, error: "" }));
    try {
      const saved = await editor.storage.pageLinks.rename(pageHref, title);
      setPageLinkText(editor, pageHref, typeof saved === "string" && saved.trim() ? saved : title);
      closeMenu();
    } catch (error) {
      setRename((current) => current && { ...current, busy: false, error: error?.message || "이름을 바꾸지 못했어요." });
    }
  };

  const canTurnInto = !node.isAtom && node.type.name !== "table" && !pageHref;
  const turnIntoItems = items.filter((item) => item.turnInto);

  // 메뉴는 되도록 핸들 아래에 띄우고, 높이는 화면에 남은 자리에 맞춘다. 아래가 아주 좁을 때만 위로 띄우되
  // 붙어 따라오는 서식 도구 줄 아래까지만 쓴다 (menuPlace.js: 확대 화면·위룸에서 '삭제'가 가려져 눌리지 않던 것)
  const rem = parseFloat(window.getComputedStyle(document.documentElement).fontSize) || 10;
  const handleTop = surface.top + top;
  const place = placeMenu(surfaceRef.current, handleTop - 4, handleTop + HANDLE_SIZE + 4, 36 * rem);
  const menuAbove = place.above;
  const menuStyle = { top: place.top, left, maxHeight: place.maxHeight, boxSizing: "border-box" };

  return (
    <>
      <div className={styles.handleBar} style={{ top, left }}>
        {!readOnly && (
          <button type="button" className={styles.handleButton} onClick={addBelow} title="아래에 블록 추가" aria-label="아래에 블록 추가">
            +
          </button>
        )}
        <button
          type="button"
          className={classNames(styles.handleButton, styles.dragHandle)}
          onMouseDown={onHandleMouseDown}
          onKeyDown={(event) => (event.key === "Enter" || event.key === " ") && (event.preventDefault(), setMenuOpen((value) => !value))}
          title={readOnly ? "눌러서 링크 복사·즐겨찾기" : `끌어서 옮기기${copyOnAlt ? (IS_MAC ? " · Option+끌기로 복제" : " · Alt+끌기로 복제") : ""} · 눌러서 고르고 메뉴 열기 (Delete로 지우기, Shift+누르기로 여러 블록)`}
          aria-label="블록 메뉴"
          aria-expanded={menuOpen}
        >
          <DragDots />
        </button>
      </div>
      {menuOpen && (
        // 자주 쓰는 삭제·복제·옮기기를 위에 두고 블록 바꾸기는 그 아래에 둔다
        rename ? (
          <form className={classNames(styles.popover, styles.blockMenu, styles.renameForm, { [styles.above]: menuAbove })} style={menuStyle} onSubmit={submitRename}>
            <label className={styles.menuGroup} htmlFor="block-rename-input">
              페이지 이름
            </label>
            <input
              id="block-rename-input"
              className={styles.renameInput}
              value={rename.value}
              maxLength={200}
              autoFocus
              disabled={rename.busy}
              onFocus={(event) => event.target.select()}
              onChange={(event) => setRename((current) => ({ ...current, value: event.target.value.replace(/\n/g, ""), error: "" }))}
            />
            {rename.error && (
              <p className={styles.renameError} role="alert">
                {rename.error}
              </p>
            )}
            <div className={styles.memoActions}>
              <button type="button" className={styles.memoCancel} onClick={() => setRename(null)}>
                취소
              </button>
              <button type="submit" className={styles.inlineSubmit} disabled={rename.busy || !rename.value.trim()}>
                바꾸기
              </button>
            </div>
          </form>
        ) : (
        <div className={classNames(styles.popover, styles.blockMenu, { [styles.above]: menuAbove })} style={menuStyle} role="menu">
          {readOnly ? null : pageHref && (
            <button type="button" role="menuitem" className={styles.menuItem} onClick={startRename}>
              <span className={styles.menuIcon} aria-hidden="true">
                <IconOrText value="hero:pencil-square" />
              </span>
              <span className={styles.menuLabel}>이름 바꾸기</span>
            </button>
          )}
          {readOnly ? (
            <>
          {blockLinks && (
            <button type="button" role="menuitem" className={styles.menuItem} onClick={copyLink}>
              <span className={styles.menuIcon} aria-hidden="true">
                <IconOrText value="hero:link" />
              </span>
              <span className={styles.menuLabel}>링크 복사</span>
            </button>
          )}
          {favoriteKey && (
            <button type="button" role="menuitem" className={styles.menuItem} onClick={flipFavorite} aria-pressed={favorite}>
              <span className={styles.menuIcon} aria-hidden="true">
                <IconOrText value="hero:star" />
              </span>
              <span className={styles.menuLabel}>{favorite ? "즐겨찾기에서 빼기" : "즐겨찾기에 넣기"}</span>
            </button>
          )}
            </>
          ) : (
          <>
          <button type="button" role="menuitem" className={classNames(styles.menuItem, styles.danger)} onClick={remove}>
            <span className={styles.menuIcon} aria-hidden="true">
              <IconOrText value="hero:trash" />
            </span>
            <span className={styles.menuLabel}>삭제</span>
            <span className={styles.menuHint}>Del</span>
          </button>
          <button type="button" role="menuitem" className={styles.menuItem} onClick={duplicate}>
            <span className={styles.menuIcon} aria-hidden="true">
              <IconOrText value="hero:square-2-stack" />
            </span>
            <span className={styles.menuLabel}>복제</span>
            <span className={styles.menuHint}>{KEY_HINTS.duplicate}</span>
          </button>
          {blockLinks && (
            <button type="button" role="menuitem" className={styles.menuItem} onClick={copyLink}>
              <span className={styles.menuIcon} aria-hidden="true">
                <IconOrText value="hero:link" />
              </span>
              <span className={styles.menuLabel}>링크 복사</span>
            </button>
          )}
          {favoriteKey && (
            <button type="button" role="menuitem" className={styles.menuItem} onClick={flipFavorite} aria-pressed={favorite}>
              <span className={styles.menuIcon} aria-hidden="true">
                <IconOrText value="hero:star" />
              </span>
              <span className={styles.menuLabel}>{favorite ? "즐겨찾기에서 빼기" : "즐겨찾기에 넣기"}</span>
            </button>
          )}
          <button type="button" role="menuitem" className={styles.menuItem} onClick={() => move(-1)} disabled={index <= 0}>
            <span className={styles.menuIcon} aria-hidden="true">
              <IconOrText value="hero:arrow-up" />
            </span>
            <span className={styles.menuLabel}>위로 옮기기</span>
            <span className={styles.menuHint}>{KEY_HINTS.up}</span>
          </button>
          <button
            type="button"
            role="menuitem"
            className={styles.menuItem}
            onClick={() => move(1)}
            disabled={index < 0 || index >= siblings.length - 1}
          >
            <span className={styles.menuIcon} aria-hidden="true">
              <IconOrText value="hero:arrow-down" />
            </span>
            <span className={styles.menuLabel}>아래로 옮기기</span>
            <span className={styles.menuHint}>{KEY_HINTS.down}</span>
          </button>
          {canTurnInto && (
            <>
              <hr className={styles.menuDivider} />
              <p className={styles.menuGroup}>블록 바꾸기</p>
              {turnIntoItems.map((item) => (
                <button key={item.key} type="button" role="menuitem" className={styles.menuItem} onClick={() => turnInto(item)}>
                  <span className={styles.menuIcon} aria-hidden="true">
                    <IconOrText value={item.icon} />
                  </span>
                  <span className={styles.menuLabel}>{item.label}</span>
                </button>
              ))}
            </>
          )}
          </>
          )}
        </div>
        )
      )}
    </>
  );
};

export default BlockHandle;
