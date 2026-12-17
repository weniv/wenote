// 블록 통째로 고르기·지우기(blockSelection.js): 핸들 누르기, 여백에서 끌기로 고른 블록을 Delete로 지운다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { rowsOf } from "../editor/lib/blockMove.js";
import { BlockSelection, blockSelectionKey, deleteRows, rowsBetween, selectedRows, setBlockSelection, topMostRows } from "../editor/lib/blockSelection.js";

const extensions = createEditorExtensions({});
const schema = getSchema(extensions);
const manager = getMarkdownManager({ book: false });

const plugins = BlockSelection.config.addProseMirrorPlugins.call({});
const stateOf = (source) => EditorState.create({ doc: schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc), plugins });
const save = (doc) => editorDocToMarkdown(doc.toJSON(), manager).trim();
/** 글이 marker로 시작하는 행의 위치 */
const rowOf = (state, marker) => rowsOf(state.doc).find((row) => row.node.textContent.startsWith(marker)).pos;
const remove = (source, markers) => {
  const state = stateOf(source);
  return save(state.apply(deleteRows(state, markers.map((marker) => rowOf(state, marker)))).doc);
};

test("고른 문단 여러 개를 지우면 빈 줄을 남기지 않고 블록째 사라진다", () => {
  assert.equal(remove("가\n\n나\n\n다\n\n라\n", ["나", "다"]), "가\n\n라");
  // 떨어진 블록도 함께
  assert.equal(remove("가\n\n나\n\n다\n\n라\n", ["가", "다"]), "나\n\n라");
});

test("목록 항목을 모두 고르면 목록째, 일부만 고르면 그 항목만 지운다", () => {
  assert.equal(remove("앞\n\n- 하나\n- 둘\n\n뒤\n", ["하나", "둘"]), "앞\n\n뒤");
  assert.equal(remove("- 하나\n- 둘\n- 셋\n", ["둘"]), "- 하나\n- 셋");
});

test("항목을 고르면 하위 항목도 함께 지운다", () => {
  const state = stateOf("- 위\n  - 아래\n- 다음\n");
  const rows = topMostRows(state.doc, [rowOf(state, "위"), rowOf(state, "아래")]);
  assert.equal(rows.length, 1);
  assert.equal(save(state.apply(deleteRows(state, rows)).doc), "- 다음");
});

test("콜아웃·인용 안 블록을 모두 지우면 빈 상자를 남기지 않는다", () => {
  assert.equal(remove("앞\n\n> 인용 하나\n>\n> 인용 둘\n\n뒤\n", ["인용 하나", "인용 둘"]), "앞\n\n뒤");
  assert.equal(remove("> 인용 하나\n>\n> 인용 둘\n", ["인용 둘"]), "> 인용 하나");
});

test("표·코드 블록도 블록째 지운다", () => {
  assert.equal(remove("앞\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n뒤\n", ["ab"]), "앞\n\n뒤");
  assert.equal(remove("앞\n\n```js\nlet a = 1;\n```\n\n뒤\n", ["let"]), "앞\n\n뒤");
});

test("모두 지우면 글을 쓸 빈 문단 하나가 남고 커서가 그 안에 있다", () => {
  const state = stateOf("가\n\n나\n");
  const next = state.apply(deleteRows(state, rowsOf(state.doc).map((row) => row.pos)));
  assert.equal(next.doc.childCount, 1);
  assert.equal(next.doc.firstChild.type.name, "paragraph");
  assert.equal(next.selection.$from.parent.type.name, "paragraph");
});

test("Shift로 넓히면 두 블록 사이의 블록이 모두 골라진다", () => {
  const state = stateOf("가\n\n나\n\n- 다\n  - 라\n\n마\n");
  const rows = rowsBetween(state.doc, rowOf(state, "마"), rowOf(state, "나"));
  assert.deepEqual(rows.map((pos) => state.doc.nodeAt(pos).textContent), ["나", "다라", "마"]);
});

test("고른 블록은 문서가 바뀌어도(앞에 글을 넣어도) 따라가고, 지워진 블록은 빠진다", () => {
  let state = stateOf("가\n\n나\n\n다\n");
  state = state.apply(setBlockSelection(state.tr, [rowOf(state, "나"), rowOf(state, "다")]));
  assert.equal(selectedRows(state).length, 2);
  state = state.apply(state.tr.insertText("앞", 1));
  assert.deepEqual(selectedRows(state).map((pos) => state.doc.nodeAt(pos).textContent), ["나", "다"]);
  const 나 = rowOf(state, "나");
  state = state.apply(state.tr.delete(나, 나 + state.doc.nodeAt(나).nodeSize));
  assert.deepEqual(selectedRows(state).map((pos) => state.doc.nodeAt(pos).textContent), ["다"]);
  state = state.apply(setBlockSelection(state.tr, null));
  assert.equal(selectedRows(state), null);
  assert.ok(blockSelectionKey.get(state));
});
