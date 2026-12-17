// 문서 맨 아래 빈 곳 누르기(endClick.js)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { lastVisibleBlock, lineAtEnd } from "../editor/lib/endClick.js";

const schema = getSchema(createEditorExtensions({}));
const stateOf = (source) => EditorState.create({ doc: schema.nodeFromJSON(markdownToEditorDoc(source, getMarkdownManager({ book: false })).doc) });

test("맨 아래를 누르면 문서 링크 뒤에 빈 문단을 만들고 커서를 둔다", () => {
  const state = stateOf("메모\n\n[회의록](노트/회의록.md)\n");
  const next = state.apply(lineAtEnd(state));
  const last = lastVisibleBlock(next.doc);
  assert.equal(last.node.type.name, "paragraph");
  assert.equal(last.node.content.size, 0);
  assert.equal(next.selection.from, last.pos + 1);
});

test("마지막이 이미 빈 문단이면 새로 만들지 않고 그리로 간다, 숨은 메모는 건너뛴다", () => {
  const source = '<span data-memo="1">가</span>\n\n<!-- wenote:memos\n{"id":"1","date":"2026-10-06","text":"메모"}\n-->\n';
  const state = stateOf(source);
  const once = state.apply(lineAtEnd(state));
  const twice = once.apply(lineAtEnd(once));
  assert.equal(twice.doc.childCount, once.doc.childCount);
  // 빈 문단은 숨은 메모(memoStore)보다 앞에 생긴다
  assert.equal(once.doc.lastChild.type.name, "memoStore");
});
