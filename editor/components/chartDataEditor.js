// 그래프 블록의 '자료 보고 수정하기' (chartPanel.js 안의 접힌 자료 표, React 없이 DOM으로 그린다)
//
// - 고칠 수 있는 화면에서 이 블록에 적은 자료(CSV)는 칸마다 입력란이 있는 표다. 칸을 고치면 0.25초 뒤 블록 글의 CSV 부분이
//   바뀐다(설정 줄은 지킨다). 글이 바뀌면 그래프도 함께 쓰는 사람의 화면도 따라온다 — 표는 글을 읽어 그린다.
// - 줄·칸(열) 추가·삭제, 머리글 이름 바꾸기(설정의 x·y가 따라간다), 엑셀·구글 시트에서 복사한 칸들 붙여넣기.
//   Enter는 아래 칸, Shift+Enter·↑는 위 칸, ↓는 아래 칸, Tab은 옆 칸(브라우저 기본).
// - 올린 CSV 파일(설정 data)을 쓰는 그래프는 표를 읽기만 하고 [이 블록으로 가져와 고치기]를 준다.
// - 고칠 수 없는 편집기는 같은 표를 읽기만 한다 ('자료 보기'). 표 태그(table)가 아니라 칸 격자(div)로 그리는 것은, 편집기 본문의
//   표 서식(칸 최소 폭 20rem·안쪽 여백)이 표 태그에 걸려 칸이 패널 밖으로 넘치기 때문이다.
// 계산은 lib/chartTable.js(DOM 없음)가 한다. 여기는 입력란·키·붙여넣기·한글 조합 중 입력을 다룬다.
//
// 다른 사람이 글을 고쳐 표가 다시 그려져도, 지금 커서가 있는 칸과 아직 글에 쓰지 않은 내 입력은 덮어쓰지 않는다.
import { formatChartSource, parseChartSource, parseCsvText } from "../lib/chartBlock";
import {
  addColumn,
  addRow,
  columnCount,
  formatCsv,
  parseClipboardGrid,
  pasteGrid,
  removeColumn,
  removeRow,
  renameColumn,
  setCell,
  startTable,
  TABLE_LIMITS,
  uniqueColumnName,
} from "../lib/chartTable";
import { ICON_PATHS } from "./EditorIcon";
import styles from "./EditorOverlays.module.scss";

const SAVE_DELAY = 250;
// 방금 요청한 칸으로 커서를 옮기는 일은 이 시간 안에 표가 다시 그려질 때만 한다
const FOCUS_WINDOW = 1500;
const SVG_NS = "http://www.w3.org/2000/svg";

const element = (tag, className, attrs = {}) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value));
  return el;
};

const icon = (name) => {
  const svg = document.createElementNS(SVG_NS, "svg");
  Object.entries({ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.8", "aria-hidden": "true" }).forEach(([key, value]) =>
    svg.setAttribute(key, value)
  );
  svg.classList.add(styles.chartGridIcon);
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  path.setAttribute("d", ICON_PATHS[name]);
  svg.append(path);
  return svg;
};

const textButton = (label, className) => {
  const button = element("button", className, { type: "button" });
  button.textContent = label;
  return button;
};

const removeButton = (action, label, index) => {
  const button = element("button", styles.chartGridRemove, { type: "button", "data-action": action, "data-index": String(index), "aria-label": label, title: label });
  button.append(icon("x-mark"));
  return button;
};

/**
 * @param {{ getSource: () => string, setSource: (text: string) => void, importToBlock: () => void }} options
 *   setSource: 블록 글을 바꾼다 (그래프가 바로 따라오게 하는 쓰기). importToBlock: 올린 CSV를 이 블록 안으로 가져온다.
 * @returns {{ dom: HTMLElement, update: (input: { rows: string[][], config: object, editable: boolean }) => void, destroy: () => void }}
 */
export const createChartDataEditor = ({ getSource, setSource, importToBlock }) => {
  const dom = element("div", styles.chartGridBox);
  const note = element("p", styles.chartGridNote);
  const importButton = textButton("이 블록으로 가져와 고치기", styles.chartUpload);
  const starter = element("div", styles.chartGridStarter);
  const starterText = element("span");
  starterText.textContent = "아직 자료가 없어요.";
  const starterButton = textButton("표 만들기", styles.chartUpload);
  starter.append(starterText, starterButton);
  const scroll = element("div", styles.chartGridScroll);
  const actions = element("div", styles.chartGridActions);
  const addRowButton = textButton("줄 추가", styles.chartUpload);
  const addColumnButton = textButton("칸 추가", styles.chartUpload);
  actions.append(addRowButton, addColumnButton);
  dom.append(note, importButton, starter, scroll, actions);

  let mode = "";
  let grid = null; // { rows, columns, cells: HTMLInputElement[][] }
  let lastRows = [];
  // 아직 글에 쓰지 않은 내 입력: "줄:칸" → { row, column, value }
  const pending = new Map();
  let timer = null;
  let composing = false;
  let focusRequest = null;
  let alive = true;

  const key = (row, column) => `${row}:${column}`;
  const cellOf = (target) => (target instanceof Element ? target.closest("input[data-row]") : null);
  const coordsOf = (input) => ({ row: Number(input.dataset.row), column: Number(input.dataset.column) });

  // ---------- 글 쓰기 ----------

  /** 아직 쓰지 않은 입력을 모두 글에 넣고, change가 있으면 그 고침도 한 번에 쓴다. 쓴 표를 돌려준다 */
  const commit = (change) => {
    clearTimeout(timer);
    const { config, csv } = parseChartSource(getSource());
    // 올린 파일을 쓰는 그래프는 표에서 고치지 않는다 (그 사이 다른 사람이 자료를 파일로 바꿨을 수도 있다)
    if (config.data) {
      pending.clear();
      return null;
    }
    let state = { config, rows: parseCsvText(csv) };
    for (const edit of pending.values()) {
      // 그 사이 다른 사람이 줄·칸을 지웠으면 그 입력은 버린다 (엉뚱한 곳에 줄을 만들지 않게)
      if (edit.row >= state.rows.length || edit.column >= columnCount(state.rows)) continue;
      state = edit.row === 0 ? renameColumn(state, edit.column, edit.value) : setCell(state, edit.row, edit.column, edit.value);
    }
    pending.clear();
    if (change) state = change(state);
    if (state.focus) focusRequest = { ...state.focus, at: Date.now() };
    const text = formatChartSource({ config: state.config, csv: formatCsv(state.rows) });
    if (text !== getSource()) setSource(text);
    return state;
  };

  const schedule = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      // 한글 조합 중에는 기다린다 (글자가 완성되기 전에 쓰면 조합이 끊긴다)
      if (composing) schedule();
      else commit();
    }, SAVE_DELAY);
  };

  // ---------- 표 그리기 ----------

  const valueOf = (rows, row, column) => pending.get(key(row, column))?.value ?? rows[row]?.[column] ?? "";

  const focusCell = (row, column, { select = false, range = null } = {}) => {
    if (!grid) return false;
    const input = grid.cells[Math.min(row, grid.cells.length - 1)]?.[Math.min(column, grid.columns - 1)];
    if (!input) return false;
    input.focus();
    if (select) input.select();
    else if (range) input.setSelectionRange(range[0], range[1]);
    return true;
  };

  const buildGrid = (rows, columns, readOnly = false) => {
    const active = cellOf(document.activeElement);
    const keep = active && scroll.contains(active) ? { ...coordsOf(active), range: [active.selectionStart, active.selectionEnd] } : null;
    const cells = [];
    // 표 태그(table·th·td)는 편집기 본문의 표 서식(칸 최소 폭 20rem·안쪽 여백)을 받아서, 칸 격자(div)로 그린다
    const table = element("div", styles.chartGrid, { role: "table", "aria-label": "그래프 자료 표" });
    table.style.setProperty("--columns", String(columns));
    // 읽기만 하는 표는 지우기 단추 칸이 없다
    if (readOnly) table.style.setProperty("--end", "0px");
    const attrs = readOnly ? { readonly: "" } : {};
    const head = element("div", styles.chartGridRow, { role: "row" });
    const headCells = [];
    for (let column = 0; column < columns; column += 1) {
      const th = element("div", styles.chartGridCell, { role: "columnheader" });
      const box = element("div", styles.chartGridHead);
      const input = element("input", null, { type: "text", "data-row": "0", "data-column": String(column), "aria-label": `${column + 1}번째 칸 머리글`, autocomplete: "off", spellcheck: "false", ...attrs });
      box.append(input);
      if (!readOnly && columns > 1) box.append(removeButton("remove-column", `${column + 1}번째 칸 지우기`, column));
      th.append(box);
      head.append(th);
      headCells.push(input);
    }
    if (!readOnly) head.append(element("div", styles.chartGridEnd, { role: "presentation" }));
    table.append(head);
    cells.push(headCells);
    for (let row = 1; row < rows.length; row += 1) {
      const tr = element("div", styles.chartGridRow, { role: "row" });
      const line = [];
      for (let column = 0; column < columns; column += 1) {
        const td = element("div", styles.chartGridCell, { role: "cell" });
        const input = element("input", null, { type: "text", "data-row": String(row), "data-column": String(column), "aria-label": `${row}번째 줄 ${column + 1}번째 칸`, autocomplete: "off", spellcheck: "false", ...attrs });
        td.append(input);
        tr.append(td);
        line.push(input);
      }
      if (!readOnly) {
        const end = element("div", styles.chartGridEnd, { role: "presentation" });
        end.append(removeButton("remove-row", `${row}번째 줄 지우기`, row));
        tr.append(end);
      }
      table.append(tr);
      cells.push(line);
    }
    scroll.replaceChildren(table);
    grid = { rows: rows.length, columns, cells };
    patchGrid(rows);
    // 커서: 방금 요청한 칸이 먼저, 없으면 다시 그리기 전에 있던 칸 (글자 위치도 그대로)
    const request = focusRequest && Date.now() - focusRequest.at < FOCUS_WINDOW ? focusRequest : null;
    if (request) focusCell(request.row, request.column, { select: Boolean(request.select) });
    else if (keep) focusCell(keep.row, keep.column, { range: keep.range });
    focusRequest = null;
  };

  /** 모양이 같으면 입력란을 새로 만들지 않고 글자만 맞춘다. 커서가 있는 칸과 아직 쓰지 않은 입력은 덮어쓰지 않는다 */
  const patchGrid = (rows) => {
    const focused = document.activeElement;
    grid.cells.forEach((line, row) => {
      line.forEach((input, column) => {
        if (input === focused) return;
        const want = valueOf(rows, row, column);
        if (input.value !== want) input.value = want;
      });
    });
  };

  const setNote = (text) => {
    note.textContent = text;
    note.hidden = !text;
  };

  const leaveGrid = () => {
    clearTimeout(timer);
    pending.clear();
    grid = null;
    focusRequest = null;
    scroll.replaceChildren();
  };

  const update = ({ rows, config, editable }) => {
    if (!alive) return;
    lastRows = rows;
    const next = !editable ? "view" : config.data ? "file" : "edit";
    if (next !== mode) {
      leaveGrid();
      mode = next;
    }
    // view: 고칠 수 없는 편집기 (읽기만 하는 '자료 보기'). file: 올린 파일 자료 (같은 표를 읽기만 + 가져오기). edit: 칸마다 고친다
    const editing = mode === "edit";
    importButton.hidden = mode !== "file";
    scroll.hidden = !rows.length;
    actions.hidden = !editing || !rows.length;
    starter.hidden = !editing || rows.length > 0;
    const shown = rows.slice(0, TABLE_LIMITS.rows + 1);
    if (!editing) {
      importButton.disabled = !rows.length;
      const more = rows.length > shown.length ? `앞 ${TABLE_LIMITS.rows}줄만 보여요.` : "";
      setNote(mode === "file" ? `올린 CSV 파일의 자료예요. 이 블록으로 가져오면 여기서 칸마다 고칠 수 있어요. ${more}`.trim() : more);
    }
    if (!shown.length) {
      grid = null;
      scroll.replaceChildren();
      if (editing) setNote("");
      return;
    }
    const columns = Math.max(1, columnCount(shown));
    if (!grid || grid.rows !== shown.length || grid.columns !== columns) buildGrid(shown, columns, !editing);
    else {
      patchGrid(shown);
      const request = focusRequest && Date.now() - focusRequest.at < FOCUS_WINDOW ? focusRequest : null;
      if (request) focusCell(request.row, request.column, { select: Boolean(request.select) });
      focusRequest = null;
    }
    if (!editing) return;
    addRowButton.disabled = shown.length - 1 >= TABLE_LIMITS.rows;
    addRowButton.title = addRowButton.disabled ? `그래프는 앞 ${TABLE_LIMITS.rows}줄까지만 써요.` : "";
    addColumnButton.disabled = columns >= TABLE_LIMITS.columns;
    addColumnButton.title = addColumnButton.disabled ? `칸은 ${TABLE_LIMITS.columns}개까지 만들 수 있어요.` : "";
    setNote(
      rows.length > shown.length
        ? `그래프는 앞 ${TABLE_LIMITS.rows}줄만 써요. 표에도 앞 ${TABLE_LIMITS.rows}줄만 보여요.`
        : "칸을 고치면 그래프에 바로 반영돼요. 엑셀·구글 시트에서 복사한 칸을 붙여 넣을 수도 있어요."
    );
  };

  /** 글을 다시 읽어 표를 맞춘다 (커서가 칸을 떠난 뒤, 그동안 다른 사람이 고친 것을 보이려고) */
  const refresh = () => {
    if (!alive || mode !== "edit") return;
    const { config, csv } = parseChartSource(getSource());
    if (config.data) return;
    update({ rows: parseCsvText(csv), config, editable: true });
  };

  // ---------- 입력 ----------

  scroll.addEventListener("input", (event) => {
    const input = cellOf(event.target);
    if (!input) return;
    const { row, column } = coordsOf(input);
    // 머리글을 다 지운 채로는 글에 쓰지 않는다 (x·y가 이름을 잃는다). 새 이름을 쓰면 그때 따라간다
    if (row === 0 && !input.value.trim()) pending.delete(key(row, column));
    else pending.set(key(row, column), { row, column, value: input.value });
    if (!composing && !event.isComposing) schedule();
  });
  scroll.addEventListener("compositionstart", () => {
    composing = true;
  });
  scroll.addEventListener("compositionend", () => {
    composing = false;
    if (pending.size) schedule();
  });
  // 머리글을 비운 채 나가면 원래 이름으로, 겹치는 이름이면 번호를 붙여서 (그래프는 같은 이름 중 첫 칸만 찾는다)
  scroll.addEventListener("change", (event) => {
    const input = cellOf(event.target);
    if (!input || input.dataset.row !== "0") return;
    const { row, column } = coordsOf(input);
    const headers = grid.cells[0].map((cell) => cell.value);
    if (!input.value.trim()) {
      pending.delete(key(row, column));
      input.value = lastRows[0]?.[column] ?? "";
      return;
    }
    const name = uniqueColumnName(headers, column, input.value);
    if (name !== input.value) input.value = name;
    pending.set(key(row, column), { row, column, value: name });
  });
  scroll.addEventListener("focusout", (event) => {
    if (pending.size) commit();
    // 표 밖으로 나가면 그동안 온 변화를 맞춘다
    if (!(event.relatedTarget instanceof Node) || !scroll.contains(event.relatedTarget)) setTimeout(refresh, 0);
  });
  scroll.addEventListener("keydown", (event) => {
    const input = cellOf(event.target);
    if (!input || event.isComposing || event.keyCode === 229 || event.ctrlKey || event.metaKey || event.altKey) return;
    const { row, column } = coordsOf(input);
    let to = null;
    if (event.key === "Enter") to = event.shiftKey ? row - 1 : row + 1;
    else if (event.key === "ArrowDown" && !event.shiftKey) to = row + 1;
    else if (event.key === "ArrowUp" && !event.shiftKey) to = row - 1;
    if (to === null) return;
    event.preventDefault();
    // 아래·위 칸으로. 표 끝이면 그 자리에 머문다 (Enter로 줄이 저절로 늘지 않는다)
    if (grid?.cells[to]?.[column]) focusCell(to, column, { select: true });
  });
  scroll.addEventListener("paste", (event) => {
    const input = cellOf(event.target);
    if (!input || mode !== "edit") return;
    const text = event.clipboardData?.getData("text/plain") ?? "";
    const cells = parseClipboardGrid(text);
    if (!cells) {
      // 한 칸짜리: 엑셀이 붙이는 끝 줄바꿈만 떼고 그대로 붙인다
      const single = text.replace(/[\r\n]+$/, "");
      if (single !== text && single) {
        event.preventDefault();
        document.execCommand("insertText", false, single);
      }
      return;
    }
    event.preventDefault();
    const { row, column } = coordsOf(input);
    const written = commit((state) => pasteGrid(state, row, column, cells));
    // 커서가 있는 칸은 표를 맞출 때 건드리지 않으니, 붙여 넣은 글자는 여기서 바로 보인다
    if (written && document.activeElement === input) input.value = written.rows[row]?.[column] ?? "";
  });

  // ---------- 단추 ----------

  scroll.addEventListener("click", (event) => {
    const button = event.target instanceof Element ? event.target.closest("button[data-action]") : null;
    if (!button) return;
    const index = Number(button.dataset.index);
    // 키보드로 누른 경우(detail 0)만 커서를 옮겨 준다 (손가락으로 누를 때 화면 자판이 뜨지 않게)
    const withFocus = event.detail === 0;
    if (button.dataset.action === "remove-row") {
      commit((state) => ({ ...removeRow(state, index), focus: withFocus ? { row: Math.min(index, state.rows.length - 2), column: 0 } : null }));
    } else if (button.dataset.action === "remove-column") {
      commit((state) => ({ ...removeColumn(state, index), focus: withFocus ? { row: 0, column: Math.max(0, Math.min(index, columnCount(state.rows) - 2)) } : null }));
    }
  });
  addRowButton.addEventListener("click", () => commit((state) => addRow(state)));
  addColumnButton.addEventListener("click", () => commit((state) => addColumn(state)));
  starterButton.addEventListener("click", () => commit((state) => startTable(state)));
  importButton.addEventListener("click", () => importToBlock());

  return {
    dom,
    update,
    destroy: () => {
      alive = false;
      clearTimeout(timer);
    },
  };
};
