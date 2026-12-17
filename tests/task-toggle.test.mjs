// Ctrl+Enter로 할 일 항목 체크·풀기 (toggleTaskItem)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager, toggleTaskItem } from "../editor/lib/editorExtensions.js";
import { markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";

const schema = getSchema(createEditorExtensions({}));
const manager = getMarkdownManager({ book: false });
const open = (markdown) => schema.nodeFromJSON(markdownToEditorDoc(markdown, manager).doc);
/** 문서에서 글자 text가 있는 자리 (그 글자 안) */
const posOf = (doc, text) => {
  let found = -1;
  doc.descendants((node, pos) => {
    if (found < 0 && node.isText && node.text.includes(text)) found = pos + node.text.indexOf(text) + 1;
  });
  return found;
};
const run = (doc, from, to = from) => {
  let state = EditorState.create({ doc, selection: TextSelection.create(doc, from, to) });
  const handled = toggleTaskItem(state, (tr) => {
    state = state.apply(tr);
  });
  return { handled, markdown: manager.serialize(state.doc.toJSON()) };
};

test("커서가 든 할 일 항목을 체크하고, 다시 누르면 푼다", () => {
  const doc = open("- [ ] 장보기\n- [x] 빨래\n");
  assert.deepEqual(run(doc, posOf(doc, "장보기")), { handled: true, markdown: "- [x] 장보기\n- [x] 빨래" });
  assert.deepEqual(run(doc, posOf(doc, "빨래")), { handled: true, markdown: "- [ ] 장보기\n- [ ] 빨래" });
});

test("여러 항목을 고르면 모두 같은 상태로 (하나라도 안 했으면 모두 체크)", () => {
  const doc = open("- [ ] 하나\n- [x] 둘\n- [ ] 셋\n");
  assert.equal(run(doc, posOf(doc, "하나"), posOf(doc, "둘")).markdown, "- [x] 하나\n- [x] 둘\n- [ ] 셋");
});

test("보통 항목·할 일 밖에서는 아무것도 하지 않는다 (다른 단축키에 넘긴다)", () => {
  const doc = open("문단\n\n- 만들 파일: a.js\n- [ ] 1단계\n");
  assert.equal(run(doc, posOf(doc, "문단")).handled, false);
  assert.equal(run(doc, posOf(doc, "만들")).handled, false);
});
