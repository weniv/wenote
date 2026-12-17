// 빈 줄 없이 항목 설명 바로 아래에 표를 둔 목록("- 설명\n  | 표 |"): 원문 블록이 아니라 목록으로 연다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, isSameMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const schema = getSchema(createEditorExtensions({}));

for (const book of [false, true]) {
  const manager = getMarkdownManager({ book });
  test(`${book ? "교재" : "일반"}: 항목 바로 아래 표는 빈 줄을 끼우지 않고 쓴다`, () => {
    const source = "- 언어코드(소문자)-국가코드(대문자)\n  | 언어코드 | 언어 |\n  | -------- | ------ |\n  | ko | 한국어 |\n- 둘째\n";
    const result = markdownToEditorDoc(source, manager);
    assert.equal(result.rawCount, 0);
    const written = manager.serialize(result.doc);
    assert.ok(!written.includes("\n\n"), written);
    assert.ok(isSameMarkdown(written, source));
    // 다른 항목을 고쳐도 표 줄은 원래 모양 그대로
    const doc = schema.nodeFromJSON(result.doc).toJSON();
    const baseline = rekeyBaseline(result.baseline, doc);
    doc.content[0].content[1].content[0].content[0].text = "둘째 고침";
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source.replace("- 둘째\n", "- 둘째 고침\n"));
  });

  test(`${book ? "교재" : "일반"}: 빈 줄로 띄운 항목의 표는 그대로 빈 줄을 둔다`, () => {
    const source = "- 첫째\n\n  | a | b |\n  | - | - |\n  | 1 | 2 |\n\n- 둘째\n";
    const result = markdownToEditorDoc(source, manager);
    assert.equal(result.rawCount, 0);
    assert.ok(isSameMarkdown(manager.serialize(result.doc), source));
  });
}

test("빈 줄 없는 항목이라도 문단 다음의 3. 번호 목록·원문 블록 앞에는 빈 줄을 둔다 (앞 문단에 이어진 글로 읽히지 않게)", async () => {
  const { needsBlankLine } = await import("../editor/lib/bookSyntax.js");
  assert.equal(needsBlankLine({ type: "paragraph" }, { type: "orderedList", attrs: { start: 3 } }), true);
  assert.equal(needsBlankLine({ type: "paragraph" }, { type: "orderedList", attrs: { start: 1 } }), false);
  assert.equal(needsBlankLine({ type: "paragraph" }, { type: "codeBlock" }), false);
  assert.equal(needsBlankLine({ type: "codeBlock" }, { type: "paragraph" }), false);
  const manager = getMarkdownManager({ book: false });
  const item = {
    type: "listItem",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "설명" }] },
      { type: "orderedList", attrs: { start: 3 }, content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "셋" }] }] }] },
      { type: "codeBlock", attrs: { language: null }, content: [{ type: "text", text: "code" }] },
    ],
  };
  const markdown = manager.serialize({ type: "doc", content: [{ type: "bulletList", content: [item] }] });
  assert.match(markdown, /설명\n\n {2}3\. 셋/);
});
