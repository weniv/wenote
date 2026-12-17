// 칸이 모자란 표 행: GFM은 빈 칸을 채워 그리므로 뜻이 같다. 원문 블록이 아니라 편집할 수 있는 표로 연다.
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, isSameMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const manager = getMarkdownManager({ book: false });
const schema = getSchema(createEditorExtensions({}));

const load = (source) => {
  const result = markdownToEditorDoc(source, manager);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  return { ...result, doc, baseline: rekeyBaseline(result.baseline, doc) };
};
const cellText = (table, row, col) => table.content[row].content[col].content[0];

test("칸이 모자라거나 넘치는 행은 GFM과 같은 뜻으로 본다", () => {
  assert.ok(isSameMarkdown("| a | b | c |\n| --- | --- | --- |\n| 1 | 2 |\n", "| a | b | c |\n| --- | --- | --- |\n| 1 | 2 |  |\n"));
  assert.ok(isSameMarkdown("| a | b |\n| --- | --- |\n| 1 | 2 | 3 |\n", "| a | b |\n| --- | --- |\n| 1 | 2 |\n"));
  assert.ok(!isSameMarkdown("| a | b |\n| --- | --- |\n| 1 |  |\n", "| a | b |\n| --- | --- |\n| 1 | x |\n"));
});

test("칸이 모자란 행이 있는 표를 표로 열고, 고치지 않으면 그대로 저장한다", () => {
  const source = "앞\n\n| 이름 | 점수 | 비고 |\n|---|---|---|\n| 가 | 90 |\n| 나 | 85 | 결석 |\n\n뒤\n";
  const { doc, rawCount, baseline } = load(source);
  assert.equal(rawCount, 0);
  assert.equal(doc.content[1].type, "table");
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
});

test("다른 칸을 고쳐도 칸이 모자란 행의 표기는 그대로, 그 행을 고치면 그 행만 칸을 채운다", () => {
  const source = "| 이름 | 점수 | 비고 |\n|---|---|---|\n| 가 | 90 |\n| 나 | 85 | 결석 |\n";
  const { doc, baseline } = load(source);
  const table = doc.content[0];
  cellText(table, 2, 2).content[0].text = "지각";
  const edited = editorDocToMarkdown(doc, manager, baseline);
  assert.ok(edited.includes("| 가 | 90 |\n"), edited);
  assert.ok(edited.includes("지각"), edited);
  const { doc: again, baseline: againBaseline } = load(source);
  const short = again.content[0].content[1].content[2];
  short.content[0].content = [{ type: "text", text: "새 비고" }];
  const filled = editorDocToMarkdown(again, manager, againBaseline);
  assert.ok(filled.includes("새 비고"), filled);
  assert.ok(filled.includes("| 나 | 85 | 결석 |"), filled);
});
