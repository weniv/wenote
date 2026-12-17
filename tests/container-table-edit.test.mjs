// 상자(:::div) 안 표의 칸 하나를 고치면 그 칸만 바뀐다 (다른 행의 칸 너비를 다시 맞추지 않는다)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const manager = getMarkdownManager({ book: true });
const schema = getSchema(createEditorExtensions({ book: true }));

const editFirstText = (node, from, to) => {
  if (node.type === "text" && node.text.includes(from)) {
    node.text = node.text.replace(from, to);
    return true;
  }
  return (node.content || []).some((child) => editFirstText(child, from, to));
};

test("상자 안 표: 고친 칸만 바뀌고 다른 행은 원래 줄 그대로", () => {
  const source =
    "앞 문단\n\n:::div{.beforeAfter}\n| 입력 전 화면 | 등록 후 화면 |\n| --- | --- |\n| 첫째 | 둘째 |\n| 셋째 | 넷째 |\n:::\n\n뒤 문단\n";
  const result = markdownToEditorDoc(source, manager);
  assert.equal(result.rawCount, 0);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  const baseline = rekeyBaseline(result.baseline, doc);
  assert.ok(editFirstText(doc.content[1], "셋째", "셋째 칸을 길게 고침"));
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source.replace("셋째", "셋째 칸을 길게 고침"));
});

test("코드 안의 | 줄은 표로 줄이지 않는다 (뜻이 같을 때만 줄인 것을 쓴다)", () => {
  const source = ":::div{.callout}\n설명\n\n```\n| a    | b |\n```\n:::\n";
  const result = markdownToEditorDoc(source, manager);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  const baseline = rekeyBaseline(result.baseline, doc);
  assert.ok(editFirstText(doc.content[0], "설명", "설명 고침"));
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source.replace("설명", "설명 고침"));
});
