// 맨 주소가 든 목록을 고쳐도 안 건드린 이웃 항목의 표기는 그대로다 (F15)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToLoadedDoc } from "../editor/lib/markdownBlocks.js";

const schema = getSchema(createEditorExtensions({}));
const manager = getMarkdownManager({});

const edit = (md, matchText, offset, insert) => {
  const loaded = markdownToLoadedDoc(md, manager, schema);
  assert.equal(loaded.rawCount, 0);
  let state = EditorState.create({ doc: schema.nodeFromJSON(loaded.doc) });
  let pos = null;
  state.doc.descendants((node, at) => {
    if (pos === null && node.isText && node.text === matchText) pos = at + offset;
  });
  state = state.apply(state.tr.insertText(insert, pos));
  return editorDocToMarkdown(state.doc.toJSON(), manager, loaded.baseline);
};

test("목록의 한 항목만 고치면 이웃 항목의 > 가 &gt;로 바뀌지 않는다", () => {
  const out = edit("- a > b\n- x 서버\n", "x 서버", 1, "ZQ");
  assert.equal(out, "- a > b\n- xZQ 서버\n");
});

test("맨 주소가 든 항목을 고쳐도 다른 항목은 원문 그대로다", () => {
  const out = edit("- a > b\n- x `c`(http://l.com)로\n- 끝 > 줄\n", "(", 1, "ZQ");
  assert.ok(out.startsWith("- a > b\n"), out);
  assert.ok(out.endsWith("- 끝 > 줄\n"), out);
  assert.ok(!out.includes("&gt;"), out);
  const again = markdownToLoadedDoc(out, manager, schema);
  assert.equal(again.rawCount, 0);
});

test("줄 머리의 >와 코드 속 &gt;는 그대로 지킨다", () => {
  const doc = {
    type: "doc",
    content: [
      { type: "paragraph", content: [{ type: "text", text: "> 인용 아님 > 가운데" }] },
      { type: "paragraph", content: [{ type: "text", text: "&gt;", marks: [{ type: "code" }] }] },
      { type: "paragraph", content: [{ type: "text", text: "<b> &gt; 글" }] },
    ],
  };
  const out = manager.serialize(doc);
  assert.ok(out.startsWith("&gt; 인용 아님 > 가운데"), out);
  assert.ok(out.includes("`&gt;`"), out);
  assert.ok(out.includes("&lt;b> &amp;gt; 글") || out.includes("&lt;b&gt;") === false, out);
  const again = markdownToLoadedDoc(out, manager, schema);
  assert.equal(JSON.stringify(again.doc.content.map((node) => node.content.map((item) => item.text).join(""))), JSON.stringify(["> 인용 아님 > 가운데", "&gt;", "<b> &gt; 글"]));
});
