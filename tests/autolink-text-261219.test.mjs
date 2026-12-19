// 맨 주소(글자 = 주소인 링크)의 글자를 고치면 링크 주소도 따라간다 (F8)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { followAutolinkText } from "../editor/lib/koreanLinks.js";
import { editorDocToMarkdown, markdownToLoadedDoc } from "../editor/lib/markdownBlocks.js";

const schema = getSchema(createEditorExtensions({}));
const manager = getMarkdownManager({});

const open = (md) => {
  const loaded = markdownToLoadedDoc(md, manager, schema);
  const plugin = followAutolinkText({ type: schema.marks.link, validate: (url) => /^https?:\/\//.test(url) });
  return { loaded, state: EditorState.create({ doc: schema.nodeFromJSON(loaded.doc), plugins: [plugin] }) };
};
const positionOf = (state, find, atEnd = false) => {
  let pos = null;
  state.doc.descendants((node, at) => {
    if (pos === null && node.isText && node.text.includes(find)) pos = at + node.text.indexOf(find) + (atEnd ? find.length : 0);
  });
  return pos;
};
const save = (state, loaded) => editorDocToMarkdown(state.doc.toJSON(), manager, loaded.baseline);

test("맨 주소 글자를 고치면 링크 주소도 그 글자로 바뀐다", () => {
  const { loaded, state } = open("https://weniversity.co.kr/\n");
  const next = state.apply(state.tr.insertText("X", positionOf(state, "weniversity", true) - 3));
  const out = save(next, loaded);
  assert.equal(out, "[https://weniversXity.co.kr/](https://weniversXity.co.kr/)\n");
  // 저장했다 다시 열어도 같다
  const again = markdownToLoadedDoc(out, manager, schema);
  assert.equal(again.rawCount, 0);
  assert.equal(editorDocToMarkdown(again.doc, manager, again.baseline), out);
});

test("글자 일부를 지워도 주소가 따라가고, 글자와 주소가 다르던 이름 붙인 링크는 그대로다", () => {
  const { loaded, state } = open("보기 https://a.example/path 끝\n");
  const at = positionOf(state, "path");
  const next = state.apply(state.tr.delete(at + 1, at + 3));
  assert.equal(save(next, loaded), "보기 [https://a.example/ph](https://a.example/ph) 끝\n");
  const named = open("[사이트](https://a.example/) 끝\n");
  const edited = named.state.apply(named.state.tr.insertText("들", positionOf(named.state, "사이트") + 1));
  assert.equal(save(edited, named.loaded), "[사들이트](https://a.example/) 끝\n");
});

test("주소 모양이 아니게 고치면(빈칸) 링크 주소는 그대로 둔다", () => {
  const { loaded, state } = open("https://a.example/path\n");
  const next = state.apply(state.tr.insertText(" ", positionOf(state, "example", true)));
  assert.equal(save(next, loaded), "[https://a.example /path](https://a.example/path)\n");
});
