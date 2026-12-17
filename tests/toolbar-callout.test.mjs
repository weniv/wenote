// 툴바 '콜아웃' 단추(blockCatalog.js toggleCallout): 감싸기·풀기와 저장되는 교재 원고 (11/6 교안 편집기)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { calloutDepthAt, toggleCallout } from "../editor/lib/blockCatalog.js";

const schema = getSchema(createEditorExtensions({ book: true }));
const manager = getMarkdownManager({ book: true });
const open = (source) => EditorState.create({ doc: schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc) });
const save = (state) => editorDocToMarkdown(state.doc.toJSON(), manager, null).trim();
/** 글자 text가 있는 곳에 커서를 둔다 */
const cursorAt = (state, text) => {
  let at = null;
  state.doc.descendants((node, pos) => {
    if (at === null && node.isText && node.text.includes(text)) at = pos + node.text.indexOf(text);
  });
  return state.apply(state.tr.setSelection(TextSelection.create(state.doc, at)));
};
const press = (state) => {
  let next = state;
  assert.equal(toggleCallout(state, (tr) => (next = state.apply(tr))), true);
  return next;
};

test("콜아웃 밖에서 누르면 커서 줄을 :::div{.callout}으로 감싼다", () => {
  const state = press(cursorAt(open("앞 문단\n\n알아 둘 내용\n\n뒤 문단"), "알아"));
  assert.ok(calloutDepthAt(state.selection) > 0);
  assert.equal(save(state), "앞 문단\n\n:::div{.callout}\n알아 둘 내용\n:::\n\n뒤 문단");
});

test("콜아웃 안에서 누르면 상자를 풀고 안의 블록을 모두 밖으로 꺼낸다", () => {
  const source = ":::div{.callout}\n첫 줄\n\n- 목록\n:::\n\n뒤 문단";
  const state = press(cursorAt(open(source), "목록"));
  assert.equal(calloutDepthAt(state.selection), 0);
  assert.equal(save(state), "첫 줄\n\n- 목록\n\n뒤 문단");
});

test("종류가 붙은 콜아웃({.callout .tip})도 콜아웃으로 알아보고 푼다", () => {
  const state = cursorAt(open(":::div{.callout .tip}\n팁\n:::"), "팁");
  assert.ok(calloutDepthAt(state.selection) > 0);
  assert.equal(save(press(state)), "팁");
});

test("콜아웃이 아닌 상자(.box) 안에서는 그 안에 콜아웃을 만든다", () => {
  const state = cursorAt(open(":::div{.box}\n상자 글\n:::"), "상자");
  assert.equal(calloutDepthAt(state.selection), 0);
  assert.match(save(press(state)), /:::div\{\.callout\}\n상자 글\n:::/);
});
