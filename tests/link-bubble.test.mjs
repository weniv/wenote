// 링크 말풍선: 빈 커서가 링크 글자 안에 있으면 그 링크의 자리와 주소를 찾는다 (SelectionMenu.jsx)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions } from "../editor/lib/editorExtensions.js";
import { linkAtCursor } from "../editor/lib/koreanLinks.js";

const schema = getSchema(createEditorExtensions({}));
const link = (href) => [{ type: "link", attrs: { href } }];
// "앞 위니브 뒤" — 링크 글자 "위니브"는 3~6 자리 (문단 시작이 1)
const doc = schema.nodeFromJSON({
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "앞 " },
        { type: "text", text: "위니", marks: [...link("https://weniv.co.kr"), { type: "bold" }] },
        { type: "text", text: "브", marks: link("https://weniv.co.kr") },
        { type: "text", text: " 뒤" },
      ],
    },
    { type: "codeBlock", content: [{ type: "text", text: "코드" }] },
  ],
});
const at = (from, to = from) => EditorState.create({ schema, doc, selection: TextSelection.create(doc, from, to) });

test("커서가 링크 글자 안에 있으면 링크 전체 자리와 주소 (굵게가 섞여도 한 링크)", () => {
  assert.deepEqual(linkAtCursor(at(5)), { from: 3, to: 6, href: "https://weniv.co.kr" });
  assert.deepEqual(linkAtCursor(at(4)), { from: 3, to: 6, href: "https://weniv.co.kr" });
});

test("링크 바로 앞·뒤, 링크 밖, 글자를 고른 때, 코드 블록에서는 없다", () => {
  assert.equal(linkAtCursor(at(3)), null);
  assert.equal(linkAtCursor(at(6)), null);
  assert.equal(linkAtCursor(at(1)), null);
  assert.equal(linkAtCursor(at(4, 5)), null);
  assert.equal(linkAtCursor(at(10)), null);
});
