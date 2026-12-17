// 표의 행·열 순서 바꾸기 (블록 핸들처럼 끌어 옮기기, 메뉴의 위로·아래로 옮기기)와 열 정렬
//
// 마크다운 표는 첫 행이 제목 행이고 칸 병합이 없다. 그래서 행은 제목 행 아래에서만 옮기고,
// 병합된 칸(붙여넣은 HTML 표 등)이 있는 표는 옮기지 않는다.
import { closeHistory } from "@tiptap/pm/history";
import { Fragment } from "@tiptap/pm/model";
import { CellSelection, TableMap } from "@tiptap/pm/tables";

/** 칸 병합 없이 행마다 칸 수가 같은 표인지 */
export const isPlainTable = (table) => {
  const width = table.firstChild?.childCount ?? 0;
  let plain = width > 0;
  table.forEach((row) => {
    if (row.childCount !== width) plain = false;
    row.forEach((cell) => {
      if ((cell.attrs.colspan || 1) !== 1 || (cell.attrs.rowspan || 1) !== 1) plain = false;
    });
  });
  return plain;
};

/**
 * 끌어 놓은 틈(gap: 그 번호의 행·열 앞, 개수와 같으면 맨 뒤)을 옮겨 갈 번호로 바꾼다. 제자리면 null.
 * @param {"row"|"col"} type
 */
export const targetIndexForGap = (type, from, gap) => {
  // 행은 제목 행(0) 위로 갈 수 없다
  const safeGap = type === "row" ? Math.max(gap, 1) : Math.max(gap, 0);
  const to = safeGap > from ? safeGap - 1 : safeGap;
  return to === from ? null : to;
};

/** 옮길 수 있는지: 제목 행은 옮기지 않고, 번호가 표 안이어야 한다 */
export const canMoveLine = (table, type, from, to) => {
  if (!table || table.type.name !== "table" || !isPlainTable(table)) return false;
  const count = type === "row" ? table.childCount : table.firstChild.childCount;
  if (from < 0 || to < 0 || from >= count || to >= count || from === to) return false;
  return type !== "row" || (from > 0 && to > 0);
};

const moved = (items, from, to) => {
  const list = [...items];
  const [item] = list.splice(from, 1);
  list.splice(to, 0, item);
  return list;
};

const childrenOf = (node) => {
  const list = [];
  node.forEach((child) => list.push(child));
  return list;
};

/**
 * tablePos의 표에서 행·열 하나를 from → to로 옮기는 트랜잭션. 옮긴 행·열을 선택해 둔다. 옮길 수 없으면 null.
 * @param {import("@tiptap/pm/state").EditorState} state
 * @param {number} tablePos 표 노드 시작 위치
 * @param {"row"|"col"} type
 */
export const moveTableLine = (state, tablePos, type, from, to) => {
  const table = state.doc.nodeAt(tablePos);
  if (!canMoveLine(table, type, from, to)) return null;
  const rows = childrenOf(table);
  const { colWidths } = table.attrs;
  const next =
    type === "row"
      ? table.copy(Fragment.from(moved(rows, from, to)))
      : // 칸 너비(tableWidths.js)도 칸과 함께 옮긴다
        table.type.create(
          colWidths ? { ...table.attrs, colWidths: moved(colWidths, from, to) } : table.attrs,
          Fragment.from(rows.map((row) => row.copy(Fragment.from(moved(childrenOf(row), from, to)))))
        );
  const tr = state.tr.replaceWith(tablePos, tablePos + table.nodeSize, next);
  const map = TableMap.get(next);
  const $cell = tr.doc.resolve(tablePos + 1 + (type === "row" ? map.positionAt(to, 0, next) : map.positionAt(0, to, next)));
  tr.setSelection(type === "row" ? CellSelection.rowSelection($cell) : CellSelection.colSelection($cell));
  // 옮기기는 직전 입력과 묶지 않고 되돌리기 한 번으로 취소되게 한다
  return closeHistory(tr).scrollIntoView();
};

/** 열 정렬 (마크다운 표의 구분 줄 :---, :---:, ---:). null이면 정렬 없음(---) */
export const COLUMN_ALIGNS = ["left", "center", "right"];

/** 열의 지금 정렬: 칸마다 같으면 그 값, 아니면 첫 칸 값 */
export const columnAlignOf = (table, col) => {
  if (!table || table.type.name !== "table") return null;
  const map = TableMap.get(table);
  if (col < 0 || col >= map.width) return null;
  return table.nodeAt(map.positionAt(0, col, table))?.attrs.align || null;
};

/**
 * tablePos의 표에서 col 열의 모든 칸 정렬을 바꾸는 트랜잭션. 바꿀 것이 없으면 null.
 * 마크다운 표의 정렬은 열 단위라 제목 칸부터 맨 아래 칸까지 같은 값으로 맞춘다.
 * @param {"left"|"center"|"right"|null} align
 */
export const setColumnAlign = (state, tablePos, col, align) => {
  const table = state.doc.nodeAt(tablePos);
  if (!table || table.type.name !== "table") return null;
  const value = COLUMN_ALIGNS.includes(align) ? align : null;
  const map = TableMap.get(table);
  if (col < 0 || col >= map.width) return null;
  const tr = state.tr;
  const seen = new Set();
  for (let row = 0; row < map.height; row += 1) {
    const offset = map.map[row * map.width + col];
    if (seen.has(offset)) continue;
    seen.add(offset);
    const cell = table.nodeAt(offset);
    if (!cell || (cell.attrs.align || null) === value) continue;
    tr.setNodeMarkup(tablePos + 1 + offset, undefined, { ...cell.attrs, align: value });
  }
  return tr.docChanged ? closeHistory(tr) : null;
};
