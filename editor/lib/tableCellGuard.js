// 표 칸 안에는 글 줄(문단)과 그림만 둔다.
// 마크다운 표 칸에는 한 줄 글만 들어간다(줄바꿈은 <br>). 칸 안에서 "- ", "## ", "1. ", ``` 를 치거나 목록·제목을 붙여 넣으면
// 칸 안에 목록·제목·코드가 생겼고, 저장하면 기호가 사라지거나("나<br>제목") 글자가 되어 다시 열 때 모양이 달라졌다 (10/28 블록 점검).
// - 자동 서식(입력 규칙)이 칸 안에 블록을 만들면 그 변환을 막는다. 친 글자는 그대로 남는다.
// - 붙여넣기·끌어 놓기 등으로 칸 안에 블록이 들어오면 줄마다 문단으로 평평하게 편다 (저장하면 <br> 줄).
// 함께 쓰기에서 남의 변경은 고치지 않는다 (두 사람이 같은 것을 고치면 문단이 두 번 생긴다). 고친 사람 쪽에서 한 번만 편다.
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { splitBlock } from "@tiptap/pm/commands";
import { isRemoteChange } from "./remoteChanges";

const CELL_TYPES = new Set(["tableCell", "tableHeader"]);
// 칸 안에 그대로 둘 블록: 문단, 크기 있는 그림 (imageSize.js CellImageMarkdown)
const CELL_BLOCKS = new Set(["paragraph", "image"]);
const LIST_TYPES = new Set(["bulletList", "orderedList", "taskList"]);
const ITEM_TYPES = new Set(["listItem", "taskItem"]);

export const cellBlockGuardKey = new PluginKey("cellBlockGuard");

/** 칸 안에 두면 안 되는 블록 수 (칸 바로 아래 자식만 본다. 그 안은 통째로 펴진다) */
const strayBlocks = (cell) => {
  let count = 0;
  cell?.forEach((child) => {
    if (!CELL_BLOCKS.has(child.type.name)) count += 1;
  });
  return count;
};

/** 위치를 감싼 가장 바깥 표 칸 { pos, node }. 칸 밖이면 null */
const outerCellAt = (doc, pos) => {
  const $pos = doc.resolve(Math.max(0, Math.min(pos, doc.content.size)));
  for (let depth = 1; depth <= $pos.depth; depth += 1) {
    if (CELL_TYPES.has($pos.node(depth).type.name)) return { pos: $pos.before(depth), node: $pos.node(depth) };
  }
  return null;
};

/** 글 블록의 글자·줄바꿈을 문단으로 (서식은 문단이 받을 수 있는 만큼) */
const paragraphOf = (schema, node, prefix = "") => {
  const { paragraph } = schema.nodes;
  let content = node.content;
  if (prefix) content = content.addToStart(schema.text(prefix));
  try {
    const result = paragraph.create(null, content);
    result.check();
    return result;
  } catch {
    const text = prefix + node.textContent;
    return paragraph.create(null, text ? schema.text(text) : null);
  }
};

/** 줄마다 글자 문단 */
const textLines = (schema, text) =>
  String(text || "")
    .split("\n")
    .map((line) => schema.nodes.paragraph.create(null, line ? schema.text(line) : null));

/** 목록 항목 앞에 붙일 기호 (번호 목록은 번호, 할 일은 [ ]·[x]) */
const itemMarker = (list, item, index) => {
  if (item.type.name === "taskItem") return item.attrs.plain ? "- " : item.attrs.checked ? "[x] " : "[ ] ";
  if (list?.type.name === "orderedList") return `${(Number(list.attrs.start) || 1) + index}. `;
  return "- ";
};

/**
 * 칸 안에 들어온 블록을 칸에 둘 수 있는 블록(문단·그림)들로 편다.
 * 제목·인용 등은 글자만 문단으로, 코드는 줄마다 문단으로, 목록 항목은 기호(-, 1., [ ])를 글자로 앞에 붙인다.
 * 원문 블록은 원문 줄을 글자로 남기고, 글이 없는 블록(가로줄 등)은 뺀다.
 */
export const flattenCellBlock = (schema, node, prefix = "") => {
  const name = node.type.name;
  if (CELL_BLOCKS.has(name)) return prefix && name === "paragraph" ? [paragraphOf(schema, node, prefix)] : [node];
  if (node.isTextblock) {
    if (node.type.spec.code) {
      const lines = textLines(schema, node.textContent);
      if (prefix) lines[0] = paragraphOf(schema, lines[0], prefix);
      return lines;
    }
    return [paragraphOf(schema, node, prefix)];
  }
  if (node.isLeaf) {
    const text = node.attrs?.source ?? node.attrs?.src ?? "";
    return text ? textLines(schema, prefix + text) : [];
  }
  const lines = [];
  node.forEach((child, _offset, index) => {
    const marker = ITEM_TYPES.has(child.type.name) ? itemMarker(LIST_TYPES.has(name) ? node : null, child, index) : "";
    // 항목 기호는 항목 첫 줄에만, 바깥에서 받은 기호는 첫 자식에만
    const childLines = flattenCellBlock(schema, child, index === 0 ? prefix + marker : marker);
    lines.push(...childLines);
  });
  return lines;
};

/**
 * 칸 하나의 블록을 편 트랜잭션 단계들을 tr에 더한다. 바꿨으면 true.
 * 칸에 둘 수 없는 블록만 바꾼다 (칸 전체를 바꾸면 그 칸의 다른 줄에 있던 커서가 칸 끝으로 튀었다).
 */
const flattenCell = (tr, cellPos) => {
  const cell = tr.doc.nodeAt(cellPos);
  if (!cell || !strayBlocks(cell)) return false;
  const { schema } = tr.doc.type;
  const stray = [];
  cell.forEach((child, offset) => {
    if (!CELL_BLOCKS.has(child.type.name)) stray.push({ child, from: cellPos + 1 + offset, lines: flattenCellBlock(schema, child) });
  });
  // 칸이 비지 않게: 남는 줄이 하나도 없으면 첫 블록 자리에 빈 줄 하나
  const kept = cell.childCount - stray.length + stray.reduce((sum, item) => sum + item.lines.length, 0);
  if (!kept) stray[0].lines = [schema.nodes.paragraph.create()];
  // 뒤 블록부터 (앞 블록 위치가 흔들리지 않게)
  for (const { child, from, lines } of stray.reverse()) {
    if (lines.length) tr.replaceWith(from, from + child.nodeSize, lines);
    else tr.delete(from, from + child.nodeSize);
  }
  return true;
};

/** 이 거래들이 바꾼 범위 안(또는 그 범위를 감싼) 표 칸 위치들 (가장 바깥 칸만, 새 문서 기준) */
const touchedCells = (transactions, doc) => {
  const ranges = [];
  transactions.forEach((tr, index) => {
    if (!tr.docChanged) return;
    // 뒤 거래들의 mapping으로 새 문서 위치로 옮긴다
    const after = transactions.slice(index + 1).filter((next) => next.docChanged);
    tr.mapping.maps.forEach((map, mapIndex) => {
      map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
        let from = newStart;
        let to = newEnd;
        for (const rest of tr.mapping.maps.slice(mapIndex + 1)) {
          from = rest.map(from, -1);
          to = rest.map(to, 1);
        }
        for (const next of after) {
          from = next.mapping.map(from, -1);
          to = next.mapping.map(to, 1);
        }
        ranges.push({ from: Math.min(from, to), to: Math.max(from, to) });
      });
    });
  });
  const cells = new Set();
  for (const { from, to } of ranges) {
    for (const at of [from, to]) {
      const cell = outerCellAt(doc, at);
      if (cell) cells.add(cell.pos);
    }
    doc.nodesBetween(Math.max(0, from), Math.min(to, doc.content.size), (node, pos) => {
      if (!CELL_TYPES.has(node.type.name)) return !node.isTextblock;
      const outer = outerCellAt(doc, pos + 1);
      cells.add(outer ? outer.pos : pos);
      return false;
    });
  }
  return [...cells].sort((a, b) => b - a);
};

/** 표 칸 안에서 Enter: 글자 문단 안 ```·~~~ 줄도 그냥 새 줄로 (코드 블록으로 바꾸는 규칙이 막혀 아무 일도 없지 않게) */
const FENCE_LINE = /^\s*(?:`{3,}|~{3,})/;

export const CellBlockGuard = Extension.create({
  name: "cellBlockGuard",
  // 코드 블록 입력 규칙의 Enter(우선순위 100)보다 먼저
  priority: 1050,
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { state } = editor;
        const { $from, empty } = state.selection;
        if (!empty || !$from.parent.isTextblock || $from.parent.type.spec.code || !outerCellAt(state.doc, $from.pos)) return false;
        if (!FENCE_LINE.test($from.parent.textBetween(0, $from.parentOffset, "\n", "￼"))) return false;
        return splitBlock(state, editor.view.dispatch);
      },
    };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: cellBlockGuardKey,
        // 자동 서식(입력 규칙)이 칸 안에 목록·제목·코드·인용·가로줄을 만들면 막는다. 바로 앞 거래로 친 글자는 그대로 남는다
        filterTransaction(tr, state) {
          if (!tr.docChanged || !tr.getMeta("inputRule")) return true;
          const before = outerCellAt(state.doc, state.selection.from);
          if (!before) return true;
          const after = outerCellAt(tr.doc, tr.mapping.map(before.pos, 1) + 1);
          return !after || strayBlocks(after.node) <= strayBlocks(before.node);
        },
        // 붙여넣기·끌어 놓기·명령으로 칸 안에 들어온 블록은 펴 둔다
        appendTransaction(transactions, _oldState, newState) {
          const local = transactions.filter((tr) => tr.docChanged && !isRemoteChange(tr) && !tr.getMeta(cellBlockGuardKey));
          if (!local.length) return null;
          // 한글 조합 중에는 펴지 않는다 (칸을 고치면 조합이 끊겨 글자가 두 번 들어가거나 사라진다). 조합이 끝난 뒤 다음 입력에서 편다
          if (transactions.some((tr) => tr.getMeta("composition"))) return null;
          const cells = touchedCells(transactions, newState.doc);
          if (!cells.length) return null;
          const tr = newState.tr;
          let changed = false;
          // 뒤 칸부터 (앞 칸 위치가 흔들리지 않게)
          for (const pos of cells) changed = flattenCell(tr, pos) || changed;
          return changed ? tr.setMeta(cellBlockGuardKey, true) : null;
        },
      }),
    ];
  },
});
