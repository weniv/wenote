// 키보드 키(<kbd>)·아래 첨자(<sub>)·위 첨자(<sup>)를 서식으로 읽고 같은 태그로 쓴다 (inlineTags.js)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const schema = getSchema(createEditorExtensions({}));

const load = (source, book = false) => {
  const manager = getMarkdownManager({ book });
  const result = markdownToEditorDoc(source, manager);
  const doc = getSchema(createEditorExtensions({ book })).nodeFromJSON(result.doc).toJSON();
  return { ...result, doc, manager, baseline: rekeyBaseline(result.baseline, doc) };
};
const marksOf = (paragraph) => paragraph.content.map((node) => [node.text, (node.marks || []).map((mark) => mark.type).join("+")]);

test("<kbd>·<sub>·<sup>이 든 문단을 원문 블록이 아니라 서식 있는 글로 열고, 고치지 않으면 그대로 저장한다", () => {
  for (const book of [false, true]) {
    const source = "저장은 <kbd>Ctrl</kbd>+<kbd>S</kbd>를 누른다. H<sub>2</sub>O와 x<sup>2</sup>, **<kbd>Esc</kbd>**\n";
    const { doc, rawCount, manager, baseline } = load(source, book);
    assert.equal(rawCount, 0, `book=${book}`);
    assert.deepEqual(marksOf(doc.content[0]).slice(0, 4), [["저장은 ", ""], ["Ctrl", "kbd"], ["+", ""], ["S", "kbd"]]);
    assert.ok(marksOf(doc.content[0]).some(([text, marks]) => text === "2" && marks === "subscript"));
    assert.ok(marksOf(doc.content[0]).some(([text, marks]) => text === "Esc" && marks.includes("bold") && marks.includes("kbd")));
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
  }
});

test("서식을 넣은 글자는 같은 태그로 쓰고, 고친 문단 밖은 그대로 둔다", () => {
  const source = "# 단축키\n\n복사는 Ctrl+C\n\n물은 H2O\n";
  const { doc, manager, baseline } = load(source);
  doc.content[1].content = [
    { type: "text", text: "복사는 " },
    { type: "text", text: "Ctrl", marks: [{ type: "kbd" }] },
    { type: "text", text: "+" },
    { type: "text", text: "C", marks: [{ type: "kbd" }] },
  ];
  doc.content[2].content = [
    { type: "text", text: "물은 H" },
    { type: "text", text: "2", marks: [{ type: "subscript" }] },
    { type: "text", text: "O, 넓이는 m" },
    { type: "text", text: "2", marks: [{ type: "superscript" }] },
  ];
  assert.equal(editorDocToMarkdown(doc, manager, baseline), "# 단축키\n\n복사는 <kbd>Ctrl</kbd>+<kbd>C</kbd>\n\n물은 H<sub>2</sub>O, 넓이는 m<sup>2</sup>\n");
});

test("속성이 붙은 태그·대문자 태그·빈 태그는 원문 블록으로 둔다 (뜻이나 표기가 바뀌지 않게)", () => {
  for (const source of ['<kbd class="key">A</kbd> 키\n', "<KBD>A</KBD> 키\n", "빈 <kbd></kbd> 태그\n"]) {
    const { doc, manager, baseline } = load(source);
    assert.equal(doc.content[0].type, "rawMarkdown", source);
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
  }
});

test("단축키·명령: 위 첨자 Ctrl+., 아래 첨자 Ctrl+,, 키보드 키는 이어 친 글자를 넣지 않는다", () => {
  assert.equal(schema.marks.kbd.spec.inclusive, false);
  assert.ok(schema.marks.subscript && schema.marks.superscript);
  const extensions = createEditorExtensions({});
  const shortcuts = (name) => Object.keys(extensions.find((extension) => extension.name === name).config.addKeyboardShortcuts.call({ editor: {} }));
  assert.deepEqual(shortcuts("superscript"), ["Mod-."]);
  assert.deepEqual(shortcuts("subscript"), ["Mod-,"]);
});
