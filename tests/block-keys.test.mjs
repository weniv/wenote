// 키보드로 블록 옮기기·복제(blockKeys.js): Ctrl+Shift+↑/↓, Ctrl+D
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, NodeSelection, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { BLOCK_DUPLICATE_META, duplicateBlock, freshDraggedSlice, moveBlockBy } from "../editor/lib/blockKeys.js";

const schema = getSchema(createEditorExtensions({}));
const manager = getMarkdownManager({ book: false });

/** marker 글자 앞에 커서를 둔 상태 */
const stateAt = (source, marker) => {
  const doc = schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc);
  let at = null;
  doc.descendants((node, pos) => {
    if (at === null && node.isText && node.text.includes(marker)) at = pos + node.text.indexOf(marker);
  });
  const state = EditorState.create({ doc });
  return state.apply(state.tr.setSelection(TextSelection.create(doc, at)));
};
const save = (doc) => editorDocToMarkdown(doc.toJSON(), manager).trim();
const textAfterCursor = (state) => state.selection.$from.parent.textContent.slice(state.selection.$from.parentOffset);

test("블록을 위·아래로 옮기고 커서는 옮긴 블록 안 같은 자리에 둔다", () => {
  const state = stateAt("가\n\n나다\n\n라\n", "다");
  const up = state.apply(moveBlockBy(state, -1));
  assert.equal(save(up.doc), "나다\n\n가\n\n라");
  assert.equal(textAfterCursor(up), "다");
  const down = state.apply(moveBlockBy(state, 1));
  assert.equal(save(down.doc), "가\n\n라\n\n나다");
  assert.equal(textAfterCursor(down), "다");
});

test("목록에서는 항목 하나가 하위 항목과 함께 움직이고 목록 밖으로 나가지 않는다", () => {
  const state = stateAt("- 하나\n- 둘\n  - 둘의 하위\n- 셋\n", "둘");
  assert.equal(save(state.apply(moveBlockBy(state, -1)).doc), "- 둘\n  - 둘의 하위\n- 하나\n- 셋");
  const top = stateAt("앞 문단\n\n- 하나\n- 둘\n", "하나");
  assert.equal(moveBlockBy(top, -1), null);
});

test("하위 항목은 같은 하위 목록 안에서만 옮긴다", () => {
  const state = stateAt("- 위\n  - 가\n  - 나\n- 아래\n", "나");
  assert.equal(save(state.apply(moveBlockBy(state, -1)).doc), "- 위\n  - 나\n  - 가\n- 아래");
});

test("맨 아래 블록은 더 내려가지 않는다 (메모가 있어도 숨은 메모 보관함과 자리를 바꾸지 않는다)", () => {
  assert.equal(moveBlockBy(stateAt("가\n\n나\n", "나"), 1), null);
  const memoStore = '<!-- wenote:memos\n{"id":"1","date":"2026-10-07","text":"의견"}\n-->';
  const withMemo = stateAt(`가\n\n<span data-memo="1">나</span>\n\n${memoStore}\n`, "나");
  assert.equal(withMemo.doc.lastChild.type.name, "memoStore");
  assert.equal(moveBlockBy(withMemo, 1), null);
});

test("Ctrl+D는 블록을 바로 아래에 복제하고 커서를 새 블록으로 옮긴다", () => {
  const state = stateAt("- [ ] 할 일\n- [ ] 다음\n", "일");
  const tr = duplicateBlock(state);
  // 쓰는 곳이 복제를 알아보게 표시한다 (위룸: 하위 페이지 블록을 복제하면 그 페이지도 새로 복제)
  assert.equal(tr.getMeta(BLOCK_DUPLICATE_META), true);
  const next = state.apply(tr);
  assert.equal(save(next.doc), "- [ ] 할 일\n- [ ] 할 일\n- [ ] 다음");
  assert.ok(next.selection.from > state.selection.from);
  assert.equal(textAfterCursor(next), "일");
});

/** 블록 시작 pos에 커서(통째 블록이면 블록 고르기)를 둔 상태 */
const stateOnBlock = (source, index) => {
  const doc = typeof source === "string" ? schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc) : source;
  let pos = 0;
  for (let k = 0; k < index; k += 1) pos += doc.child(k).nodeSize;
  const node = doc.child(index);
  const state = EditorState.create({ doc });
  const selection = node.isAtom && NodeSelection.isSelectable(node) ? NodeSelection.create(doc, pos) : TextSelection.create(doc, pos + 1);
  return state.apply(state.tr.setSelection(selection));
};
const nodesOf = (node) => {
  const all = [node];
  node.descendants((child) => {
    all.push(child);
  });
  return all;
};

test("Ctrl+D 복제본은 하위까지 원래 블록과 다른 객체다 (빈 줄·그림·구분선 — 같은 객체면 함께 쓰는 문서에서 Yjs에 끝없이 다시 쓴다)", () => {
  const cases = [
    ["빈 줄", schema.nodes.doc.create(null, [schema.nodes.paragraph.create(null, schema.text("가")), schema.nodes.paragraph.create(), schema.nodes.paragraph.create(null, schema.text("나"))]), 1],
    ["원문 블록", "가\n\n&nbsp;\n\n나\n", 1],
    ["그림", "가\n\n![그림](https://example.com/a.png)\n\n나\n", 1],
    ["구분선", "가\n\n---\n\n나\n", 1],
    ["글 든 문단", "가\n\n**굵게** 글\n\n나\n", 1],
  ];
  for (const [name, source, index] of cases) {
    const state = stateOnBlock(source, index);
    const original = new Set(nodesOf(state.doc));
    const next = state.apply(duplicateBlock(state));
    assert.equal(next.doc.childCount, state.doc.childCount + 1, name);
    const copy = next.doc.child(index + 1);
    assert.ok(copy.eq(state.doc.child(index)), `${name}: 내용은 같다`);
    const shared = nodesOf(copy).filter((node) => original.has(node));
    assert.equal(shared.length, 0, `${name}: 원래 문서와 같은 객체 ${shared.map((node) => node.type.name).join(",")}`);
  }
  // 목록 항목(하위 목록 포함)
  const list = stateAt("- 하나\n  - 둘\n", "하나");
  const original = new Set(nodesOf(list.doc));
  const next = list.apply(duplicateBlock(list));
  assert.equal(save(next.doc), "- 하나\n  - 둘\n- 하나\n  - 둘");
  assert.equal(nodesOf(next.doc.child(0).child(1)).filter((node) => original.has(node)).length, 0);
});

test("편집기 안 끌어 복사 조각은 하위까지 새 객체로 넣는다 (빈 줄·그림 — Ctrl+D와 같은 까닭, 2026-11-11 독립 검토 지적 1)", () => {
  const paragraph = (value) => schema.nodes.paragraph.create(null, value ? schema.text(value) : null);
  const image = schema.nodeFromJSON(markdownToEditorDoc("![그림](https://example.com/a.png)\n", manager).doc).child(0);
  const doc = schema.nodes.doc.create(null, [paragraph("가"), paragraph(), image, paragraph("나"), paragraph("끝")]);
  let state = EditorState.create({ doc });
  // "가" 끝부터 "나" 처음까지 고름 → 빈 줄·그림이 통째로 든 조각
  const nPos = doc.child(0).nodeSize + doc.child(1).nodeSize + doc.child(2).nodeSize + 1;
  state = state.apply(state.tr.setSelection(TextSelection.create(doc, 2, nPos)));
  const dragged = state.selection.content();
  const view = { dragging: { slice: dragged, move: false } };
  const at = doc.content.size - doc.lastChild.nodeSize; // "끝" 앞
  for (const [name, slice] of [
    ["고치기 전(받은 조각 그대로)", dragged],
    ["고친 뒤", freshDraggedSlice(dragged, view)],
  ]) {
    const next = state.apply(state.tr.replaceRange(at, at, slice));
    const tops = [];
    next.doc.forEach((child) => tops.push(child));
    const twice = tops.filter((child, index) => tops.indexOf(child) !== index);
    if (slice === dragged) assert.ok(twice.length > 0, `${name}: 재현 — 같은 객체가 두 번`);
    else assert.equal(twice.length, 0, `${name}: 같은 객체 ${twice.map((child) => child.type.name).join(",")}`);
  }
  const fresh = freshDraggedSlice(dragged, view);
  assert.ok(fresh.eq(dragged), "내용·열린 끝은 같다");
  const original = new Set(nodesOf(doc));
  fresh.content.forEach((child) => assert.equal(nodesOf(child).filter((node) => original.has(node)).length, 0));
  // 붙여넣기(끌어 온 조각이 아님)는 받은 조각 그대로
  assert.equal(freshDraggedSlice(dragged, { dragging: null }), dragged);
  assert.equal(freshDraggedSlice(dragged, {}), dragged);
});

/** from 글자 앞부터 to 글자 끝까지 고른 상태 */
const stateBetween = (source, from, to) => {
  const state = stateAt(source, from);
  let end = null;
  state.doc.descendants((node, pos) => {
    if (end === null && node.isText && node.text.includes(to)) end = pos + node.text.indexOf(to) + to.length;
  });
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, state.selection.from, end)));
};

test("여러 블록에 걸쳐 고른 채 옮겨도 오류 없이 첫 블록만 옮기고, 커서는 옮긴 블록에 둔다", () => {
  const down = stateBetween("가\n\n나\n\n다\n\n라\n", "나", "다");
  const next = down.apply(moveBlockBy(down, 1));
  assert.equal(save(next.doc), "가\n\n다\n\n나\n\n라");
  assert.equal(next.selection.$from.parent.textContent, "나");
  const up = stateBetween("가\n\n나\n\n다\n", "나", "다");
  assert.equal(save(up.apply(moveBlockBy(up, -1)).doc), "나\n\n가\n\n다");
});

test("목록 항목 안 문단을 통째로 고른 채 옮기면 그 항목이 옮겨진다 (빈 항목이 남지 않는다)", () => {
  const state = stateAt("- 가\n  - 하위\n- 나\n", "가");
  const paragraph = state.selection.$from.before();
  const selected = state.apply(state.tr.setSelection(NodeSelection.create(state.doc, paragraph)));
  assert.equal(save(selected.apply(moveBlockBy(selected, 1)).doc), "- 나\n- 가\n  - 하위");
});

test("Ctrl+D로 복제한 블록에는 메모가 따라가지 않는다", () => {
  const memoStore = '<!-- wenote:memos\n{"id":"1","date":"2026-10-07","text":"의견"}\n-->';
  const state = stateAt(`<span data-memo="1">메모 단 글</span>\n\n${memoStore}\n`, "글");
  const saved = save(state.apply(duplicateBlock(state)).doc);
  assert.equal(saved.match(/data-memo="1"/g).length, 1);
  assert.match(saved, /^<span data-memo="1">메모 단 글<\/span>\n\n메모 단 글/);
});
