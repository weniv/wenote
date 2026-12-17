import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown } from "../editor/lib/markdownBlocks.js";
import { canMoveLine, moveTableLine, targetIndexForGap } from "../editor/lib/tableReorder.js";

const schema = getSchema(createEditorExtensions());
const cell = (type, text) => ({ type, content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const row = (type, texts) => ({ type: "tableRow", content: texts.map((text) => cell(type, text)) });
const stateOf = (rows) =>
  EditorState.create({
    schema,
    doc: schema.nodeFromJSON({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "앞" }] }, { type: "table", content: rows }],
    }),
  });
const TABLE_POS = 3; // "앞" 문단(3) 바로 뒤
const texts = (state) => {
  const rows = [];
  state.doc.nodeAt(TABLE_POS).forEach((r) => {
    const cells = [];
    r.forEach((c) => cells.push(`${c.type.name === "tableHeader" ? "#" : ""}${c.textContent}`));
    rows.push(cells);
  });
  return rows;
};
const BASE = [row("tableHeader", ["a", "b", "c"]), row("tableCell", ["1", "2", "3"]), row("tableCell", ["4", "5", "6"])];

test("moving a row or column reorders whole lines and selects the moved line", () => {
  const state = stateOf(BASE);
  const rowMoved = state.apply(moveTableLine(state, TABLE_POS, "row", 2, 1));
  assert.deepEqual(texts(rowMoved), [["#a", "#b", "#c"], ["4", "5", "6"], ["1", "2", "3"]]);
  assert.ok(rowMoved.selection.isRowSelection());

  const colMoved = state.apply(moveTableLine(state, TABLE_POS, "col", 0, 2));
  assert.deepEqual(texts(colMoved), [["#b", "#c", "#a"], ["2", "3", "1"], ["5", "6", "4"]]);
  assert.ok(colMoved.selection.isColSelection());

  // 저장하면 옮긴 순서의 마크다운 표가 된다
  const markdown = editorDocToMarkdown(rowMoved.doc.toJSON(), getMarkdownManager());
  assert.match(markdown, /\| a +\| b +\| c +\|\n\| -+ \| -+ \| -+ \|\n\| 4 +\| 5 +\| 6 +\|\n\| 1 +\| 2 +\| 3 +\|/);
});

test("the header row stays on top and merged tables are not reordered", () => {
  const state = stateOf(BASE);
  assert.equal(moveTableLine(state, TABLE_POS, "row", 0, 1), null);
  assert.equal(moveTableLine(state, TABLE_POS, "row", 2, 0), null);
  assert.equal(moveTableLine(state, TABLE_POS, "row", 1, 1), null);
  assert.equal(moveTableLine(state, TABLE_POS, "col", 0, 3), null);

  const merged = stateOf([
    row("tableHeader", ["a", "b"]),
    { type: "tableRow", content: [{ ...cell("tableCell", "1"), attrs: { colspan: 2 } }] },
  ]);
  assert.equal(canMoveLine(merged.doc.nodeAt(TABLE_POS), "col", 0, 1), false);
});

test("drop gaps map to target indexes like the drop line shows", () => {
  // 행 2를 틈 1(행 1 앞)에 놓으면 1로, 틈 3(맨 뒤)에 놓으면 제자리
  assert.equal(targetIndexForGap("row", 2, 1), 1);
  assert.equal(targetIndexForGap("row", 2, 3), null);
  assert.equal(targetIndexForGap("row", 1, 3), 2);
  // 제목 행 위(틈 0)는 틈 1로 본다
  assert.equal(targetIndexForGap("row", 2, 0), 1);
  assert.equal(targetIndexForGap("col", 2, 0), 0);
  assert.equal(targetIndexForGap("col", 0, 1), null);
  assert.equal(targetIndexForGap("col", 0, 3), 2);
});
