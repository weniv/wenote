// 위룸 메모(댓글)의 쓴 사람 (2026-11-19 대표)
//   "남이 작성한 댓글을 나도 고칠 수 있던데 자신 것만 고칠 수 있게, '지우기'는 다 있어도 괜찮다"
//   "닉네임을 바꿔도 이전 댓글 고칠 수 있게 (고유 ID, 사용자에겐 보여줄 필요는 없다)"
//   "방문자 댓글은 비밀번호 4자리 붙여서 작성, 페이지 소유자는 지울 수 있고"
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { checkMemoPin, formatMemoStore, isMemoPinCode, isOwnMemo, listMemos, makeMemoPin, parseMemoStore } from "../editor/lib/memos.js";

const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

const load = (markdown) => {
  const manager = getMarkdownManager({ book: false });
  const schema = getSchema(createEditorExtensions({ book: false }));
  const result = markdownToEditorDoc(markdown, manager);
  const node = schema.nodeFromJSON(result.doc);
  const doc = node.toJSON();
  return { node, schema, doc, manager, baseline: rekeyBaseline(result.baseline, doc) };
};

const memoCommands = (storage) => {
  const memoStore = createEditorExtensions({ book: false }).find((extension) => extension.name === "memoStore");
  return memoStore.config.addCommands.call({ name: "memoStore", storage });
};
const run = (state, command) => {
  let next = state;
  const ok = command({ state, tr: state.tr, dispatch: (tr) => (next = state.apply(tr)) });
  return { state: next, ok };
};

test("isOwnMemo: 회원 번호가 있으면 번호로만, 없는 옛 메모는 이름으로, 방문자 메모는 어느 회원의 것도 아니다", () => {
  // 번호가 같으면 닉네임을 바꿔도 내 것, 번호가 다르면 이름이 같아도 남의 것
  assert.equal(isOwnMemo({ author: "옛닉네임", authorId: "7" }, { id: 7, name: "새닉네임" }), true);
  assert.equal(isOwnMemo({ author: "호준", authorId: "8" }, { id: 7, name: "호준" }), false);
  assert.equal(isOwnMemo({ author: "호준", authorId: "7" }, { id: "", name: "호준" }), false);
  // 번호 없는 옛 메모
  assert.equal(isOwnMemo({ author: " 호준 " }, { id: 7, name: "호준" }), true);
  assert.equal(isOwnMemo({ author: "다른사람" }, { id: 7, name: "호준" }), false);
  assert.equal(isOwnMemo({ author: "" }, { id: "", name: "" }), false);
  assert.equal(isOwnMemo({}, { id: 7, name: "호준" }), false);
  // 방문자 메모
  assert.equal(isOwnMemo({ author: "방문자", pin: "p1.a.b" }, { id: 7, name: "방문자" }), false);
  assert.equal(isOwnMemo(null, { id: 7 }), false);
});

test("방문자 비밀번호: 숫자 4자리만, 메모마다 다른 값, 맞는 번호만 통과", async () => {
  assert.equal(isMemoPinCode("0123"), true);
  for (const bad of ["", "123", "12345", "12a4", " 1234", null]) assert.equal(isMemoPinCode(bad), false, String(bad));
  await assert.rejects(() => makeMemoPin("12"));
  const one = await makeMemoPin("0420");
  const two = await makeMemoPin("0420");
  assert.match(one, /^p1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
  assert.notEqual(one, two);
  assert.equal(one.includes("0420"), false);
  assert.equal(await checkMemoPin(one, "0420"), true);
  assert.equal(await checkMemoPin(two, "0420"), true);
  assert.equal(await checkMemoPin(one, "0421"), false);
  assert.equal(await checkMemoPin(one, "042"), false);
  assert.equal(await checkMemoPin("", "0420"), false);
  assert.equal(await checkMemoPin("p0.x.y", "0420"), false);
  assert.equal(await checkMemoPin("p1.!!!.y", "0420"), false);
});

test("authorId·pin은 메모·답장 줄에 남고 그대로 읽힌다. 없는 메모 줄은 전과 한 글자도 같다", () => {
  const markdown = [
    '<span data-memo="1">회원</span>과 <span data-memo="2">방문자</span>',
    "",
    "<!-- wenote:memos",
    '{"id":"1","date":"2026-11-19","author":"호준","text":"회원 메모","authorId":"7","replies":[{"id":"ra","date":"2026-11-19 10:00","author":"방문자","text":"방문자 답장","pin":"p1.c2FsdA.dmFs"}]}',
    '{"id":"2","date":"2026-11-19","author":"방문자","text":"방문자 메모","pin":"p1.c2FsdA.dmFs"}',
    '{"id":"3","date":"2026-10-06","text":"옛 메모"}',
    "-->",
    "",
  ].join("\n");
  const { node, doc, manager, baseline } = load(markdown);
  const memos = listMemos(node);
  assert.equal(memos.find((memo) => memo.id === "1").authorId, "7");
  assert.equal(memos.find((memo) => memo.id === "1").replies[0].pin, "p1.c2FsdA.dmFs");
  assert.equal(memos.find((memo) => memo.id === "2").pin, "p1.c2FsdA.dmFs");
  assert.equal(editorDocToMarkdown(doc, manager, baseline), markdown);
  // 다시 쓴 줄도 같은 모양 (번호·비밀번호는 쓴 사람 칸 뒤에)
  const body = markdown.split("\n").slice(3, 6).join("\n");
  assert.equal(formatMemoStore(parseMemoStore(body)), `<!-- wenote:memos\n${body}\n-->`);
  assert.equal(formatMemoStore([{ id: "3", date: "2026-10-06", text: "옛 메모" }]), '<!-- wenote:memos\n{"id":"3","date":"2026-10-06","text":"옛 메모"}\n-->');
});

test("addMemo·addMemoReply: 편집기의 회원 번호를 함께 남기고, 방문자는 pin을 남긴다", () => {
  const { node, schema } = load("가나다 라마바\n");
  const storage = { author: "호준", authorId: "7" };
  const commands = memoCommands(storage);
  let state = EditorState.create({ schema, doc: node });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 4)));
  ({ state } = run(state, commands.addMemo("회원 메모")));
  const id = listMemos(state.doc)[0].id;
  ({ state } = run(state, commands.addMemoReply(id, "회원 답장")));
  ({ state } = run(state, commands.addMemoReply(id, "방문자 답장", "방문자", { pin: "p1.a.b" })));
  // 번호가 없는 편집기(wenote 앱)는 전처럼 아무것도 더하지 않는다
  storage.authorId = "";
  ({ state } = run(state, commands.addMemoReply(id, "앱 답장")));
  const [memo] = listMemos(state.doc);
  assert.equal(memo.authorId, "7");
  assert.equal(memo.pin, undefined);
  assert.deepEqual(
    memo.replies.map(({ author, authorId, pin }) => ({ author, authorId, pin })),
    [
      { author: "호준", authorId: "7", pin: undefined },
      { author: "방문자", authorId: "7", pin: "p1.a.b" },
      { author: "호준", authorId: undefined, pin: undefined },
    ]
  );
});

test("방문자 편집기(회원 번호 없음)는 pin만 남긴다", () => {
  const { node, schema } = load("가나다 라마바\n");
  const commands = memoCommands({ author: "방문자", authorId: "" });
  let state = EditorState.create({ schema, doc: node });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1, 4)));
  ({ state } = run(state, commands.addMemo("방문자 메모", undefined, { pin: "p1.a.b" })));
  const [memo] = listMemos(state.doc);
  assert.equal(memo.author, "방문자");
  assert.equal(memo.pin, "p1.a.b");
  assert.equal("authorId" in memo, false);
  // 고쳐도 비밀번호는 그대로
  ({ state } = run(state, commands.updateMemo(memo.id, "고친 방문자 메모")));
  assert.equal(listMemos(state.doc)[0].pin, "p1.a.b");
});

test("번호 없는 옛 메모·답장을 쓴 사람이 고치면 회원 번호가 붙고, 그 뒤로는 닉네임을 바꿔도 내 것이다", () => {
  const markdown = [
    '<span data-memo="1">옛 글</span>',
    "",
    "<!-- wenote:memos",
    '{"id":"1","date":"2026-10-06","author":"호준","text":"옛 메모","replies":[{"id":"ra","date":"2026-10-06 10:00","author":"호준","text":"옛 답장"},{"id":"rb","date":"2026-10-06 10:01","author":"진명","text":"남의 답장"}]}',
    "-->",
    "",
  ].join("\n");
  const { node, schema } = load(markdown);
  const storage = { author: "호준", authorId: "7" };
  const commands = memoCommands(storage);
  let state = EditorState.create({ schema, doc: node });
  ({ state } = run(state, commands.updateMemo("1", "고친 메모")));
  ({ state } = run(state, commands.updateMemoReply("1", "ra", "고친 답장")));
  let [memo] = listMemos(state.doc);
  assert.equal(memo.authorId, "7");
  assert.equal(memo.replies[0].authorId, "7");
  // 남의 답장(번호 없음)에는 붙이지 않는다
  assert.equal(memo.replies[1].authorId, undefined);
  assert.equal(isOwnMemo(memo, { id: 7, name: "새닉네임" }), true);
  assert.equal(isOwnMemo(memo.replies[0], { id: 7, name: "새닉네임" }), true);
  // 진명이 자기 옛 답장을 고치면 진명의 번호가, 남(다른사람)이 고치면 아무 번호도 붙지 않는다
  storage.author = "진명";
  storage.authorId = "9";
  ({ state } = run(state, commands.updateMemoReply("1", "rb", "고친 남의 답장")));
  [memo] = listMemos(state.doc);
  assert.equal(memo.replies[1].authorId, "9");
  storage.author = "다른사람";
  ({ state } = run(state, commands.updateMemoReply("1", "ra", "x")));
  assert.equal(listMemos(state.doc)[0].replies[0].authorId, "7");
});

test("메모 카드: 회원은 내 것만 고치고 모두 지운다, 방문자는 비밀번호로 쓴 것만 비밀번호를 넣고 고치고 지운다", () => {
  const popover = source("../editor/components/MemoPopover.jsx");
  assert.match(popover, /ownOnly = false, me = null, pinMode = false/);
  assert.match(popover, /const canRevise = \(item\) => \(pinMode \? Boolean\(item\.pin\) : !ownOnly \|\| isOwnMemo\(item, me\)\)/);
  assert.match(popover, /const canRemove = \(item\) => \(pinMode \? Boolean\(item\.pin\) : true\)/);
  // 고치기·지우기는 모두 비밀번호 확인(withPin)을 거친다 (방문자 모드가 아니면 바로)
  assert.match(popover, /withPin\(memoKey, memo, \(\) => setDraft\(memo\.text\)\)/);
  assert.match(popover, /withPin\(memoKey, memo, remove\)/);
  assert.match(popover, /withPin\(replyKey\(reply\), reply, \(\) => setReplyEdit\(/);
  assert.match(popover, /withPin\(replyKey\(reply\), reply, \(\) => editor\.commands\.removeMemoReply\(memo\.id, reply\.id\)\)/);
  assert.match(popover, /if \(!pinMode \|\| unlocked\.has\(key\)\) run\(\);/);
  assert.match(popover, /const ok = await checkMemoPin\(asked\.pin, asked\.code\);/);
  // 방문자 답장은 비밀번호를 함께 받는다
  assert.match(popover, /owner = \{ pin: await makeMemoPin\(replyPin\) \};/);
  const selection = source("../editor/components/SelectionMenu.jsx");
  assert.match(selection, /const memoReady = Boolean\(\(memoDraft \|\| ""\)\.trim\(\)\) && \(!memoPin \|\| isMemoPinCode\(memoPinDraft\)\);/);
  assert.match(selection, /addMemo\(memoDraft, undefined, \{ pin \}\)/);
});

test("ContentEditor: 셋 다 기본 꺼짐(wenote 앱은 전과 같다), 방문자 모드는 회원 번호를 남기지 않는다", () => {
  const editor = source("../editor/components/ContentEditor.jsx");
  assert.match(editor, /memoAuthorId = "",/);
  assert.match(editor, /memoEditOwn = false,/);
  assert.match(editor, /memoPin = false,/);
  assert.match(editor, /editor\.storage\.memoStore\.authorId = memoPin \? "" : String\(memoAuthorId \?\? ""\);/);
  assert.match(editor, /me=\{\{ id: memoAuthorId, name: memoAuthor \}\}/);
  assert.match(editor, /pinMode=\{memoPin\}/);
  const app = source("../desktop/renderer/MarkdownView.jsx");
  assert.doesNotMatch(app, /memoEditOwn|memoPin|memoAuthorId/);
});
