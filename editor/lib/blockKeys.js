// 키보드로 블록 옮기기·복제
// - Ctrl+Shift+↑/↓ (Mac은 Cmd): 커서가 있는 블록을 위·아래 블록과 자리를 바꾼다. 목록에서는 항목 하나(하위 항목 포함)가 단위다.
// - Ctrl+D (Mac은 Cmd+D): 커서가 있는 블록을 바로 아래에 하나 더 만든다.
// 커서는 옮긴(만든) 블록 안의 같은 자리에 둔다. 단위는 끌어 옮기기(blockMove.js)의 행과 같다.
import { Extension } from "@tiptap/core";
import { Fragment, Slice } from "@tiptap/pm/model";
import { NodeSelection, Selection, TextSelection } from "@tiptap/pm/state";
import { CONTAINER_TYPES, freshNode, ITEM_TYPES } from "./blockMove";
import { withoutMemoMarks } from "./memos";

// 블록 복제(Ctrl+D·블록 메뉴 '복제') 거래에 다는 메타. 쓰는 곳이 복제를 알아본다
// (위룸: 하위 페이지 블록을 복제하면 그 페이지도 새로 복제한다. 메타가 없으면 같은 페이지 링크가 한 줄 더 생길 뿐이다)
export const BLOCK_DUPLICATE_META = "blockKeys$duplicate";

/** pos의 노드가 옮기는 단위(행)인가: 목록 항목, 또는 문서·인용·상자 바로 아래 블록 */
const isRowAt = (doc, pos) => {
  const $pos = doc.resolve(pos);
  const node = $pos.nodeAfter;
  return Boolean(node) && (ITEM_TYPES.has(node.type.name) || CONTAINER_TYPES.has($pos.parent.type.name));
};

/** 커서가 있는 블록(행)의 위치. 목록이면 가장 안쪽 항목, 아니면 문서·인용·상자 바로 아래 블록 */
export const currentBlockPos = (selection) => {
  // 블록을 통째로 고른 때(그림 등)는 그 블록이 행일 때만 그 자리. 목록 항목 안 문단을 고른 때는 그 항목이 행이다.
  if (selection instanceof NodeSelection && selection.node.isBlock && isRowAt(selection.$from.doc, selection.from)) return selection.from;
  const { $from } = selection;
  for (let depth = $from.depth; depth >= 1; depth -= 1) {
    const node = $from.node(depth);
    if (ITEM_TYPES.has(node.type.name)) return $from.before(depth);
    if (CONTAINER_TYPES.has($from.node(depth - 1).type.name)) return $from.before(depth);
  }
  return null;
};

/**
 * 블록을 옮긴 뒤 선택을 되살린다. 선택이 옮긴 블록 안에만 있었으면 같은 자리(블록 시작에서의 거리)로,
 * 블록 밖까지 걸쳐 있었거나 글자 선택이 아니면(표 칸 선택 등) 옮긴 블록 안 가까운 자리로.
 */
const keepSelection = (tr, selection, oldPos, size, newPos) => {
  const inside = (pos) => pos >= oldPos && pos <= oldPos + size;
  const shift = newPos - oldPos;
  if (selection instanceof NodeSelection && selection.from === oldPos) return tr.setSelection(NodeSelection.create(tr.doc, newPos));
  if (selection instanceof TextSelection && inside(selection.anchor) && inside(selection.head)) {
    return tr.setSelection(TextSelection.create(tr.doc, selection.anchor + shift, selection.head + shift));
  }
  return tr.setSelection(Selection.near(tr.doc.resolve(newPos + 1)));
};

/**
 * 커서가 있는 블록을 direction(-1 위, 1 아래)으로 한 칸 옮기는 트랜잭션. 옮길 수 없으면 null.
 * 같은 상위 안에서만 옮긴다 (목록 첫 항목을 위로 올려도 목록 밖으로 나가지 않는다).
 */
export const moveBlockBy = (state, direction) => {
  const pos = currentBlockPos(state.selection);
  if (pos === null) return null;
  const $pos = state.doc.resolve(pos);
  const node = $pos.nodeAfter;
  const index = $pos.index();
  const parent = $pos.parent;
  const target = parent.maybeChild(index + direction);
  // 문서 끝의 숨은 메모 보관함과는 자리를 바꾸지 않는다
  if (!node || !target || target.type.name === "memoStore") return null;
  const tr = state.tr.delete(pos, pos + node.nodeSize);
  const insertAt = direction < 0 ? pos - target.nodeSize : pos + target.nodeSize;
  tr.insert(insertAt, node);
  return keepSelection(tr, state.selection, pos, node.nodeSize, insertAt).scrollIntoView();
};

/**
 * 복제할 블록의 내용: 하위까지 새 객체로 만들고 메모 표시를 뺀다 (Ctrl+D·블록 메뉴 '복제').
 * 같은 노드 객체를 그대로 한 번 더 넣으면(빈 줄·그림·구분선처럼 고칠 글이 없는 블록) 함께 쓰는 문서에서
 * y-tiptap이 편집기를 다시 맞출 때마다 그 블록을 Yjs에서 지우고 다시 만들었다 — 화면이 갱신될 때마다(글자 하나·커서
 * 하나에도) 남에게 변경이 나가고, 남이 그 블록에 친 글이 지워진 블록으로 들어가 사라지고, 연결이 늦을 때는 화면이
 * 'Maximum update depth exceeded'로 멈췄다 (2026-11-11, 재현 room-collab-261029/repro/min-p1-21.json).
 */
export const duplicateContent = (node) => withoutMemoMarks(Fragment.from(freshNode(node)));

/**
 * 편집기 안에서 끌어 온 조각(view.dragging.slice)이면 하위까지 새 객체로 만든 조각을, 아니면 받은 조각 그대로 (ContentEditor transformPasted).
 * Ctrl+끌어 복사(윈도 Ctrl, 맥 Alt)는 고른 자리의 조각(selection.content())을 그대로 넣어, 통째로 든 빈 줄·그림·구분선이
 * Ctrl+D와 같은 까닭(같은 노드 객체가 문서에 두 번)으로 함께 쓰는 문서에서 Yjs에 끝없이 다시 쓰였다 (2026-11-11 독립 검토 지적 1).
 * 끌어 옮기기도 같은 길을 지나지만 원래 자리가 지워지므로 새 객체여도 결과가 같다. 붙여넣기(HTML·글자)는 이미 새 객체라 건드리지 않는다.
 */
export const freshDraggedSlice = (slice, view) => {
  if (!slice || view?.dragging?.slice !== slice) return slice;
  const children = [];
  slice.content.forEach((child) => children.push(freshNode(child)));
  return new Slice(Fragment.fromArray(children), slice.openStart, slice.openEnd);
};

/** 커서가 있는 블록을 바로 아래에 하나 더 만드는 트랜잭션. 커서는 새 블록으로 간다. 메모는 따라가지 않는다. */
export const duplicateBlock = (state) => {
  const pos = currentBlockPos(state.selection);
  if (pos === null) return null;
  const node = state.doc.nodeAt(pos);
  if (!node) return null;
  const end = pos + node.nodeSize;
  const tr = state.tr.insert(end, duplicateContent(node)).setMeta(BLOCK_DUPLICATE_META, true);
  return keepSelection(tr, state.selection, pos, node.nodeSize, end).scrollIntoView();
};

const run = (make) => ({ editor }) => {
  if (!editor.isEditable) return false;
  const tr = make(editor.state);
  if (!tr) return true; // 맨 위·맨 아래에서는 아무 일도 하지 않는다 (브라우저의 선택 넓히기로 넘기지 않는다)
  editor.view.dispatch(tr);
  return true;
};

const ITEM_NAMES = new Set(["listItem", "taskItem"]);

/** 커서 앞(dir -1)·뒤(1)의 이웃 블록과 맞닿은 자리 (prosemirror-commands의 findCutBefore·findCutAfter와 같다) */
const cutAround = ($pos, dir) => {
  if ($pos.parent.type.spec.isolating) return null;
  for (let depth = $pos.depth - 1; depth >= 0; depth -= 1) {
    const parent = $pos.node(depth);
    if (dir < 0 ? $pos.index(depth) > 0 : $pos.index(depth) + 1 < parent.childCount) {
      return $pos.doc.resolve(dir < 0 ? $pos.before(depth + 1) : $pos.after(depth + 1));
    }
    if (parent.type.spec.isolating) break;
  }
  return null;
};

/**
 * 글 줄 맨 앞 Backspace(dir -1)·맨 끝 Delete(1)가 이웃 표·통째 블록에 닿을 때의 트랜잭션. 평소대로 둘 때는 null.
 * - 표: 커서를 표의 마지막 칸 끝(Delete는 첫 칸 앞)으로 옮긴다. 기본 동작은 표의 칸을 모두 고르고(한 번), 다음 키로 표를
 *   통째로 지웠다(글자를 치면 모든 칸이 비었다, 10/28 블록 점검).
 * - 원문 블록·그림·임베드 등 통째 블록: 먼저 그 블록을 고른다. 한 번 더 누르면 지운다 (기본 동작은 한 번에 지웠다).
 * 글이 없는 줄은 기본 동작(빈 줄을 지우고 이웃으로)이 이미 그렇게 하므로 그대로 둔다.
 * Backspace는 목록 항목 안이면 기본 동작(항목 풀기)에 맡긴다.
 */
export const boundaryKeyTransaction = (state, dir) => {
  const { selection } = state;
  if (!(selection instanceof TextSelection) || !selection.empty) return null;
  const { $from } = selection;
  if (!$from.parent.isTextblock || $from.parent.content.size === 0) return null;
  if (dir < 0 ? $from.parentOffset !== 0 : $from.parentOffset !== $from.parent.content.size) return null;
  const $cut = cutAround($from, dir);
  if (!$cut) return null;
  const neighbor = dir < 0 ? $cut.nodeBefore : $cut.nodeAfter;
  if (!neighbor) return null;
  if (neighbor.type.spec.tableRole === "table") {
    if (dir < 0) {
      for (let depth = $from.depth - 1; depth > $cut.depth; depth -= 1) if (ITEM_NAMES.has($from.node(depth).type.name)) return null;
    }
    const inside = Selection.findFrom(state.doc.resolve(dir < 0 ? $cut.pos - 1 : $cut.pos + 1), dir, true);
    return inside ? state.tr.setSelection(inside).scrollIntoView() : null;
  }
  if (neighbor.isBlock && neighbor.isAtom && $cut.depth === $from.depth - 1 && NodeSelection.isSelectable(neighbor)) {
    const at = dir < 0 ? $cut.pos - neighbor.nodeSize : $cut.pos;
    return state.tr.setSelection(NodeSelection.create(state.doc, at)).scrollIntoView();
  }
  return null;
};

const runBoundary = (dir) => ({ editor }) => {
  if (!editor.isEditable) return false;
  const tr = boundaryKeyTransaction(editor.state, dir);
  if (!tr) return false;
  editor.view.dispatch(tr);
  return true;
};

// 표·통째 블록과 맞닿은 Backspace·Delete. 표 확장(모든 칸 고르기 → 표 지우기)과 기본 키(이웃 블록 지우기)보다 먼저 받는다
const BoundaryKeys = Extension.create({
  name: "blockBoundaryKeys",
  priority: 1100,
  addKeyboardShortcuts() {
    return {
      Backspace: runBoundary(-1),
      Delete: runBoundary(1),
    };
  },
});

export const BlockKeys = Extension.create({
  name: "blockKeys",
  addExtensions: () => [BoundaryKeys],
  addKeyboardShortcuts() {
    return {
      "Mod-Shift-ArrowUp": run((state) => moveBlockBy(state, -1)),
      "Mod-Shift-ArrowDown": run((state) => moveBlockBy(state, 1)),
      "Mod-d": run(duplicateBlock),
    };
  },
});
