import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { fontStyleText, parseFontStyle } from "../editor/lib/inlineStyles.js";

const load = (source, book = false) => {
  const manager = getMarkdownManager({ book });
  const schema = getSchema(createEditorExtensions({ book }));
  const result = markdownToEditorDoc(source, manager);
  const node = schema.nodeFromJSON(result.doc);
  node.check();
  const doc = node.toJSON();
  return { ...result, doc, manager, baseline: rekeyBaseline(result.baseline, doc) };
};

const marksIn = (node, found = []) => {
  (node.marks || []).forEach((mark) => found.push(mark));
  (node.content || []).forEach((child) => marksIn(child, found));
  return found;
};

test("a styled span is read as a font style mark and saved back unchanged", () => {
  const source = `문장 <span style="font-family: 'Batang', serif; font-size: 14pt">크게 쓴 글자</span> 끝\n`;
  for (const book of [false, true]) {
    const { doc, rawCount, manager, baseline } = load(source, book);
    assert.equal(rawCount, 0);
    const mark = marksIn(doc).find((item) => item.type === "fontStyle");
    assert.deepEqual({ ...mark.attrs }, { fontFamily: "'Batang', serif", fontSize: "14pt" });
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
  }
});

test("a new font style is written in the fixed form, with bold inside", () => {
  const { doc, manager, baseline } = load("가나다\n");
  doc.content[0].content = [
    { type: "text", text: "크기만", marks: [{ type: "fontStyle", attrs: { fontFamily: null, fontSize: "18pt" } }] },
    { type: "text", text: " 굵게", marks: [{ type: "bold" }, { type: "fontStyle", attrs: { fontFamily: '"Malgun Gothic", sans-serif', fontSize: null } }] },
  ];
  const saved = editorDocToMarkdown(doc, manager, baseline);
  assert.match(saved, /<span style="font-size: 18pt">크기만<\/span>/);
  assert.match(saved, /font-family: 'Malgun Gothic', sans-serif/);
  // 다시 열어도 원문 블록 없이 같은 서식으로 읽힌다
  const again = load(saved);
  assert.equal(again.rawCount, 0);
  assert.equal(marksIn(again.doc).filter((item) => item.type === "fontStyle").length, 2);
});

test("spans with other styles stay raw so nothing is lost", () => {
  const source = '<span style="color: red">빨강</span>\n';
  const { rawCount, doc, manager, baseline } = load(source);
  assert.equal(rawCount, 1);
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
  assert.equal(parseFontStyle("font-size: 14pt; color: red"), null);
  assert.equal(fontStyleText({ fontFamily: null, fontSize: "12pt" }), "font-size: 12pt");
});
