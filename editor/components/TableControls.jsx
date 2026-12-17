"use client";

import { useEffect, useRef, useState } from "react";
import classNames from "classnames";
import { CellSelection, TableMap } from "@tiptap/pm/tables";
import { columnAlignOf, isPlainTable, moveTableLine, setColumnAlign, targetIndexForGap } from "../lib/tableReorder";
import { IconOrText } from "./EditorIcon";
import { placeMenu, watchOutsideScroll } from "./menuPlace";
import { isRemoteChange, mapNodeThroughEvent } from "../lib/remoteChanges";
import styles from "./EditorOverlays.module.scss";

// 표 테두리에서 핸들·+ 단추를 띄울 때 표 밖으로 마우스가 나가도 유지하는 범위(px). + 단추(4px 띄움 + 22px)가 이 안에 든다
const KEEP_MARGIN = 28;
// 핸들을 이만큼 움직이면 누르기가 아니라 끌기로 본다(px)
const DRAG_THRESHOLD = 4;
// 표 메뉴가 다 보일 때의 높이(px). 화면에 이만큼 자리가 없으면 남은 자리에 맞추고 안에서 스크롤한다 (menuPlace.js)
const MENU_FIT_HEIGHT = 320;

/** 끌고 있는 마우스 위치가 어느 틈(그 번호의 행·열 앞)인지. 칸 가운데를 넘으면 다음 틈이다. */
const gapAt = (tableEl, type, x, y) => {
  const rows = [...tableEl.rows];
  const lines = type === "row" ? rows : [...(rows[0]?.cells || [])];
  return lines.filter((line) => {
    const rect = line.getBoundingClientRect();
    return type === "row" ? rect.top + rect.height / 2 < y : rect.left + rect.width / 2 < x;
  }).length;
};

/** 마우스 아래 칸이 속한 표와 행·열 번호 */
const locateCell = (view, target) => {
  const cell = target?.closest?.("td, th");
  if (!cell || !view.dom.contains(cell)) return null;
  let pos;
  try {
    pos = view.posAtDOM(cell, 0);
  } catch {
    return null;
  }
  const $pos = view.state.doc.resolve(pos);
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if ($pos.node(depth).type.name === "table" && $pos.depth >= depth + 2) {
      return { tablePos: $pos.before(depth), row: $pos.index(depth), col: $pos.index(depth + 1) };
    }
  }
  return null;
};

/**
 * 문서 위치의 표 DOM. 행·열을 넣고 옮기면 칸 요소가 새로 그려지므로 DOM을 기억해 두지 않고
 * 그릴 때마다 문서 위치로 다시 찾는다(기억해 둔 칸이 화면에서 빠진 뒤 읽으면 오류가 난다).
 */
const tableDomAt = (view, pos) => {
  let dom;
  try {
    dom = view.nodeDOM(pos);
  } catch {
    return null;
  }
  if (!(dom instanceof HTMLElement)) return null;
  return dom.tagName === "TABLE" ? dom : dom.querySelector("table");
};

const inside = (rect, x, y, margin) =>
  x >= rect.left - margin && x <= rect.right + margin && y >= rect.top - margin && y <= rect.bottom + margin;

/**
 * 표 조작: 표 위에 마우스를 올리면
 * - 행 왼쪽 테두리의 ⋮⋮ : 누르면 그 행을 선택하고 메뉴(위·아래에 행 삽입, 행 삭제)를 연다
 * - 열 위쪽 테두리의 ⋯ : 누르면 그 열을 선택하고 메뉴(왼쪽·오른쪽에 열 삽입, 왼쪽·가운데·오른쪽 정렬, 열 삭제)를 연다
 * - 맨 오른쪽 아래 칸 옆의 작은 + 두 개 : 오른쪽 +는 맨 오른쪽에 열, 아래 +는 맨 아래에 행을 추가한다
 *   (2026-11-16 요청: 표 아래·오른쪽 전체에 걸친 긴 막대보다 마지막 칸 옆의 작은 단추가 낫다)
 * 행·열을 선택한 채 복사·붙여넣기하면 그 칸들만 복사·붙여넣기된다 (prosemirror-tables).
 * ⋮⋮·⋯ 핸들을 끌면 놓을 자리에 줄이 보이고, 놓으면 행·열 순서가 바뀐다. 제목 행은 맨 위에 고정한다.
 */
const TableControls = ({ editor, surfaceRef }) => {
  const [hover, setHover] = useState(null);
  const [menu, setMenu] = useState(null);
  const menuRef = useRef(null);
  menuRef.current = menu;
  const hoverRef = useRef(null);
  hoverRef.current = hover;
  // 끌기: { type, from, x, y, started, gap, tablePos, tableEl }. 화면 표시용 상태는 drag.
  const dragRef = useRef(null);
  const [drag, setDrag] = useState(null);
  // 끌기를 마친 mouseup 뒤에 오는 click으로 메뉴가 열리지 않게 한다
  const suppressClickRef = useRef(false);
  const isDragging = () => Boolean(dragRef.current?.started);
  // 끄는 중이면 그 끌기의 문서 이벤트를 떼는 함수 (편집기가 바뀌거나 없어질 때 부른다)
  const dragStopRef = useRef(null);
  useEffect(() => () => dragStopRef.current?.(), [editor]);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || !editor) return undefined;
    let frame = 0;
    let last = null;
    const update = () => {
      if (menuRef.current || !last || isDragging()) return;
      const { x, y, target } = last;
      if (target?.closest?.("[data-table-controls]")) return;
      const found = locateCell(editor.view, target);
      if (found) {
        setHover(found);
        return;
      }
      // 표 테두리 밖의 핸들·+ 단추로 옮겨 가는 동안에는 유지한다
      const current = hoverRef.current;
      const currentTable = current && tableDomAt(editor.view, current.tablePos);
      if (currentTable && inside(currentTable.getBoundingClientRect(), x, y, KEEP_MARGIN)) return;
      setHover(null);
    };
    const onMove = (event) => {
      last = { x: event.clientX, y: event.clientY, target: event.target };
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    };
    const onLeave = () => {
      if (!menuRef.current && !isDragging()) setHover(null);
    };
    const onKeyDown = () => {
      if (!menuRef.current && !isDragging()) setHover(null);
    };
    // 행·열을 넣고 지우면 칸 DOM이 바뀐다. 마지막 마우스 위치로 다시 찾는다.
    // 표 위치는 문서 변경을 따라 옮긴다. 함께 쓰는 사람이 고친 것이면 메뉴·끌기를 그대로 둔다
    // (전에는 남이 한 글자 칠 때마다 표 메뉴가 닫혔다, 10/28 블록 점검). 표가 지워졌으면 닫는다.
    const onTransaction = (event) => {
      const { transaction } = event;
      if (!transaction.docChanged) return;
      const remap = (target) => {
        if (!target) return target;
        const tablePos = mapNodeThroughEvent(event, target.tablePos);
        return tablePos === null || editor.state.doc.nodeAt(tablePos)?.type.name !== "table" ? null : { ...target, tablePos };
      };
      const drag = dragRef.current;
      if (drag) {
        const moved = remap(drag);
        if (moved) Object.assign(drag, { tablePos: moved.tablePos, tableEl: tableDomAt(editor.view, moved.tablePos) || drag.tableEl });
        else {
          dragRef.current = null;
          setDrag(null);
        }
      }
      const kept = remap(hoverRef.current);
      hoverRef.current = kept;
      if (isRemoteChange(transaction) && kept) {
        setHover({ ...kept });
        return;
      }
      setMenu(null);
      // 표 조작이 떠 있지 않으면(치는 중이라 숨겼거나 표 밖) 다시 찾지 않는다 — 다음 마우스 움직임이 찾는다.
      // 전에는 글자마다 마우스 자리의 칸을 다시 찾느라(elementFromPoint) 화면 배치를 한 번 더 계산해 긴 문서에서 글자마다
      // 몇 ms를 더 썼고, 마우스를 표 위에 둔 채 칸에 치면 키를 누를 때 숨긴 표 조작이 글자마다 다시 떴다 (2026-11-11)
      if (!kept) {
        setHover(null);
        return;
      }
      if (!last) return;
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const target = document.elementFromPoint(last.x, last.y);
        last = { ...last, target };
        const found = locateCell(editor.view, target);
        // 찾지 못하면 이전 행·열 번호를 유지한다. 그릴 때 문서 위치로 다시 확인한다.
        // 같은 칸이어도 새 객체로 넣어 다시 그린다. 칸이 늘어 표 크기가 바뀌면 + 단추·핸들 위치도 따라간다.
        const next = found || hoverRef.current;
        setHover(next && { ...next });
      });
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
    if (!menu) return undefined;
    const close = (event) => {
      if (!event.target.closest?.("[data-table-controls]")) setMenu(null);
    };
    const onKey = (event) => event.key === "Escape" && setMenu(null);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", onKey);
    // 바깥이 스크롤되면 닫는다 (메뉴가 본문과 함께 서식 도구 줄 밑으로 들어가 눌리지 않았다)
    const stopWatching = watchOutsideScroll((target) => Boolean(target.closest("[data-table-controls]")), () => setMenu(null));
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", onKey);
      stopWatching();
    };
  }, [menu]);

  const table = hover && editor.state.doc.nodeAt(hover.tablePos);
  if (!hover || !surfaceRef.current || table?.type.name !== "table") return null;
  const map = TableMap.get(table);
  if (hover.row >= map.height || hover.col >= map.width) return null;

  const tableEl = tableDomAt(editor.view, hover.tablePos);
  const cellEl = tableEl?.rows[hover.row]?.cells[hover.col];
  if (!tableEl || !cellEl) return null;

  const tableStart = hover.tablePos + 1;
  const cellPos = (row, col) => tableStart + map.positionAt(row, col, table);
  const { view } = editor;

  const select = (selection) => {
    view.dispatch(view.state.tr.setSelection(selection));
    view.focus();
  };
  const selectLine = (type, index) =>
    select(
      type === "row"
        ? CellSelection.rowSelection(view.state.doc.resolve(cellPos(index, 0)))
        : CellSelection.colSelection(view.state.doc.resolve(cellPos(0, index)))
    );
  const openMenu = (type) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    selectLine(type, type === "row" ? hover.row : hover.col);
    setMenu(type);
  };
  // 열 정렬: 마크다운 표의 구분 줄(:---, :---:, ---:)로 저장한다. 고른 정렬을 다시 고르면 정렬을 뺀다
  const alignColumn = (align) => {
    const current = columnAlignOf(table, hover.col);
    const tr = setColumnAlign(view.state, hover.tablePos, hover.col, current === align ? null : align);
    if (tr) view.dispatch(tr);
    view.focus();
    setMenu(null);
  };
  const moveLine = (type, from, to, tablePos = hover.tablePos) => {
    const tr = moveTableLine(view.state, tablePos, type, from, to);
    if (tr) view.dispatch(tr);
    view.focus();
    setMenu(null);
  };

  // 핸들 끌기. 제목 행은 옮기지 않으므로 누르기(메뉴)만 된다.
  const plain = isPlainTable(table);
  const canDrag = (type) => plain && !(type === "row" && hover.row === 0);
  const startDrag = (type) => (event) => {
    event.preventDefault();
    if (event.button !== 0 || !canDrag(type)) return;
    const from = type === "row" ? hover.row : hover.col;
    dragRef.current = { type, from, x: event.clientX, y: event.clientY, started: false, gap: null, tablePos: hover.tablePos, tableEl };
    const stop = () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
      dragRef.current = null;
      dragStopRef.current = null;
    };
    // 끄는 동안 편집기가 없어지면(다른 페이지로 옮김·편집기를 다시 만듦) 그만둔다 (없어진 편집기를 건드려 오류가 났다)
    const gone = () => view.isDestroyed || editor.isDestroyed;
    const onMove = (moveEvent) => {
      if (gone()) {
        stop();
        setDrag(null);
        return;
      }
      const current = dragRef.current;
      if (!current) return;
      if (!current.started) {
        if (Math.hypot(moveEvent.clientX - current.x, moveEvent.clientY - current.y) < DRAG_THRESHOLD) return;
        current.started = true;
        setMenu(null);
        selectLine(type, from);
      }
      current.gap = gapAt(current.tableEl, type, moveEvent.clientX, moveEvent.clientY);
      setDrag({ type, from, gap: current.gap });
    };
    const onUp = () => {
      const current = dragRef.current;
      stop();
      setDrag(null);
      if (gone()) return;
      if (!current?.started) return;
      suppressClickRef.current = true;
      // click이 오지 않는 경우(표 밖에서 놓기)에도 다음 누르기를 막지 않게 한다
      setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
      const to = current.gap == null ? null : targetIndexForGap(type, from, current.gap);
      // 끄는 동안 표가 옮겨 갔을 수 있다 (onTransaction이 따라 옮긴 위치)
      if (to != null) moveLine(type, from, to, current.tablePos);
    };
    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
    dragStopRef.current = stop;
  };
  // 메뉴 명령은 handle을 눌러 선택한 행·열 기준으로 실행된다
  const run = (command) => {
    command(editor.chain().focus()).run();
    setMenu(null);
  };
  // 새 행·열의 첫 칸에 커서를 둔다 (칸 > 문단 안)
  const focusCell = (row, col) => {
    const next = editor.state.doc.nodeAt(hover.tablePos);
    const nextMap = TableMap.get(next);
    editor.commands.setTextSelection(tableStart + nextMap.positionAt(row, col, next) + 2);
  };
  const addRowAtEnd = () => {
    editor.chain().focus().setTextSelection(cellPos(map.height - 1, 0) + 2).addRowAfter().run();
    focusCell(map.height, 0);
  };
  const addColumnAtEnd = () => {
    editor.chain().focus().setTextSelection(cellPos(0, map.width - 1) + 2).addColumnAfter().run();
    focusCell(0, map.width);
  };

  const surface = surfaceRef.current.getBoundingClientRect();
  const tableRect = tableEl.getBoundingClientRect();
  // 표가 가로로 스크롤될 때는 보이는 부분까지만
  const wrapper = tableEl.parentElement?.getBoundingClientRect() ?? tableRect;
  const visibleRight = Math.min(tableRect.right, wrapper.right);
  const visibleLeft = Math.max(tableRect.left, wrapper.left);
  const rowRect = cellEl.parentElement.getBoundingClientRect();
  const cellRect = cellEl.getBoundingClientRect();
  const isHeaderRow = hover.row === 0;
  // + 단추는 맨 오른쪽 아래 칸에 붙인다: 오른쪽 +는 그 칸 높이 가운데, 아래 +는 그 칸 폭 가운데.
  // 표가 가로로 스크롤돼 그 칸이 가려지면 보이는 오른쪽 끝에 둔다
  const lastRowEl = tableEl.rows[tableEl.rows.length - 1];
  const lastCellRect = (lastRowEl?.cells[lastRowEl.cells.length - 1] ?? cellEl).getBoundingClientRect();
  const lastRowRect = (lastRowEl ?? cellEl).getBoundingClientRect();
  const addColStyle = { top: lastRowRect.top - surface.top + lastRowRect.height / 2, left: visibleRight - surface.left + 4 };
  const addRowStyle = {
    top: tableRect.bottom - surface.top + 4,
    left: Math.max(visibleLeft, Math.min(lastCellRect.left + lastCellRect.width / 2, visibleRight - 11)) - surface.left,
  };

  const rowStyle = { top: rowRect.top - surface.top + rowRect.height / 2, left: tableRect.left - surface.left };
  const colStyle = { top: tableRect.top - surface.top, left: cellRect.left - surface.left + cellRect.width / 2 };
  // 메뉴는 되도록 핸들 아래에, 높이는 화면에 남은 자리에 맞춘다. 위로 띄울 때는 붙어 따라오는 서식 도구 줄 아래까지만 (menuPlace.js)
  const anchorTop = surface.top + (menu === "row" ? rowStyle.top : colStyle.top);
  const place = placeMenu(surfaceRef.current, anchorTop - 14, anchorTop + 14, MENU_FIT_HEIGHT);
  const menuAbove = place.above;
  const menuStyle = {
    top: place.top,
    left: menu === "row" ? Math.max(0, rowStyle.left - 8) : Math.max(0, colStyle.left - 12),
    maxHeight: place.maxHeight,
    boxSizing: "border-box",
  };

  // 끌고 있을 때 놓을 자리(틈)에 그리는 줄
  let dropLine = null;
  if (drag && drag.gap != null && targetIndexForGap(drag.type, drag.from, drag.gap) != null) {
    const rows = [...tableEl.rows];
    if (drag.type === "row") {
      const gap = Math.max(drag.gap, 1);
      const y = gap < rows.length ? rows[gap].getBoundingClientRect().top : rows[rows.length - 1].getBoundingClientRect().bottom;
      dropLine = { top: y - surface.top - 1.5, left: visibleLeft - surface.left, width: visibleRight - visibleLeft, height: 3 };
    } else {
      const cells = [...rows[0].cells];
      const x = drag.gap < cells.length ? cells[drag.gap].getBoundingClientRect().left : cells[cells.length - 1].getBoundingClientRect().right;
      dropLine = { top: tableRect.top - surface.top, left: x - surface.left - 1.5, width: 3, height: tableRect.height };
    }
  }

  const menuItems =
    menu === "row"
      ? [
          {
            key: "above",
            icon: "hero:arrow-up",
            label: isHeaderRow ? "위에 행 삽입 (제목 행 위에는 넣을 수 없어요)" : "위에 행 삽입",
            disabled: isHeaderRow,
            command: (chain) => chain.addRowBefore(),
          },
          { key: "below", icon: "hero:arrow-down", label: "아래에 행 삽입", command: (chain) => chain.addRowAfter() },
          {
            key: "moveUp",
            icon: "hero:chevron-up",
            label: "위로 옮기기",
            disabled: !plain || hover.row <= 1,
            action: () => moveLine("row", hover.row, hover.row - 1),
          },
          {
            key: "moveDown",
            icon: "hero:chevron-down",
            label: "아래로 옮기기",
            disabled: !plain || hover.row === 0 || hover.row >= map.height - 1,
            action: () => moveLine("row", hover.row, hover.row + 1),
          },
          { key: "delete", icon: "hero:trash", label: "행 삭제", danger: true, disabled: map.height <= 1, command: (chain) => chain.deleteRow() },
        ]
      : [
          { key: "left", icon: "hero:arrow-left", label: "왼쪽에 열 삽입", command: (chain) => chain.addColumnBefore() },
          { key: "right", icon: "hero:arrow-right", label: "오른쪽에 열 삽입", command: (chain) => chain.addColumnAfter() },
          {
            key: "moveLeft",
            icon: "hero:chevron-left",
            label: "왼쪽으로 옮기기",
            disabled: !plain || hover.col === 0,
            action: () => moveLine("col", hover.col, hover.col - 1),
          },
          {
            key: "moveRight",
            icon: "hero:chevron-right",
            label: "오른쪽으로 옮기기",
            disabled: !plain || hover.col >= map.width - 1,
            action: () => moveLine("col", hover.col, hover.col + 1),
          },
          ...[
            { align: "left", icon: "hero:bars-3-bottom-left", label: "왼쪽 정렬" },
            { align: "center", icon: "hero:bars-3-center", label: "가운데 정렬" },
            { align: "right", icon: "hero:bars-3-bottom-right", label: "오른쪽 정렬" },
          ].map(({ align, icon, label }) => ({
            key: `align-${align}`,
            icon,
            label,
            checked: columnAlignOf(table, hover.col) === align,
            action: () => alignColumn(align),
          })),
          { key: "delete", icon: "hero:trash", label: "열 삭제", danger: true, disabled: map.width <= 1, command: (chain) => chain.deleteColumn() },
        ];

  return (
    <div data-table-controls="">
      <button
        type="button"
        className={classNames(styles.tableHandle, styles.rowHandle, { [styles.tableHandleActive]: menu === "row" })}
        style={{ ...rowStyle, cursor: canDrag("row") ? "grab" : "pointer" }}
        onMouseDown={startDrag("row")}
        onClick={() => openMenu("row")}
        title={canDrag("row") ? "끌어서 옮기기 · 눌러서 메뉴" : "눌러서 메뉴 (제목 행은 맨 위에 고정돼요)"}
        aria-label="행 메뉴"
        aria-expanded={menu === "row"}
      >
        <IconOrText value="hero:ellipsis-vertical" />
      </button>
      <button
        type="button"
        className={classNames(styles.tableHandle, styles.colHandle, { [styles.tableHandleActive]: menu === "col" })}
        style={{ ...colStyle, cursor: canDrag("col") ? "grab" : "pointer" }}
        onMouseDown={startDrag("col")}
        onClick={() => openMenu("col")}
        title={canDrag("col") ? "끌어서 옮기기 · 눌러서 메뉴" : "눌러서 메뉴"}
        aria-label="열 메뉴"
        aria-expanded={menu === "col"}
      >
        <IconOrText value="hero:ellipsis-horizontal" />
      </button>
      <button
        type="button"
        className={classNames(styles.tableAddButton, styles.addRowButton)}
        style={addRowStyle}
        onMouseDown={(event) => event.preventDefault()}
        onClick={addRowAtEnd}
        title="맨 아래에 행 추가"
        aria-label="맨 아래에 행 추가"
      >
        <IconOrText value="hero:plus" />
      </button>
      <button
        type="button"
        className={classNames(styles.tableAddButton, styles.addColButton)}
        style={addColStyle}
        onMouseDown={(event) => event.preventDefault()}
        onClick={addColumnAtEnd}
        title="맨 오른쪽에 열 추가"
        aria-label="맨 오른쪽에 열 추가"
      >
        <IconOrText value="hero:plus" />
      </button>
      {dropLine && <div className={styles.tableDropLine} style={dropLine} aria-hidden="true" />}
      {menu && (
        <div className={classNames(styles.popover, styles.blockMenu, styles.tableMenu, { [styles.above]: menuAbove })} style={menuStyle} role="menu">
          {menuItems.map((item) => (
            <button
              key={item.key}
              type="button"
              role={item.checked === undefined ? "menuitem" : "menuitemcheckbox"}
              aria-checked={item.checked === undefined ? undefined : item.checked}
              className={classNames(styles.menuItem, { [styles.danger]: item.danger, [styles.menuItemChecked]: item.checked })}
              disabled={item.disabled}
              onClick={() => (item.action ? item.action() : run(item.command))}
            >
              <span className={styles.menuIcon} aria-hidden="true">
                <IconOrText value={item.icon} />
              </span>
              <span className={styles.menuLabel}>{item.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

export default TableControls;
