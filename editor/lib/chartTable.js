// 그래프 블록의 '자료 보고 수정하기' 표를 고치는 계산 (DOM 없이, 편집기 노드 뷰·시험이 같이 쓴다).
//
// 표는 { config, rows }다. config는 parseChartSource의 설정 줄(type·title·x·y·data), rows는 parseCsvText의 줄들(첫 줄이 머리글).
// 모든 함수는 새 표를 돌려주고 받은 것을 바꾸지 않는다. 한도를 넘기거나 할 수 없는 일이면 받은 표를 그대로 돌려준다.
// 머리글 이름을 바꾸거나 칸을 지우면 설정의 x·y도 따라간다 (그래프가 풀리지 않게).
import { parseDelimited } from "./chartBlock";

// 그래프는 앞 500줄만 그린다 (chartBlock.js MAX_POINTS). 표도 그만큼만 다룬다.
export const TABLE_LIMITS = { rows: 500, columns: 30 };

/** 칸 글자: 줄바꿈·탭은 한 칸에 담기지 않으므로 빈칸으로 */
export const cleanCell = (value) => String(value ?? "").replace(/[\r\n\t]+/g, " ");

/** CSV 한 칸 (쉼표·따옴표·줄바꿈·탭이 든 칸은 따옴표로 감싼다) */
export const csvCell = (value) => {
  const text = String(value ?? "");
  return /[",\r\n\t]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

/** 줄들 → CSV 글 */
export const formatCsv = (rows) => rows.map((row) => row.map(csvCell).join(",")).join("\n");

/** 표의 칸 수 (줄마다 다르면 가장 긴 줄) */
export const columnCount = (rows) => rows.reduce((most, row) => Math.max(most, row.length), 0);

const pad = (cells, width) => (cells.length >= width ? cells.slice() : [...cells, ...Array(width - cells.length).fill("")]);
const copy = (rows) => rows.map((row) => row.slice());

/** 비어 있는 머리글 자리에 쓸 이름 ('열 3') — 이미 있는 이름과 겹치지 않게 */
export const nextColumnName = (headers) => {
  const taken = new Set(headers);
  let number = headers.length + 1;
  while (taken.has(`열 ${number}`)) number += 1;
  return `열 ${number}`;
};

/** 머리글 이름이 다른 칸과 겹치면 '이름 (2)'처럼 번호를 붙인다 (그래프는 같은 이름 중 첫 칸만 찾는다) */
export const uniqueColumnName = (headers, index, name) => {
  const base = cleanCell(name).trim();
  const taken = new Set(headers.filter((_, at) => at !== index));
  if (!taken.has(base)) return base;
  let number = 2;
  while (taken.has(`${base} (${number})`)) number += 1;
  return `${base} (${number})`;
};

/** 아무것도 없을 때 처음 만드는 표 */
export const startTable = (state) => ({ ...state, rows: [["항목", "값"], ["항목 1", "0"]], focus: { row: 1, column: 0 } });

/** 칸 하나 고치기 (row 0은 머리글이다. 머리글은 rename으로 — x·y가 따라가게) */
export const setCell = (state, row, column, value) => {
  if (row < 0 || column < 0 || row > TABLE_LIMITS.rows || column >= TABLE_LIMITS.columns) return state;
  const rows = copy(state.rows);
  while (rows.length <= row) rows.push([]);
  rows[row] = pad(rows[row], column + 1);
  rows[row][column] = cleanCell(value);
  return { ...state, rows };
};

/**
 * 줄 넣기. at은 새 줄이 설 자리(1 이상, 기본은 맨 끝). 새 줄은 첫 칸에 '항목 N'을 적는다 —
 * 빈 줄은 CSV 글에 남지 않아서 줄 자리가 사라지기 때문이다.
 */
export const addRow = (state, at = state.rows.length) => {
  if (!state.rows.length) return startTable(state);
  if (state.rows.length - 1 >= TABLE_LIMITS.rows) return state;
  const width = Math.max(columnCount(state.rows), 1);
  const index = Math.min(Math.max(1, at), state.rows.length);
  const fresh = pad([`항목 ${state.rows.length}`], width);
  const rows = copy(state.rows);
  rows.splice(index, 0, fresh);
  return { ...state, rows, focus: { row: index, column: 0, select: true } };
};

/** 줄 지우기 (머리글 줄은 지우지 않는다) */
export const removeRow = (state, row) => {
  if (row < 1 || row >= state.rows.length) return state;
  const rows = copy(state.rows);
  rows.splice(row, 1);
  return { ...state, rows };
};

/** 칸(열) 넣기. at은 새 칸이 설 자리(기본은 맨 끝). 머리글은 '열 N' */
export const addColumn = (state, at = columnCount(state.rows)) => {
  const width = columnCount(state.rows);
  if (!state.rows.length || width >= TABLE_LIMITS.columns) return state;
  const index = Math.min(Math.max(0, at), width);
  const name = nextColumnName(pad(state.rows[0], width));
  const rows = state.rows.map((row, at2) => {
    const next = pad(row, width);
    next.splice(index, 0, at2 === 0 ? name : "");
    return next;
  });
  return { ...state, rows, focus: { row: 0, column: index, select: true } };
};

/**
 * 머리글 이름이 바뀐 것(changes: { index, from, to }[])을 설정의 x·y에 한꺼번에 따라가게 한다 (이름을 맞바꿔도 꼬이지 않게 한 번에 옮긴다).
 * 같은 이름이 앞에 또 있으면(그래프는 첫 칸만 찾는다) 그 칸을 가리키던 설정이 아니라서 따라가지 않는다.
 */
const followNames = (config, headers, changes) => {
  const moved = new Map();
  changes.forEach(({ index, from, to }) => {
    if (from && headers.indexOf(from) === index) moved.set(from, to);
  });
  if (!moved.size) return config;
  const follow = (name) => (moved.has(name) ? moved.get(name) : name);
  return { ...config, x: follow(config.x), y: (config.y || []).map(follow) };
};

/** 머리글 이름 바꾸기 (빈 이름은 받지 않는다). 설정의 x·y도 새 이름을 따라간다 */
export const renameColumn = (state, column, name) => {
  const next = cleanCell(name).trim();
  const headers = state.rows[0];
  if (!headers || column < 0 || column >= columnCount(state.rows) || !next) return state;
  const from = headers[column] ?? "";
  if (next === from) return state;
  const rows = copy(state.rows);
  rows[0] = pad(rows[0], column + 1);
  rows[0][column] = next;
  return { ...state, rows, config: followNames(state.config, headers, [{ index: column, from, to: next }]) };
};

/** 칸(열) 지우기 (마지막 한 칸은 지우지 않는다). 지운 칸이 가로축·값이었으면 설정에서도 뺀다 */
export const removeColumn = (state, column) => {
  const width = columnCount(state.rows);
  if (width <= 1 || column < 0 || column >= width) return state;
  const headers = pad(state.rows[0] || [], width);
  const name = headers[column];
  const rows = state.rows.map((row) => row.filter((_, at) => at !== column));
  let config = state.config;
  if (name && headers.indexOf(name) === column) {
    config = { ...config, x: config.x === name ? "" : config.x, y: (config.y || []).filter((item) => item !== name) };
  }
  return { ...state, rows, config };
};

/**
 * 붙여 넣은 칸들(grid)을 (row, column)부터 펼쳐 넣는다. 표 밖으로 나가는 줄·칸은 새로 만들고(한도까지),
 * 머리글 줄에 걸치면 머리글 이름을 바꾼다 (x·y가 따라간다). 빈 머리글 칸은 건드리지 않는다.
 * @param {string[][]} grid 줄마다 칸 글자 (줄이 짧으면 모자란 칸은 건드리지 않는다)
 */
export const pasteGrid = (state, row, column, grid) => {
  if (!grid?.length || row < 0 || column < 0) return state;
  const height = Math.min(grid.length, TABLE_LIMITS.rows + 1 - row);
  const wide = grid.reduce((most, cells) => Math.max(most, cells.length), 0);
  const width = Math.min(wide, TABLE_LIMITS.columns - column);
  if (height <= 0 || width <= 0) return state;
  const oldWidth = columnCount(state.rows);
  const cols = Math.max(oldWidth, column + width, 1);
  const rows = state.rows.length ? state.rows.map((cells) => pad(cells, cols)) : [Array(cols).fill("")];
  const before = rows[0].slice(0, oldWidth);
  // 새로 생긴 칸의 머리글은 '열 N' (붙여 넣은 머리글이 있으면 그 이름으로 바뀐다)
  for (let at = oldWidth; at < cols; at += 1) rows[0][at] = nextColumnName(rows[0].slice(0, at));
  while (rows.length < row + height) rows.push(Array(cols).fill(""));
  for (let i = 0; i < height; i += 1) {
    for (let j = 0; j < width; j += 1) {
      if (grid[i][j] === undefined) continue;
      const value = cleanCell(grid[i][j]);
      if (row + i === 0) {
        if (value.trim()) rows[0][column + j] = value.trim();
      } else rows[row + i][column + j] = value;
    }
  }
  // 머리글끼리 이름이 겹치면 뒤에 나온 칸에 번호를 붙인다
  for (let at = 0; at < cols; at += 1) {
    if (rows[0][at]) rows[0][at] = uniqueColumnName(rows[0].slice(0, at), -1, rows[0][at]);
  }
  const changes = before.map((from, index) => ({ index, from, to: rows[0][index] })).filter((change) => change.from !== change.to);
  return { ...state, config: followNames(state.config, before, changes), rows };
};

/**
 * 클립보드 글(엑셀·구글 시트는 탭과 줄바꿈) → 칸들. 한 칸짜리 글이면 null (그냥 칸에 붙여 넣는다).
 * 탭이 없고 줄바꿈만 있으면 CSV 글로 본다.
 */
export const parseClipboardGrid = (text) => {
  const raw = String(text ?? "").replace(/\r\n?/g, "\n");
  const body = raw.endsWith("\n") ? raw.slice(0, -1) : raw;
  if (!body.includes("\t") && !body.includes("\n")) return null;
  const grid = parseDelimited(body, body.includes("\t") ? "\t" : ",", { keepEmptyRows: true });
  return grid.length ? grid : null;
};

/**
 * 글 oldText를 newText로 바꿀 때 실제로 달라진 가운데만 (앞뒤 같은 글자는 그대로 두고).
 * 함께 쓰는 사람이 같은 블록의 다른 칸을 동시에 고쳐도 서로의 글이 겹쳐 쌓이지 않도록, 글 전체를 갈아 끼우지 않고 바뀐 곳만 고치는 데 쓴다.
 * 같으면 null. 서로게이트 쌍(이모지 등)은 쪼개지 않는다.
 * @returns {{ from: number, to: number, insert: string } | null} oldText의 [from, to)를 insert로
 */
export const spliceRange = (oldText, newText) => {
  const before = String(oldText ?? "");
  const after = String(newText ?? "");
  if (before === after) return null;
  const isHigh = (code) => code >= 0xd800 && code <= 0xdbff;
  const isLow = (code) => code >= 0xdc00 && code <= 0xdfff;
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < most && before.charCodeAt(start) === after.charCodeAt(start)) start += 1;
  if (start > 0 && isHigh(before.charCodeAt(start - 1))) start -= 1;
  let endBefore = before.length;
  let endAfter = after.length;
  while (endBefore > start && endAfter > start && before.charCodeAt(endBefore - 1) === after.charCodeAt(endAfter - 1)) {
    endBefore -= 1;
    endAfter -= 1;
  }
  if (endBefore < before.length && isLow(before.charCodeAt(endBefore))) {
    endBefore += 1;
    endAfter += 1;
  }
  return { from: start, to: endBefore, insert: after.slice(start, endAfter) };
};
