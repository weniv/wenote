// 코드 블록 맨 앞에 커서가 있을 때 Shift+Tab: 첫 줄이 빈 줄이어도 둘째 줄 들여쓰기를 걷지 않는다 (codeIndent.js)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions } from "../editor/lib/editorExtensions.js";
import { indentCode, newlineWithIndent } from "../editor/lib/codeIndent.js";

const schema = getSchema(createEditorExtensions({}));
const stateWith = (code, offset = 0) => {
  const doc = schema.nodeFromJSON({ type: "doc", content: [{ type: "codeBlock", attrs: { language: "js" }, content: [{ type: "text", text: code }] }] });
  return EditorState.create({ doc, selection: TextSelection.create(doc, 1 + offset) });
};
const textOf = (state, tr) => (tr ? state.apply(tr) : state).doc.firstChild.textContent;

test("맨 앞(빈 첫 줄)에서 Shift+Tab은 아무것도 걷지 않는다", () => {
  const state = stateWith("\n    x");
  assert.equal(textOf(state, indentCode(state, { outdent: true })), "\n    x");
});

test("맨 앞(들여쓴 첫 줄)에서 Shift+Tab은 첫 줄만 걷는다", () => {
  const state = stateWith("    a\n    b");
  assert.equal(textOf(state, indentCode(state, { outdent: true })), "a\n    b");
});

test("맨 앞에서 Enter는 기본 동작에 맡긴다 (둘째 줄 들여쓰기를 잇지 않는다)", () => {
  assert.equal(newlineWithIndent(stateWith("\n    x")), null);
});
