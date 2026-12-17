// 표 열 정렬(tableReorder.js setColumnAlign): 구분 줄(:---, :---:, ---:)로 저장하고 고친 표 밖은 그대로
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { columnAlignOf, setColumnAlign } from "../editor/lib/tableReorder.js";

const manager = getMarkdownManager({ book: false });
const schema = getSchema(createEditorExtensions({}));

const load = (source) => {
  const result = markdownToEditorDoc(source, manager);
  const doc = schema.nodeFromJSON(result.doc);
  const state = EditorState.create({ doc });
  return { state, baseline: rekeyBaseline(result.baseline, doc.toJSON()) };
};
const tablePosOf = (doc) => {
  let found = null;
  doc.descendants((node, pos) => {
    if (found === null && node.type.name === "table") found = pos;
    return found === null;
  });
  return found;
};
const save = (state, baseline) => editorDocToMarkdown(state.doc.toJSON(), manager, baseline);

test("열 정렬을 바꾸면 그 열의 구분 줄만 바뀌고, 칸 글자와 다른 블록은 그대로", () => {
  const source = "# 표\n\n| 이름 | 점수 | 비고 |\n| --- | --- | --- |\n| 가 | 90 | 좋음 |\n| 나 | 85 |  |\n\n끝 *문단*\n";
  const { state, baseline } = load(source);
  const pos = tablePosOf(state.doc);
  const right = state.apply(setColumnAlign(state, pos, 1, "right"));
  assert.equal(columnAlignOf(right.doc.nodeAt(pos), 1), "right");
  assert.equal(save(right, baseline), "# 표\n\n| 이름 | 점수 | 비고 |\n| --- | ---: | --- |\n| 가 | 90 | 좋음 |\n| 나 | 85 |  |\n\n끝 *문단*\n");
  const center = right.apply(setColumnAlign(right, pos, 0, "center"));
  assert.match(save(center, baseline), /\| :---: \| ---: \| --- \|/);
  // 정렬을 빼면 원래대로
  const back = center.apply(setColumnAlign(center, pos, 0, null));
  const original = back.apply(setColumnAlign(back, pos, 1, null));
  assert.equal(save(original, baseline), source);
});

test("정렬이 이미 같거나 표가 아니면 아무것도 하지 않는다", () => {
  const { state } = load("| a | b |\n| :-: | --- |\n| 1 | 2 |\n");
  const pos = tablePosOf(state.doc);
  assert.equal(columnAlignOf(state.doc.nodeAt(pos), 0), "center");
  assert.equal(setColumnAlign(state, pos, 0, "center"), null);
  assert.equal(setColumnAlign(state, pos, 5, "left"), null);
  const paragraph = load("문단\n\n| a |\n| --- |\n| 1 |\n").state;
  assert.equal(setColumnAlign(paragraph, 0, 0, "left"), null);
});
