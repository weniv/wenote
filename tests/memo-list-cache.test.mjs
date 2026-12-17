// listMemos가 블록마다 기억한 조각으로 만든 결과가, 문서 전체를 훑던 원래 방식과 같은가 (2026-11-11 memos.js memoPartsOf)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { findMemoStore, findMemoStores, listMemos, mergeMemoLists } from "../editor/lib/memos.js";

// 원래 구현 (11/10 wenote main) — 문서 전체를 글자까지 훑는다
const listMemosFull = (doc) => {
  const ranges = new Map();
  const lists = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "memoStore") lists.push(node.attrs.memos || []);
    if (!node.isText) return true;
    node.marks.forEach((mark) => {
      if (mark.type.name !== "memo") return;
      const range = ranges.get(mark.attrs.id) || { from: pos, to: pos, quote: "" };
      range.to = pos + node.nodeSize;
      range.quote += node.text;
      ranges.set(mark.attrs.id, range);
    });
    return true;
  });
  const stored = mergeMemoLists(lists);
  const byId = new Map(stored.map((memo) => [memo.id, memo]));
  const ordered = [...ranges.keys()].map((id) => ({ ...(byId.get(id) || { id, date: "", text: "" }), ...ranges.get(id), anchored: true }));
  const loose = stored.filter((memo) => !ranges.has(memo.id)).map((memo) => ({ ...memo, quote: "", from: null, to: null, anchored: false }));
  return [...ordered, ...loose];
};

const SOURCE = [
  "# 제목",
  "",
  '<span data-memo="1">첫 문장</span>에 메모가 있어요. 같은 메모가 <span data-memo="1">뒤에도</span> 있다.',
  "",
  "- 목록 안 <span data-memo=\"2\">항목 메모</span>",
  "  - 하위 <span data-memo=\"3\">깊은 메모</span>",
  "",
  "> 인용 안 <span data-memo=\"2\">같은 번호 다른 블록</span>",
  "",
  "| 이름 | 값 |",
  "| --- | --- |",
  '| <span data-memo="4">칸 메모</span> | 1 |',
  "",
  "메모 없는 문단",
  "",
  "<!-- wenote:memos",
  '{"id":"1","date":"2026-10-06","text":"하나"}',
  '{"id":"2","date":"2026-10-06","text":"둘"}',
  '{"id":"4","date":"2026-10-06","text":"넷"}',
  '{"id":"9","date":"2026-10-06","text":"본문에 없는 메모"}',
  "-->",
  "",
].join("\n");

test("블록마다 기억한 조각으로 만든 메모 목록 = 문서 전체를 훑은 목록 (여러 블록에 걸친 번호·목록·인용·표·본문에 없는 메모)", () => {
  const schema = getSchema(createEditorExtensions({}));
  const node = schema.nodeFromJSON(markdownToEditorDoc(SOURCE, getMarkdownManager({})).doc);
  const full = listMemosFull(node);
  assert.ok(full.length >= 5, JSON.stringify(full));
  assert.deepEqual(listMemos(node), full);
  // 같은 문서는 같은 결과 (메모 여백·메모 카드가 함께 부른다)
  assert.equal(listMemos(node), listMemos(node));

  // 글자를 쳐 바뀐 문서도 원래 방식과 같다 (바뀌지 않은 블록은 기억한 조각을 쓴다)
  let state = EditorState.create({ schema, doc: node });
  for (const [index, text] of [[3, "가"], [40, "나다"], [2, "라"]]) {
    const at = Math.min(index, state.doc.content.size - 1);
    state = state.apply(state.tr.setSelection(TextSelection.near(state.doc.resolve(at))).insertText(text));
    assert.deepEqual(listMemos(state.doc), listMemosFull(state.doc), `${text}`);
  }
  // 메모 글을 지우면 목록에서도 사라진다 (3번 '깊은 메모')
  const target = listMemos(state.doc).find((memo) => memo.id === "3");
  state = state.apply(state.tr.delete(target.from, target.to));
  assert.deepEqual(listMemos(state.doc), listMemosFull(state.doc));
  assert.equal(listMemos(state.doc).some((memo) => memo.id === "3"), false);
});

// 메모 지킴이가 글자마다 쓰는 덩어리 찾기도 블록마다 기억한다 (2026-11-11 memos.js memoStoresIn)
test("숨은 메모 덩어리 찾기(블록 기억) = 문서 전체를 훑은 결과 (끝 덩어리, 여럿, 없음)", () => {
  const schema = getSchema(createEditorExtensions({}));
  const findAll = (doc) => {
    const found = [];
    doc.descendants((node, pos) => {
      if (node.type.name === "memoStore") found.push({ node, pos });
      return node.isBlock && !node.isTextblock;
    });
    return found;
  };
  const node = schema.nodeFromJSON(markdownToEditorDoc(SOURCE, getMarkdownManager({})).doc);
  assert.deepEqual(findMemoStores(node), findAll(node));
  assert.deepEqual(findMemoStore(node), findAll(node)[0]);
  assert.equal(findMemoStores(node).length, 1);
  // 덩어리 둘(함께 쓰기에서 생김) — 가운데 하나 더 넣기
  let state = EditorState.create({ schema, doc: node });
  state = state.apply(state.tr.insert(1 + state.doc.child(0).nodeSize - 1, schema.nodes.memoStore.create({ memos: [{ id: "8", date: "", text: "여덟" }] })));
  assert.deepEqual(findMemoStores(state.doc), findAll(state.doc));
  assert.equal(findMemoStores(state.doc).length, 2);
  assert.deepEqual(findMemoStore(state.doc), findAll(state.doc)[0]);
  // 덩어리가 없는 문서
  const bare = schema.nodeFromJSON(markdownToEditorDoc("# 제목\n\n문단\n\n- 목록\n", getMarkdownManager({})).doc);
  assert.deepEqual(findMemoStores(bare), []);
  assert.equal(findMemoStore(bare), null);
});
