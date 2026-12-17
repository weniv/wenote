// 블록 선택: 블록을 통째로 골라 파랗게 칠하고, Delete·Backspace로 지우고, 복사·잘라내기한다.
// - 핸들(⋮⋮)을 누르면 그 블록이 골라진다. Shift를 누른 채 다른 블록의 핸들을 누르면 그 사이 블록까지 넓힌다.
// - 글 바깥(왼쪽·오른쪽 여백, 마지막 블록 아래)에서 끌면 사각형에 걸친 블록들이 골라진다 (components/blockSelectBox.js).
// 고른 블록은 글자 선택과 따로 이 플러그인 상태에 둔다. 함께 쓰기(협업)에서 남의 변경이 와도 위치를 따라간다.
// 단위는 끌어 옮기기와 같은 행(lib/blockMove.js의 rowsOf): 상자(문서·인용·콜아웃) 안의 블록, 목록 항목.
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { Fragment, Slice } from "@tiptap/pm/model";
import { CONTAINER_TYPES, convertForParent, copyOfBlock, LIST_TYPES, rowsOf } from "./blockMove";

export const blockSelectionKey = new PluginKey("blockSelection");

/** 지금 고른 블록(행) 위치들. 없으면 null */
export const selectedRows = (state) => blockSelectionKey.getState(state)?.rows || null;

/** 다른 고른 행 안에 든 행은 뺀다 (항목을 고르면 하위 항목은 함께 따라간다) */
export const topMostRows = (doc, positions) => {
  const sorted = [...new Set(positions)].filter((pos) => doc.nodeAt(pos)).sort((a, b) => a - b);
  const result = [];
  let coverEnd = -1;
  for (const pos of sorted) {
    if (pos < coverEnd) continue;
    result.push(pos);
    coverEnd = pos + doc.nodeAt(pos).nodeSize;
  }
  return result;
};

/** 문서 순서로 a 행과 b 행 사이(양끝 포함)의 행들 (Shift로 넓히기) */
export const rowsBetween = (doc, a, b) => {
  const from = Math.min(a, b);
  const to = Math.max(a, b);
  return topMostRows(
    doc,
    rowsOf(doc)
      .map((row) => row.pos)
      .filter((pos) => pos >= from && pos <= to),
  );
};

/** 행들을 고르는 트랜잭션 (빈 배열이면 고른 것을 푼다) */
export const setBlockSelection = (tr, rows) => tr.setMeta(blockSelectionKey, { rows: rows?.length ? topMostRows(tr.doc, rows) : null });

const isList = (node) => LIST_TYPES.has(node.type.name);
// 문서가 아닌 상자(인용·콜아웃). 하위 페이지 카드 묶음은 카드를 다 지워도 빈 묶음으로 남긴다(+ 새 페이지로 다시 채운다)
const isBox = (node) => node.type.name !== "doc" && node.type.name !== "subpageCards" && CONTAINER_TYPES.has(node.type.name);

/**
 * 고른 행들을 지우는 트랜잭션. 행만 담은 목록·상자가 비면 그것도 지운다(빈 목록·빈 상자를 남기지 않는다).
 * 지운 자리에 커서를 둔다. 글을 쓸 자리가 하나도 남지 않으면 빈 문단을 하나 둔다.
 */
export const deleteRows = (state, rows) => {
  const { doc, schema } = state;
  const targets = topMostRows(doc, rows);
  if (!targets.length) return null;
  // 지울 범위: 같은 상위 안에서 이웃한 행은 한 범위로 묶는다. 상위의 행을 모두 지우면 상위째 지운다.
  const ranges = [];
  for (const pos of targets) {
    const node = doc.nodeAt(pos);
    const last = ranges[ranges.length - 1];
    if (last && last.to === pos && doc.resolve(pos).parent === doc.resolve(last.from).parent) last.to = pos + node.nodeSize;
    else ranges.push({ from: pos, to: pos + node.nodeSize });
  }
  const widened = ranges.map(({ from, to }) => {
    let $from = doc.resolve(from);
    while ($from.depth > 0 && (isList($from.parent) || isBox($from.parent)) && from === $from.start() && to === $from.end()) {
      from = $from.before();
      to = $from.after();
      $from = doc.resolve(from);
    }
    return { from, to };
  });
  const tr = state.tr;
  for (const { from, to } of [...widened].reverse()) tr.delete(from, to);
  // 글을 쓸 자리(글 블록)가 없으면 맨 앞에 빈 문단
  let hasTextblock = false;
  tr.doc.descendants((node) => {
    if (node.isTextblock) hasTextblock = true;
    return !hasTextblock;
  });
  if (!hasTextblock) tr.insert(0, schema.nodes.paragraph.create());
  const at = Math.min(tr.mapping.map(widened[0].from, -1), tr.doc.content.size);
  tr.setSelection(TextSelection.near(tr.doc.resolve(at), at > 0 ? -1 : 1));
  setBlockSelection(tr, null);
  return tr.scrollIntoView();
};

/**
 * 고른 행 여럿을 한꺼번에 candidate 자리(blockMove.js dropCandidates)로 옮기는 트랜잭션. 옮길 수 없거나 바뀌지 않으면 null.
 * 핸들로 끄는 블록이 고른 블록 중 하나일 때 쓴다 (10/28 위룸 회의 '블럭 동시 선택 이동'). 순서는 문서 순서 그대로,
 * 모양은 한 블록 옮기기처럼 넣을 자리에 맞춘다(목록 안이면 항목, 상자 안이면 문단). 하나라도 못 넣으면 옮기지 않는다.
 * copy: 옮기지 않고 복제본을 넣는다 (Alt를 누른 채 끌기, blockMove.js moveBlock과 같다).
 */
export const moveRows = (state, rows, candidate, { copy = false } = {}) => {
  if (!candidate) return null;
  const { doc, schema } = state;
  const targets = topMostRows(doc, rows);
  if (!targets.length) return null;
  const parentType = candidate.newList || candidate.parentType;
  const pieces = [];
  for (const pos of targets) {
    const node = doc.nodeAt(pos);
    const piece = convertForParent(schema, copy ? copyOfBlock(node) : node, parentType);
    if (!piece) return null;
    pieces.push(piece);
  }
  // 고른 행 안(또는 그 사이 빈 목록) 자리로는 옮기지 않는다
  if (targets.some((pos) => candidate.pos > pos && candidate.pos < pos + doc.nodeAt(pos).nodeSize)) return null;
  let content = pieces.reduce((all, piece) => all.append(piece), Fragment.empty);
  if (candidate.newList) content = Fragment.from(schema.nodes[candidate.newList].create(null, content));
  // 복제(Alt+끌기)는 원래 블록을 두고 그 자리에 복제본만 넣는다
  const removed = copy ? state.tr : deleteRows(state, targets);
  if (!removed) return null;
  // 지운 범위 한가운데 놓을 자리가 있었으면(지우며 사라짐) 옮기지 않는다. 지운 범위 바로 앞뒤(목록 전체를 골라
  // 목록 바로 아래 '바깥'에 놓기 등)는 지운 자리로 모인 그 자리에 놓는다 (전에는 지워진 것으로 보아 아무 일도 없었다)
  const mapped = removed.mapping.mapResult(candidate.pos, -1);
  if (mapped.deletedAcross) return null;
  try {
    removed.insert(mapped.pos, content);
    removed.doc.check();
  } catch {
    return null;
  }
  // 옮긴 블록들을 계속 골라 둔다 (이어서 다시 끌거나 지울 수 있게)
  const moved = [];
  let at = mapped.pos;
  content.forEach((node) => {
    if (LIST_TYPES.has(node.type.name) && candidate.newList) node.forEach((item, offset) => moved.push(at + 1 + offset));
    else moved.push(at);
    at += node.nodeSize;
  });
  removed.setSelection(TextSelection.near(removed.doc.resolve(Math.min(mapped.pos + 1, removed.doc.content.size))));
  setBlockSelection(removed, moved);
  return removed;
};

/**
 * 고른 행들을 한 조각(slice)으로: 첫 행 시작부터 마지막 행 끝까지.
 * 같은 목록의 항목들이면 그 목록으로 감싼다 (번호 목록은 고른 첫 항목 번호부터). 항목만 담으면 글자 판에 '-'·번호가 빠졌다.
 */
export const sliceOfRows = (doc, rows) => {
  const first = rows[0];
  const last = rows[rows.length - 1];
  const slice = doc.slice(first, last + doc.nodeAt(last).nodeSize);
  const $first = doc.resolve(first);
  const list = $first.parent;
  if (!LIST_TYPES.has(list.type.name) || doc.resolve(last).parent !== list) return slice;
  const attrs = list.type.name === "orderedList" ? { ...list.attrs, start: (Number(list.attrs.start) || 1) + $first.index() } : list.attrs;
  return new Slice(Fragment.from(list.type.create(attrs, slice.content)), slice.openStart, slice.openEnd);
};

// Tab·Shift+Tab은 고른 블록을 들여쓰고 내어쓴다 (blockIndent.js). 고른 것을 그대로 둔다.
const KEEP_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "Tab"]);

export const BlockSelection = Extension.create({
  name: "blockSelection",

  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: blockSelectionKey,
        state: {
          init: () => ({ rows: null }),
          apply(tr, value, _old, newState) {
            const meta = tr.getMeta(blockSelectionKey);
            if (meta) return { rows: meta.rows };
            if (!value.rows || !tr.docChanged) return value;
            // 남의 변경(협업)·되돌리기 등으로 문서가 바뀌면 위치를 따라가고, 지워진 행은 뺀다
            const rows = value.rows
              .map((pos) => tr.mapping.mapResult(pos, 1))
              .filter((result) => !result.deleted && newState.doc.nodeAt(result.pos))
              .map((result) => result.pos);
            return { rows: rows.length ? topMostRows(newState.doc, rows) : null };
          },
        },
        props: {
          decorations(state) {
            const rows = selectedRows(state);
            if (!rows) return null;
            return DecorationSet.create(
              state.doc,
              rows.map((pos) => Decoration.node(pos, pos + state.doc.nodeAt(pos).nodeSize, { class: "block-selected" })),
            );
          },
          attributes: (state) => (selectedRows(state) ? { class: "has-block-selection" } : {}),
          handleKeyDown(view, event) {
            const rows = selectedRows(view.state);
            if (!rows) return false;
            if (event.key === "Escape") {
              view.dispatch(setBlockSelection(view.state.tr, null));
              return true;
            }
            if ((event.key === "Delete" || event.key === "Backspace") && view.editable) {
              const tr = deleteRows(view.state, rows);
              if (tr) view.dispatch(tr);
              return true;
            }
            // 복사·잘라내기(Ctrl/Cmd+C·X)와 보조 키만 누른 것은 고른 것을 둔다. 다른 키는 고른 것을 풀고 평소대로.
            if (KEEP_KEYS.has(event.key) || ((event.ctrlKey || event.metaKey) && /^[cx]$/i.test(event.key))) return false;
            view.dispatch(setBlockSelection(view.state.tr, null));
            return false;
          },
          handleDOMEvents: {
            // 본문을 누르면 고른 것을 푼다 (핸들·여백 끌기는 본문 밖에서 시작한다)
            mousedown(view) {
              if (selectedRows(view.state)) view.dispatch(setBlockSelection(view.state.tr, null));
              return false;
            },
            copy: (view, event) => copyRows(view, event, false),
            cut: (view, event) => copyRows(view, event, true),
          },
        },
      }),
    ];
  },
});

/** 고른 블록을 클립보드로 (편집기의 복사와 같은 모양: HTML + 마크다운 글). 잘라내기면 지운다 */
const copyRows = (view, event, cut) => {
  const rows = selectedRows(view.state);
  if (!rows || !event.clipboardData) return false;
  const slice = sliceOfRows(view.state.doc, rows);
  const { dom, text } = view.serializeForClipboard(slice);
  event.preventDefault();
  event.clipboardData.clearData();
  event.clipboardData.setData("text/html", dom.innerHTML);
  event.clipboardData.setData("text/plain", text);
  if (cut && view.editable) {
    const tr = deleteRows(view.state, rows);
    if (tr) view.dispatch(tr.setMeta("uiEvent", "cut"));
  }
  return true;
};
