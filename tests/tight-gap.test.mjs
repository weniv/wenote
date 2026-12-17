// 빈 줄 없이 쓴 교재 상자(tight)·빈 줄 없는 목록 항목 안에서 블록을 고친 뒤 다시 읽어도 뜻이 같아야 한다
// (뒤 문단이 앞 목록·인용에 이어진 글로 읽히거나, 문단 + "---"가 밑줄 제목이 되면 안 된다)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const manager = getMarkdownManager({ book: true });
const schema = getSchema(createEditorExtensions({ book: true }));
const P = (text) => ({ type: "paragraph", content: [{ type: "text", text }] });
const list = (...texts) => ({ type: "bulletList", content: texts.map((text) => ({ type: "listItem", content: [P(text)] })) });
const open = (source) => {
  const result = markdownToEditorDoc(source, manager);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  return { doc, baseline: rekeyBaseline(result.baseline, doc) };
};
const types = (nodes) => nodes.map((node) => node.type);

for (const [name, content] of [
  ["목록 뒤 문단", [P("첫 문단"), list("항목"), P("뒤 문단")]],
  ["문단 뒤 구분선", [P("앞 문단"), { type: "horizontalRule" }]],
  ["인용 뒤 문단", [{ type: "blockquote", content: [P("인용")] }, P("뒤 문단")]],
  ["문단 뒤 표", [P("앞 문단"), { type: "table", content: [{ type: "tableRow", content: [{ type: "tableHeader", content: [P("가")] }] }, { type: "tableRow", content: [{ type: "tableCell", content: [P("1")] }] }] }]],
]) {
  test(`빈 줄 없던 상자를 고쳐도 다시 읽으면 같은 블록: ${name}`, () => {
    const { doc, baseline } = open(":::div\n첫 문단\n- 항목\n:::\n");
    doc.content[0].content = content;
    const written = editorDocToMarkdown(doc, manager, baseline);
    const again = markdownToEditorDoc(written, manager);
    assert.equal(again.rawCount, 0, written);
    assert.deepEqual(types(again.doc.content[0].content), types(content), written);
  });
}

test("빈 줄 없던 상자의 원래 표기는 그대로 (목록 안 :::figure, 문단 뒤 목록)", () => {
  for (const source of [":::div\n첫 문단\n- 항목\n:::\n", "- 사이트\n  :::figure\n  ::img{src=\"/a.png\"}\n  ::figcaption[캡션]\n  :::\n"]) {
    const { doc, baseline } = open(source);
    assert.equal(manager.serialize(doc), source.trim(), source);
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
  }
});

test("빈 줄 없는 목록 항목 안: 인용 뒤 문단이 인용 안으로 들어가지 않는다", () => {
  const item = { type: "listItem", content: [P("제목"), { type: "blockquote", content: [P("인용")] }, P("설명")] };
  const written = manager.serialize({ type: "doc", content: [{ type: "bulletList", content: [item] }] });
  const again = markdownToEditorDoc(`${written}\n`, manager);
  assert.deepEqual(types(again.doc.content[0].content[0].content), ["paragraph", "blockquote", "paragraph"], written);
});
