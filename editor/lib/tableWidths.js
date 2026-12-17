// 표 칸 너비 (마우스로 칸 경계·표 오른쪽 끝을 끌어 조정)
//
// 마크다운 표에는 너비를 적을 곳이 없다. 그래서 표 바로 윗줄에 숨은 메모(HTML 주석)로 남긴다.
//   <!-- wenote:table 20,50,30 -->
//   | 이름 | 설명 | 비고 |
// 숫자는 칸마다 본문 폭에 대한 비율(%)이고, 합이 표 전체 너비다(100이면 본문 폭을 채운다).
// 표 자체는 평범한 마크다운이라 다른 곳(GitHub 등)에서도 표로 보이고, 너비만 무시된다.
import { Extension, mergeAttributes } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Table, TableView } from "@tiptap/extension-table";

export const MIN_COLUMN_WIDTH = 5;
const HANDLE_WIDTH = 5;
// 이만큼(px) 움직여야 끌기로 본다. 경계를 누르기만 하면 표를 바꾸지 않는다.
const DRAG_THRESHOLD = 2;

const round = (value) => Math.round(value * 10) / 10;
const sumOf = (widths) => widths.reduce((total, width) => total + width, 0);

/** 칸 너비 목록이 쓸 수 있는 값인지 (칸마다 양수, 합이 본문 폭 이하) */
const isValidWidths = (widths) =>
  Array.isArray(widths) && widths.length > 0 && widths.every((width) => Number.isFinite(width) && width > 0) && sumOf(widths) <= 100.5;

/** 새 표의 칸 너비: 본문 폭(100)을 칸 수로 똑같이 나눈다. 마지막 칸이 반올림 나머지를 받는다. */
export const equalColumnWidths = (count) => {
  const widths = Array.from({ length: count }, () => round(100 / count));
  widths[count - 1] = round(100 - sumOf(widths.slice(0, -1)));
  return widths;
};

/** 숨은 메모 한 줄 */
export const formatTableWidthsComment = (widths) => `<!-- wenote:table ${widths.map((width) => String(round(width))).join(",")} -->`;

/** 숨은 메모에서 칸 너비를 읽는다. 메모가 아니면 null */
export const parseTableWidthsComment = (text) => {
  const match = /^<!--\s*wenote:table\s+([\d.,\s]+?)\s*-->$/.exec((text || "").trim());
  if (!match) return null;
  const widths = match[1].split(",").map((value) => Number(value.trim()));
  return isValidWidths(widths) ? widths : null;
};

const elementChildren = (node) => (node?.children || []).filter((child) => child.type === "element");

/** hast 표의 첫 행 칸 수 */
const firstRowCellCount = (table) => {
  const section = elementChildren(table).find((child) => ["thead", "tbody", "tr"].includes(child.tagName));
  const row = section?.tagName === "tr" ? section : elementChildren(section).find((child) => child.tagName === "tr");
  return elementChildren(row).filter((cell) => cell.tagName === "th" || cell.tagName === "td").length;
};

/**
 * 미리보기·내보내기(rehype)용: 표 윗줄의 칸 너비 메모를 편집 화면과 같은 표 너비·칸 너비로 바꾼다.
 * important: 인라인 서식에 !important를 붙인다 (HTML 문자열로 내보낼 때. React 미리보기는 !important를 받지 못한다)
 */
export const rehypeTableWidths =
  ({ important = false } = {}) =>
  (tree) => {
    const flag = important ? " !important" : "";
    const walk = (node) => {
      const children = node.children || [];
      children.forEach((child, index) => {
        if (child.type !== "comment") return walk(child);
        const widths = parseTableWidthsComment(`<!--${child.value}-->`);
        const table = children.slice(index + 1).find((next) => next.type !== "text" || next.value.trim());
        if (!widths || table?.type !== "element" || table.tagName !== "table") return;
        // 편집기와 같은 규칙: 칸 수가 맞고, 메모가 표 바로 윗줄에 있어야 한다 (빈 줄이 끼면 표와 따로 읽는다)
        if (widths.length !== firstRowCellCount(table)) return;
        const commentEnd = child.position?.end?.line;
        const tableStart = table.position?.start?.line;
        if (commentEnd != null && tableStart != null && tableStart !== commentEnd + 1) return;
        const total = sumOf(widths);
        table.properties = {
          ...table.properties,
          dataColWidths: widths.join(","),
          style: `width: ${total}%${flag}; --table-cols: ${widths.length}; min-width: var(--table-min, 0px)${flag}; table-layout: fixed`,
        };
        const cols = widths.map((width) => ({ type: "element", tagName: "col", properties: { style: `width: ${(width / total) * 100}%` }, children: [] }));
        table.children = [{ type: "element", tagName: "colgroup", properties: {}, children: cols }, ...table.children];
      });
    };
    walk(tree);
  };

/** 칸 수가 바뀐 표의 너비를 표 전체 너비를 지키며 다시 나눈다. index: 넣거나 지운 칸 번호(모르면 null) */
export const resizeWidthsForColumns = (widths, count, index = null) => {
  const total = sumOf(widths);
  if (count <= 0) return null;
  let next;
  if (index != null && count === widths.length + 1) {
    // 새 칸은 평균 너비로 넣고 나머지를 같은 비율로 줄인다
    const added = total / count;
    const scale = (total - added) / total;
    next = widths.map((width) => width * scale);
    next.splice(index, 0, added);
  } else if (index != null && count === widths.length - 1) {
    // 지운 칸의 너비는 남은 칸에 같은 비율로 나눠 준다
    const rest = widths.filter((_, i) => i !== index);
    const scale = total / sumOf(rest);
    next = rest.map((width) => width * scale);
  } else {
    next = Array.from({ length: count }, () => total / count);
  }
  return next.map(round);
};

/**
 * 엑셀처럼 칸 경계를 두 번 눌러 그 칸을 글 폭에 맞출 때의 새 너비 (위룸, 11/18).
 * start: 지금 칸 너비(본문 폭에 대한 %), column: 맞출 칸, fit: 글이 줄바꿈 없이 들어가는 폭(%).
 * 그 칸만 바뀌고 표 전체 너비가 따라 바뀐다(엑셀과 같다). 본문 폭(100)을 넘치면 다른 칸을 같은 비율로 줄인다.
 */
export const fitColumnWidths = (start, column, fit) => {
  const count = start.length;
  const widths = [...start];
  const target = Math.min(Math.max(fit, MIN_COLUMN_WIDTH), 100 - MIN_COLUMN_WIDTH * (count - 1));
  const others = sumOf(widths) - widths[column];
  widths[column] = target;
  if (others + target > 100) {
    // 다른 칸을 같은 비율로 줄이되 칸마다 최소 폭은 남긴다 (최소 폭에 걸린 칸 몫은 나머지가 나눠 줄인다)
    let room = 100 - target;
    let rest = widths.map((_, index) => index).filter((index) => index !== column);
    for (let pass = 0; pass < count && rest.length; pass += 1) {
      const total = sumOf(rest.map((index) => start[index]));
      const small = rest.filter((index) => (start[index] / total) * room < MIN_COLUMN_WIDTH);
      if (!small.length) {
        rest.forEach((index) => {
          widths[index] = (start[index] / total) * room;
        });
        break;
      }
      small.forEach((index) => {
        widths[index] = MIN_COLUMN_WIDTH;
      });
      room -= MIN_COLUMN_WIDTH * small.length;
      rest = rest.filter((index) => !small.includes(index));
    }
  }
  const rounded = widths.map(round);
  // 반올림으로 100을 넘으면 맞춘 칸에서 덜어 낸다
  const over = round(sumOf(rounded) - 100);
  if (over > 0) rounded[column] = round(rounded[column] - over);
  return rounded;
};

/**
 * 표 한 칸의 글이 줄바꿈 없이 들어가는 폭(px). 편집기 DOM 옆(본문 밖)에 본문 서식을 받는 숨은 표를 만들어 잰다.
 * 편집기 DOM 안에 넣으면 ProseMirror가 바뀐 것으로 보고 문서를 다시 읽는다.
 */
const measureColumnPx = (view, table, column) => {
  const host = view.dom.parentElement;
  if (!host) return null;
  const wrapper = document.createElement("div");
  wrapper.className = [...view.dom.classList].filter((name) => !name.startsWith("ProseMirror")).join(" ");
  wrapper.setAttribute("aria-hidden", "true");
  Object.assign(wrapper.style, { position: "absolute", left: "-100000px", top: "0", width: "auto", minHeight: "0", padding: "0", visibility: "hidden", pointerEvents: "none" });
  const probe = document.createElement("table");
  probe.className = table.className;
  probe.style.cssText = "width: auto !important; min-width: 0 !important; table-layout: auto !important; margin: 0 !important;";
  const body = document.createElement("tbody");
  for (const row of table.rows) {
    const cell = row.cells[column];
    if (!cell) continue;
    const clone = cell.cloneNode(true);
    clone.removeAttribute("colwidth");
    // 본문 서식의 칸 최소 폭(위룸 200px 등)은 잴 때만 푼다. 실제 표는 칸 너비 비율(colgroup)이 앞선다
    clone.style.cssText = "white-space: nowrap; width: auto !important; min-width: 0 !important; max-width: none !important;";
    clone.querySelectorAll("[contenteditable]").forEach((element) => element.removeAttribute("contenteditable"));
    const line = document.createElement("tr");
    line.appendChild(clone);
    body.appendChild(line);
  }
  probe.appendChild(body);
  wrapper.appendChild(probe);
  host.appendChild(wrapper);
  try {
    let widest = 0;
    for (const row of probe.rows) widest = Math.max(widest, row.cells[0].getBoundingClientRect().width);
    return widest;
  } finally {
    wrapper.remove();
  }
};

// 편집 화면: 표를 감싼 틀(.tableWrapper)은 Tiptap 것을 그대로 쓰고, 칸 너비만 비율로 덮어쓴다.
// 공개 화면 서식의 표 너비 규칙(!important)보다 앞서도록 인라인 !important로 준다.
class WidthTableView extends TableView {
  constructor(node, cellMinWidth, view, HTMLAttributes) {
    super(node, cellMinWidth, view, HTMLAttributes);
    this.applyWidths();
  }

  update(node) {
    if (!super.update(node)) return false;
    this.applyWidths();
    return true;
  }

  applyWidths() {
    const widths = this.node.attrs.colWidths;
    const { table, colgroup } = this;
    if (!widths) {
      table.removeAttribute("data-col-widths");
      table.style.removeProperty("table-layout");
      table.style.removeProperty("width");
      table.style.removeProperty("min-width");
      table.style.removeProperty("--table-cols");
      [...colgroup.children].forEach((col) => {
        col.style.width = "";
      });
      return;
    }
    const total = sumOf(widths);
    table.setAttribute("data-col-widths", widths.join(","));
    table.style.setProperty("width", `${total}%`, "important");
    // 휴대폰에서는 칸마다 최소 폭을 줘 좁게 짓눌리지 않고 옆으로 넘긴다 (--table-min은 MDRenderer.scss, 10/25 휴대폰 검토)
    table.style.setProperty("--table-cols", String(widths.length));
    table.style.setProperty("min-width", "var(--table-min, 0px)", "important");
    table.style.setProperty("table-layout", "fixed");
    [...colgroup.children].forEach((col, index) => {
      col.style.minWidth = "";
      col.style.width = widths[index] ? `${(widths[index] / total) * 100}%` : "";
    });
  }
}

/** 칸 너비(colWidths)를 들고 다니는 표. 저장할 때 표 윗줄에 숨은 메모를 붙인다. */
export const WidthTable = Table.extend({
  addOptions() {
    return { ...this.parent?.(), View: WidthTableView };
  },
  addAttributes() {
    return {
      ...this.parent?.(),
      colWidths: {
        default: null,
        rendered: false,
        parseHTML: (element) => {
          const widths = (element.getAttribute("data-col-widths") || "").split(",").filter(Boolean).map(Number);
          return isValidWidths(widths) ? widths : null;
        },
      },
    };
  },
  renderHTML({ node, HTMLAttributes }) {
    const widths = node.attrs.colWidths;
    if (!widths) return this.parent?.({ node, HTMLAttributes });
    const total = sumOf(widths);
    return [
      "table",
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        "data-col-widths": widths.join(","),
        style: `width: ${total}% !important; --table-cols: ${widths.length}; min-width: var(--table-min, 0px) !important; table-layout: fixed`,
      }),
      ["colgroup", {}, ...widths.map((width) => ["col", { style: `width: ${(width / total) * 100}%` }])],
      ["tbody", 0],
    ];
  },
  renderMarkdown(node, helpers, context) {
    const markdown = this.parent?.(node, helpers, context);
    const widths = node.attrs?.colWidths;
    // 메모와 표 사이에 빈 줄이 끼면 다시 열 때 표와 이어 읽지 않는다 (Tiptap 표 직렬화는 앞에 빈 줄을 붙인다)
    return widths?.length ? `${formatTableWidthsComment(widths)}\n${markdown.replace(/^\s*\n/, "")}` : markdown;
  },
});

const columnCountOf = (table) => table.firstChild?.childCount ?? 0;

// 맨 위 블록마다 그 안에 표가 있는지 기억한다 (2026-11-11). 표를 맞추는 플러그인 셋(칸 종류·칸 너비 수·너비 지우기)이
// 문서가 바뀔 때마다(글자마다) 문서 전체를 훑었다(3,000블록 합 약 0.65ms). 표가 없는 문서는 훑을 일이 없다.
// 노드는 바뀌지 않으므로 같은 블록이면 같은 답이라, 글자를 칠 때는 바뀐 블록 하나만 새로 본다.
const tableInBlock = new WeakMap();
const blockHasTable = (block) => {
  if (block.type.name === "table") return true;
  if (block.isTextblock || block.isLeaf) return false;
  let found = tableInBlock.get(block);
  if (found !== undefined) return found;
  found = false;
  block.descendants((node) => {
    if (found) return false;
    if (node.type.name === "table") found = true;
    return !found && !node.isTextblock;
  });
  tableInBlock.set(block, found);
  return found;
};
/** 문서 어디에든 표가 있는가 */
export const docHasTable = (doc) => {
  for (let index = 0; index < doc.childCount; index += 1) if (blockHasTable(doc.child(index))) return true;
  return false;
};

/**
 * 넣거나 지운 칸 번호. 표 편집 명령(prosemirror-tables)은 첫 행부터 칸을 넣고 지우므로,
 * 첫 단계가 고친 자리가 첫 행의 몇 번째 칸인지 본다. 알 수 없으면 열 전체를 비교하고, 그래도 모르면 null이다.
 */
export const changedColumnIndex = (transactions, oldTable, oldPos, table) => {
  const oldRow = oldTable.firstChild;
  const rowStart = oldPos + 2;
  const step = transactions.find((tr) => tr.docChanged)?.steps[0];
  if (typeof step?.from === "number" && step.from >= rowStart && step.from <= rowStart + oldRow.content.size) {
    let index = 0;
    oldRow.forEach((_cell, offset) => {
      if (rowStart + offset < step.from) index += 1;
    });
    return index;
  }
  const width = Math.min(oldRow.childCount, table.firstChild.childCount);
  const sameColumn = (i) => {
    for (let r = 0; r < Math.min(oldTable.childCount, table.childCount); r += 1) {
      const a = oldTable.child(r);
      const b = table.child(r);
      if (i >= a.childCount || i >= b.childCount || !a.child(i).eq(b.child(i))) return false;
    }
    return true;
  };
  for (let i = 0; i < width; i += 1) if (!sameColumn(i)) return i;
  return null;
};

// 끌고 있는 칸 경계를 보여주는 세로 막대 (한글의 칸 경계 안내선)
const createBar = () => {
  const bar = document.createElement("div");
  bar.className = "table-resize-bar";
  bar.hidden = true;
  const label = document.createElement("span");
  label.className = "table-resize-label";
  bar.appendChild(label);
  return { bar, label };
};

const tablePosAt = (view, tableElement) => {
  const $pos = view.state.doc.resolve(view.posAtDOM(tableElement, 0));
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if ($pos.node(depth).type.name === "table") return $pos.before(depth);
  }
  return null;
};

// 칸 너비 메모는 문서 맨 위 단계의 표에만 붙일 수 있다 (인용·목록·상자 안에서는 표와 이어 읽지 못한다)
const isTopLevelTable = (view, tableElement) => {
  try {
    const pos = tablePosAt(view, tableElement);
    return pos != null && view.state.doc.resolve(pos).depth === 0;
  } catch {
    return false;
  }
};

// 칸 경계 위에 마우스가 있으면 그 경계(왼쪽 칸 번호)를 돌려준다
// 위치로 찾는다: 표 오른쪽 끝 바로 바깥(마우스가 칸이 아니라 본문 위에 있을 때)도 잡히게 한다
const borderAt = (view, event) => {
  const { clientX: x, clientY: y } = event;
  for (const table of view.dom.querySelectorAll("table")) {
    if (!isTopLevelTable(view, table)) continue;
    const rect = table.getBoundingClientRect();
    if (y < rect.top || y > rect.bottom || x < rect.left || x > rect.right + HANDLE_WIDTH) continue;
    const cells = [...(table.rows[0]?.cells || [])];
    const border = cells.findIndex((cell) => Math.abs(cell.getBoundingClientRect().right - x) <= HANDLE_WIDTH);
    return border === -1 ? null : { table, border };
  }
  return null;
};

/** 지금 칸 너비(%). 아직 정하지 않은 표는 보이는 너비에서 잰다 (본문 폭을 채운 표는 합이 정확히 100) */
const currentWidths = (table, node, containerWidth) => {
  const widths = node.attrs.colWidths;
  if (widths && widths.length === columnCountOf(node)) return widths;
  const measured = [...table.rows[0].cells].map((cell) => (cell.getBoundingClientRect().width / containerWidth) * 100);
  const total = sumOf(measured) >= 99 ? 100 : round(sumOf(measured));
  const start = measured.map((width) => round((width / sumOf(measured)) * total));
  start[start.length - 1] = round(total - sumOf(start.slice(0, -1)));
  return start;
};

const resizeKey = new PluginKey("tableColumnResize");

// autoFit: 경계를 두 번 누르면 그 칸을 글 폭에 맞춘다 (엑셀처럼, 위룸). 끄면 칸 너비를 정하지 않은 처음 모양으로 되돌린다
const columnResizePlugin = ({ autoFit = false } = {}) => {
  let hover = null;
  let drag = null;
  let ui = null;

  const placeBar = (table, x, text) => {
    const rect = table.getBoundingClientRect();
    ui.bar.hidden = false;
    ui.bar.style.left = `${x}px`;
    ui.bar.style.top = `${rect.top}px`;
    ui.bar.style.height = `${rect.height}px`;
    ui.label.textContent = text || "";
    ui.label.hidden = !text;
  };

  const hideBar = (view) => {
    if (ui) ui.bar.hidden = true;
    view.dom.classList.remove("table-col-resizing");
    hover = null;
  };

  const borderX = (table, border) => table.rows[0].cells[border].getBoundingClientRect().right;

  const startDrag = (view, event) => {
    const { table, border } = hover;
    const tablePos = tablePosAt(view, table);
    const node = tablePos == null ? null : view.state.doc.nodeAt(tablePos);
    if (!node || node.type.name !== "table") return false;
    const containerWidth = table.parentElement.clientWidth || table.getBoundingClientRect().width;
    // 아직 정하지 않은 표는 지금 보이는 너비에서 시작한다 (본문 폭을 넘치면 본문 폭에 맞춘다)
    const start = currentWidths(table, node, containerWidth);
    drag = { table, border, tablePos, node, containerWidth, start, startX: event.clientX, widths: start.map(round), moved: false };
    const tableLeft = table.getBoundingClientRect().left;

    const onMove = (moveEvent) => {
      if (Math.abs(moveEvent.clientX - drag.startX) >= DRAG_THRESHOLD) drag.moved = true;
      if (!drag.moved) return;
      const delta = ((moveEvent.clientX - drag.startX) / drag.containerWidth) * 100;
      const widths = [...drag.start];
      const isLast = border === widths.length - 1;
      if (isLast) {
        // 표 오른쪽 끝: 마지막 칸이 늘고 줄며 표 전체 너비가 바뀐다 (본문 폭까지)
        const others = sumOf(widths) - widths[border];
        widths[border] = Math.min(Math.max(widths[border] + delta, MIN_COLUMN_WIDTH), 100 - others);
      } else {
        // 칸 사이 경계: 이웃한 두 칸이 나눠 가져 표 전체 너비는 그대로다
        const pair = widths[border] + widths[border + 1];
        widths[border] = round(Math.min(Math.max(widths[border] + delta, MIN_COLUMN_WIDTH), pair - MIN_COLUMN_WIDTH));
        widths[border + 1] = pair - widths[border];
      }
      drag.widths = widths.map(round);
      const x = tableLeft + (sumOf(drag.widths.slice(0, border + 1)) / 100) * drag.containerWidth;
      const text = isLast ? `표 너비 ${round(sumOf(drag.widths))}%` : `${drag.widths[border]}% | ${drag.widths[border + 1]}%`;
      placeBar(table, x, text);
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      const { tablePos: pos, node: target, widths, moved } = drag;
      drag = null;
      hideBar(view);
      const current = view.state.doc.nodeAt(pos);
      if (!moved || current !== target || widths.join() === (target.attrs.colWidths || []).join()) return;
      view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...target.attrs, colWidths: widths }));
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
    placeBar(table, borderX(table, border), "");
    return true;
  };

  return new Plugin({
    key: resizeKey,
    view(editorView) {
      ui = createBar();
      document.body.appendChild(ui.bar);
      return {
        destroy() {
          ui.bar.remove();
          ui = null;
          editorView.dom.classList.remove("table-col-resizing");
        },
      };
    },
    props: {
      handleDOMEvents: {
        mousemove(view, event) {
          if (drag || !view.editable) return false;
          const found = borderAt(view, event);
          if (!found) {
            if (hover) hideBar(view);
            return false;
          }
          hover = found;
          view.dom.classList.add("table-col-resizing");
          placeBar(found.table, borderX(found.table, found.border), "");
          return false;
        },
        mouseleave(view) {
          if (!drag && hover) hideBar(view);
          return false;
        },
        mousedown(view, event) {
          if (!hover || event.button !== 0 || !view.editable) return false;
          event.preventDefault();
          return startDrag(view, event);
        },
        dblclick(view, event) {
          const found = borderAt(view, event);
          if (!found || !view.editable) return false;
          const pos = tablePosAt(view, found.table);
          const node = pos == null ? null : view.state.doc.nodeAt(pos);
          if (!node || node.type.name !== "table") return false;
          if (autoFit) {
            // 엑셀처럼: 경계 왼쪽 칸을 그 칸에서 가장 긴 글 폭에 맞춘다
            const { table, border } = found;
            const containerWidth = table.parentElement.clientWidth || table.getBoundingClientRect().width;
            const px = measureColumnPx(view, table, border);
            if (!px || !containerWidth) return false;
            event.preventDefault();
            const start = currentWidths(table, node, containerWidth);
            // 반올림·글꼴 그리기 차이로 마지막 글자가 다음 줄로 넘어가지 않게 2px 여유
            const widths = fitColumnWidths(start, border, ((px + 2) / containerWidth) * 100);
            if (widths.join() !== (node.attrs.colWidths || []).join()) view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, colWidths: widths }));
            return true;
          }
          // 경계를 두 번 누르면 칸 너비를 정하지 않은 처음 모양으로 되돌린다
          if (!node.attrs.colWidths) return false;
          event.preventDefault();
          view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, colWidths: null }));
          return true;
        },
      },
    },
  });
};

// 칸을 넣거나 지우면 너비 목록도 칸 수에 맞춘다
const columnSyncPlugin = () =>
  new Plugin({
    appendTransaction: (transactions, oldState, state) => {
      if (!transactions.some((tr) => tr.docChanged) || !docHasTable(state.doc)) return null;
      let tr = null;
      state.doc.descendants((node, pos) => {
        if (node.type.name !== "table") return !node.isTextblock;
        const widths = node.attrs.colWidths;
        const count = columnCountOf(node);
        if (!widths || widths.length === count) return false;
        let oldPos = pos;
        for (let i = transactions.length - 1; i >= 0; i -= 1) oldPos = transactions[i].mapping.invert().map(oldPos);
        const oldTable = oldState.doc.nodeAt(oldPos);
        const index =
          oldTable?.type.name === "table" && columnCountOf(oldTable) === widths.length
            ? changedColumnIndex(transactions, oldTable, oldPos, node)
            : null;
        tr = tr || state.tr;
        tr.setNodeMarkup(pos, undefined, { ...node.attrs, colWidths: resizeWidthsForColumns(widths, count, index) });
        return false;
      });
      return tr;
    },
  });

/**
 * 칸 너비 메모를 남길 수 없는 표의 너비를 지운다.
 * - 인용·목록·상자 안으로 옮긴 표: 메모가 그 블록 안에 들어가 다시 열 때 블록 전체가 원문 블록이 된다
 * - 너비를 쓰지 않는 문서(allowed=false, HTML 문서): 다른 창에서 붙여 넣은 표의 너비가 HTML 주석으로 남는다
 */
export const widthCleanupPlugin = (allowed) =>
  new Plugin({
    appendTransaction: (transactions, _oldState, state) => {
      if (!transactions.some((tr) => tr.docChanged) || !docHasTable(state.doc)) return null;
      let tr = null;
      state.doc.descendants((node, pos) => {
        if (node.type.name !== "table") return !node.isTextblock;
        if (node.attrs.colWidths && (!allowed || state.doc.resolve(pos).depth > 0)) {
          tr = tr || state.tr;
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, colWidths: null });
        }
        return false;
      });
      return tr;
    },
  });

export const TableWidthCleanup = Extension.create({
  name: "tableWidthCleanup",
  addOptions() {
    return { allowed: true };
  },
  addProseMirrorPlugins() {
    return [widthCleanupPlugin(this.options.allowed)];
  },
});

/** 편집 화면용: 칸 경계 끌기와 칸 수 맞추기. 표 편집(prosemirror-tables)보다 먼저 마우스를 받는다. */
export const TableColumnResize = Extension.create({
  name: "tableColumnResize",
  priority: 200,
  addOptions() {
    return { autoFit: false };
  },
  addProseMirrorPlugins() {
    return [columnResizePlugin({ autoFit: this.options.autoFit }), columnSyncPlugin()];
  },
});
