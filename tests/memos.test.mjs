import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { formatMemoStore, listMemos, matchSpan, parseMemoStore } from "../editor/lib/memos.js";

const load = (source, book = false) => {
  const manager = getMarkdownManager({ book });
  const schema = getSchema(createEditorExtensions({ book }));
  const result = markdownToEditorDoc(source, manager);
  const node = schema.nodeFromJSON(result.doc);
  node.check();
  const doc = node.toJSON();
  return { ...result, doc, node, schema, manager, baseline: rekeyBaseline(result.baseline, doc) };
};

const SOURCE = [
  '<span data-memo="1">첫 문장</span>에 메모가 있어요.',
  "",
  '둘째 문단의 <span data-memo="2">이 <span style="font-size: 14pt">부분</span></span>에도 있어요.',
  "",
  "<!-- wenote:memos",
  '{"id":"1","date":"2026-10-06","text":"근거를 덧붙이세요"}',
  '{"id":"2","date":"2026-10-06","text":"줄바꿈\\n과 --\\u003e 도 괜찮아요"}',
  "-->",
  "",
].join("\n");

test("memos at the start of a paragraph and around styled text load and save unchanged", () => {
  for (const book of [false, true]) {
    const { doc, rawCount, manager, baseline, node } = load(SOURCE, book);
    assert.equal(rawCount, 0);
    const memos = listMemos(node);
    assert.deepEqual(
      memos.map(({ id, quote, text, anchored }) => ({ id, quote, text, anchored })),
      [
        { id: "1", quote: "첫 문장", text: "근거를 덧붙이세요", anchored: true },
        { id: "2", quote: "이 부분", text: "줄바꿈\n과 --> 도 괜찮아요", anchored: true },
      ]
    );
    assert.equal(editorDocToMarkdown(doc, manager, baseline), SOURCE);
  }
});

test("text typed after the hidden memo block is saved before it", () => {
  const { doc, manager, baseline } = load(SOURCE);
  doc.content.push({ type: "paragraph", content: [{ type: "text", text: "끝에 쓴 글" }] });
  const saved = editorDocToMarkdown(doc, manager, baseline);
  assert.ok(saved.indexOf("끝에 쓴 글") < saved.indexOf("<!-- wenote:memos"));
  assert.match(saved, /-->\n?$/);
});

test("addMemo, updateMemo and removeMemo keep marks and the memo block in step", () => {
  const { node, schema } = load("가나다 라마바\n");
  const extensions = createEditorExtensions({ book: false });
  const memoStore = extensions.find((extension) => extension.name === "memoStore");
  const commands = memoStore.config.addCommands.call({ name: "memoStore" });
  const run = (state, command) => {
    let next = state;
    command({ state, tr: state.tr, dispatch: (tr) => (next = state.apply(tr)) });
    return next;
  };
  let state = EditorState.create({ schema, doc: node });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 4)));
  state = run(state, commands.addMemo("첫 메모"));
  let memos = listMemos(state.doc);
  assert.equal(memos.length, 1);
  assert.equal(memos[0].quote, "가나다");
  state = run(state, commands.updateMemo(memos[0].id, "고친 메모"));
  assert.equal(listMemos(state.doc)[0].text, "고친 메모");
  state = run(state, commands.removeMemo(memos[0].id));
  memos = listMemos(state.doc);
  assert.equal(memos.length, 0);
  let hasStore = false;
  state.doc.descendants((child) => {
    if (child.type.name === "memoStore") hasStore = true;
  });
  assert.equal(hasStore, false);
});

test("memo helpers", () => {
  assert.equal(matchSpan('<span a><span b>x</span>y</span>z').raw, "<span a><span b>x</span>y</span>");
  const text = formatMemoStore([{ id: "1", date: "", text: "a --> b" }]);
  assert.ok(!text.slice(4, -3).includes("-->"));
  assert.equal(parseMemoStore('{"id":"1","text":"x"}')[0].text, "x");
  assert.equal(parseMemoStore("not json"), null);
});

test("export leaves memos out by default and can number them with a list at the end", async () => {
  const { markdownToStandaloneHtml } = await import("../desktop/renderer/html/exportHtml.js");
  const plain = await markdownToStandaloneHtml(SOURCE, { fallbackTitle: "t" });
  assert.ok(!plain.includes("wenote:memos"));
  assert.ok(!plain.includes("memo-ref"));
  const withMemos = await markdownToStandaloneHtml(SOURCE, { fallbackTitle: "t", includeMemos: true });
  assert.equal((withMemos.match(/class="memo-ref"/g) || []).length, 2);
  assert.match(withMemos, /<section class="memo-notes"><h2>메모<\/h2><ol><li><span class="memo-quote">“첫 문장”<\/span> 근거를 덧붙이세요/);
});

test("메모에 쓴 사람(author)을 남기고, 다시 열어도 그대로다 (옛 메모는 author 없이 둔다)", () => {
  const { node, schema } = load("가나다 라마바\n");
  const extensions = createEditorExtensions({ book: false });
  const memoStore = extensions.find((extension) => extension.name === "memoStore");
  // 편집기에서는 ContentEditor가 storage.author에 사용자 이름을 넣는다
  const commands = memoStore.config.addCommands.call({ name: "memoStore", storage: { author: "홍길동" } });
  let state = EditorState.create({ schema, doc: node });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 4)));
  commands.addMemo("근거를 덧붙이세요")({ state, tr: state.tr, dispatch: (tr) => (state = state.apply(tr)) });
  assert.equal(listMemos(state.doc)[0].author, "홍길동");
  const stored = formatMemoStore(listMemos(state.doc).map(({ id, date, author, text }) => ({ id, date, author, text })));
  assert.match(stored, /"author":"홍길동"/);
  assert.equal(parseMemoStore(stored.split("\n").slice(1, -1).join("\n"))[0].author, "홍길동");
  // author가 없는 옛 메모는 쓸 때도 author를 넣지 않는다 (원문이 바뀌지 않게)
  assert.doesNotMatch(formatMemoStore([{ id: "1", date: "2026-10-06", text: "옛 메모" }]), /author/);
});

// 메모 답장 (2026-11-16): 메모 줄의 replies. 답장이 없는 메모 줄은 전과 같고, 있는 문서도 고치지 않으면 그대로 저장된다
const REPLY_SOURCE = [
  '<span data-memo="1">첫 문장</span>에 메모가 있어요.',
  "",
  "<!-- wenote:memos",
  '{"id":"1","date":"2026-11-15","author":"루바토","text":"괜찮을까요?","replies":[{"id":"ra","date":"2026-11-16 09:10","author":"진명","text":"네 괜찮아요"},{"id":"rb","date":"2026-11-16 09:12","text":"좋아요 --\\u003e","edited":"2026-11-16 09:20"}]}',
  '{"id":"2","date":"2026-11-15","text":"답장 없는 메모"}',
  "-->",
  "",
].join("\n");

test("답장이 있는 메모를 읽고, 고치지 않고 저장하면 한 글자도 바뀌지 않는다", async () => {
  const { mergeMemoLists } = await import("../editor/lib/memos.js");
  for (const book of [false, true]) {
    const { doc, rawCount, manager, baseline, node } = load(REPLY_SOURCE, book);
    assert.equal(rawCount, 0);
    const [memo] = listMemos(node);
    assert.deepEqual(
      memo.replies.map(({ id, author, text, edited }) => ({ id, author, text, edited })),
      [
        { id: "ra", author: "진명", text: "네 괜찮아요", edited: undefined },
        { id: "rb", author: undefined, text: "좋아요 -->", edited: "2026-11-16 09:20" },
      ]
    );
    assert.equal(editorDocToMarkdown(doc, manager, baseline), REPLY_SOURCE);
    assert.equal(mergeMemoLists([listMemos(node).filter((item) => item.anchored)]).length, 1);
  }
  assert.equal(formatMemoStore([{ id: "2", date: "2026-11-15", text: "답장 없는 메모", replies: [] }]), '<!-- wenote:memos\n{"id":"2","date":"2026-11-15","text":"답장 없는 메모"}\n-->');
  // 답장 모양이 다르면 원문 블록으로 둔다 (읽지 못한 것을 지우지 않게)
  assert.equal(parseMemoStore('{"id":"1","text":"x","replies":[{"id":1,"text":"y"}]}'), null);
  assert.equal(parseMemoStore('{"id":"1","text":"x","replies":"y"}'), null);
});

test("addMemoReply·updateMemoReply·removeMemoReply: 답장을 달고 고치고 지운다", () => {
  const { node, schema } = load("가나다 라마바\n");
  const extensions = createEditorExtensions({ book: false });
  const memoStore = extensions.find((extension) => extension.name === "memoStore");
  const commands = memoStore.config.addCommands.call({ name: "memoStore", storage: { author: "루바토" } });
  const run = (state, command) => {
    let next = state;
    const ok = command({ state, tr: state.tr, dispatch: (tr) => (next = state.apply(tr)) });
    return { state: next, ok };
  };
  let state = EditorState.create({ schema, doc: node });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 4)));
  ({ state } = run(state, commands.addMemo("괜찮을까요?")));
  const id = listMemos(state.doc)[0].id;
  assert.equal(run(state, commands.addMemoReply(id, "   ")).ok, false);
  assert.equal(run(state, commands.addMemoReply("없는 메모", "답장")).ok, false);
  ({ state } = run(state, commands.addMemoReply(id, " 네 괜찮아요 ", "진명")));
  ({ state } = run(state, commands.addMemoReply(id, "저도요")));
  let [memo] = listMemos(state.doc);
  assert.deepEqual(
    memo.replies.map(({ author, text }) => ({ author, text })),
    [
      { author: "진명", text: "네 괜찮아요" },
      { author: "루바토", text: "저도요" },
    ]
  );
  assert.match(memo.replies[0].date, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.notEqual(memo.replies[0].id, memo.replies[1].id);
  // 메모 글을 고쳐도 답장은 남는다
  ({ state } = run(state, commands.updateMemo(id, "고친 메모")));
  [memo] = listMemos(state.doc);
  assert.equal(memo.replies.length, 2);
  ({ state } = run(state, commands.updateMemoReply(id, memo.replies[0].id, "고친 답장")));
  [memo] = listMemos(state.doc);
  assert.equal(memo.replies[0].text, "고친 답장");
  assert.match(memo.replies[0].edited, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  assert.equal(run(state, commands.updateMemoReply(id, "없는 답장", "x")).ok, false);
  ({ state } = run(state, commands.removeMemoReply(id, memo.replies[0].id)));
  ({ state } = run(state, commands.removeMemoReply(id, listMemos(state.doc)[0].replies[0].id)));
  [memo] = listMemos(state.doc);
  // 마지막 답장을 지우면 replies 자체를 뺀다 (저장 줄이 답장 없는 메모와 같게)
  assert.equal("replies" in memo, false);
  assert.equal(memo.text, "고친 메모");
});

test("덩어리가 둘이면 같은 메모의 답장을 합친다 (함께 쓰기)", async () => {
  const { mergeMemoLists } = await import("../editor/lib/memos.js");
  const a = { id: "1", date: "2026-11-15", text: "메모", replies: [{ id: "ra", date: "2026-11-16 09:10", text: "가" }] };
  const b = { id: "1", date: "2026-11-15", text: "메모", replies: [{ id: "rb", date: "2026-11-16 09:05", text: "나" }, { id: "ra", date: "2026-11-16 09:10", text: "가 고침", edited: "2026-11-16 09:30" }] };
  const [merged] = mergeMemoLists([[a], [b]]);
  assert.deepEqual(merged.replies.map((reply) => reply.text), ["가 고침", "나"]);
  // 덩어리가 하나면 같은 객체를 돌려준다
  assert.equal(mergeMemoLists([[a]])[0], a);
});

test("메모를 함께 내보내면 답장도 메모 아래에 나온다", async () => {
  const { markdownToStandaloneHtml } = await import("../desktop/renderer/html/exportHtml.js");
  const html = await markdownToStandaloneHtml(REPLY_SOURCE, { fallbackTitle: "t", includeMemos: true });
  assert.match(html, /<ul class="memo-replies"><li><strong>진명<\/strong> 네 괜찮아요<span class="memo-date"> \(2026-11-16 09:10\)<\/span><\/li><li>좋아요 --><span class="memo-date"> \(2026-11-16 09:12\)/);
  const plain = await markdownToStandaloneHtml(REPLY_SOURCE, { fallbackTitle: "t" });
  assert.ok(!plain.includes("네 괜찮아요"));
});
