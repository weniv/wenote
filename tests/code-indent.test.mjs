// 코드 블록 들여쓰기(codeIndent.js): Tab·Shift+Tab·Enter
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { indentCode, indentUnitOf, newlineWithIndent } from "../editor/lib/codeIndent.js";

const schema = getSchema(createEditorExtensions({}));
const manager = getMarkdownManager({ book: false });

/**
 * 코드 블록 글에서 [ ]로 고른 범위(또는 | 커서)를 표시한 원고로 상태를 만든다.
 * 예: "```js\nif (a) {|\n```"
 */
const load = (marked) => {
  const cursor = marked.indexOf("|");
  const open = marked.indexOf("[");
  const source = marked.replace(/[|[\]]/g, "");
  const result = markdownToEditorDoc(source, manager);
  const doc = schema.nodeFromJSON(result.doc);
  let codeStart = null;
  doc.descendants((node, pos) => {
    if (codeStart === null && node.type.name === "codeBlock") codeStart = pos + 1;
  });
  // 원고 안 코드 글 시작(첫 줄 다음)에서의 거리로 바꾼다
  const textStart = source.indexOf("\n", source.indexOf("```")) + 1;
  const at = (offset) => codeStart + offset - textStart;
  const selection =
    open >= 0
      ? TextSelection.create(doc, at(open), at(marked.indexOf("]") - 1))
      : TextSelection.create(doc, at(cursor));
  const state = EditorState.create({ doc, selection });
  return { state, baseline: rekeyBaseline(result.baseline, doc.toJSON()), source };
};
const save = ({ doc }, baseline) => editorDocToMarkdown(doc.toJSON(), manager, baseline);

test("들여쓰기 한 칸: 탭 코드는 탭, 공백 코드는 들여쓴 폭의 최대공약수, 없으면 2칸(파이썬 4칸)", () => {
  assert.equal(indentUnitOf("a\n\tb"), "\t");
  assert.equal(indentUnitOf("a\n    b\n        c"), "    ");
  assert.equal(indentUnitOf("a\n        b"), "    ");
  assert.equal(indentUnitOf("a\n  b\n    c"), "  ");
  assert.equal(indentUnitOf("a\n    b\n      c"), "  ");
  assert.equal(indentUnitOf("a\n b"), "  ");
  assert.equal(indentUnitOf("a"), "  ");
  assert.equal(indentUnitOf("a", "python"), "    ");
});

test("Tab은 커서 자리에 한 칸, 고친 코드 블록만 저장이 바뀐다", () => {
  const { state, baseline } = load("문단\n\n```js\nif (a) {\n|b();\n}\n```\n");
  const next = state.apply(indentCode(state));
  assert.equal(save(next, baseline), "문단\n\n```js\nif (a) {\n  b();\n}\n```\n");
  // 커서는 넣은 들여쓰기 뒤
  assert.equal(next.selection.from, state.selection.from + 2);
});

test("여러 줄을 고르면 줄마다 줄 머리에 넣고 빼며, 고른 범위를 지킨다", () => {
  const { state, baseline } = load("```py\ndef f():\n[    a = 1\n\n    return a]\n```\n");
  const indented = state.apply(indentCode(state));
  assert.equal(save(indented, baseline), "```py\ndef f():\n        a = 1\n\n        return a\n```\n");
  assert.equal(indented.doc.textBetween(indented.selection.from, indented.selection.to), "        a = 1\n\n        return a");
  const outdented = indented.apply(indentCode(indented, { outdent: true }));
  assert.equal(save(outdented, baseline), "```py\ndef f():\n    a = 1\n\n    return a\n```\n");
  const flat = outdented.apply(indentCode(outdented, { outdent: true }));
  assert.equal(save(flat, baseline), "```py\ndef f():\na = 1\n\nreturn a\n```\n");
  // 더 걷을 것이 없어도 Tab이 편집기 밖으로 나가지 않게 처리했다고 답한다 (바뀌는 것은 없다)
  const nothing = indentCode(flat, { outdent: true });
  assert.ok(nothing && !nothing.docChanged);
});

test("Shift+Tab은 커서가 줄 어디에 있든 그 줄 머리에서 한 칸을 걷는다 (탭 하나도)", () => {
  const { state, baseline } = load("```\n\tif x:\n\t\ty|()\n```\n");
  assert.equal(save(state.apply(indentCode(state, { outdent: true })), baseline), "```\n\tif x:\n\ty()\n```\n");
});

test("Enter는 지금 줄의 들여쓰기로 새 줄을 시작하고, 들여쓰지 않은 줄·공백뿐인 줄은 기본 동작에 맡긴다", () => {
  const { state, baseline } = load("```js\nfunction f() {\n    return 1;|\n}\n```\n");
  const next = state.apply(newlineWithIndent(state));
  assert.equal(save(next, baseline), "```js\nfunction f() {\n    return 1;\n    \n}\n```\n");
  assert.equal(newlineWithIndent(load("```js\nfunction f() {|\n}\n```\n").state), null);
  assert.equal(newlineWithIndent(next), null);
});

test("코드 블록 밖에서는 아무것도 하지 않는다 (목록 Tab 등 기본 동작)", () => {
  const doc = schema.nodeFromJSON(markdownToEditorDoc("- 하나\n- 둘\n", manager).doc);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 4) });
  assert.equal(indentCode(state), null);
  assert.equal(newlineWithIndent(state), null);
});
