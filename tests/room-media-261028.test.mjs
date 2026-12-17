// 10/28 위룸 그림·메모 점검 반영: 숨은 메모 덩어리 지킴이, 빈 메모 고치기, 붙여 넣은 메모 번호, 올리는 중인 자리, 열어 둔 그림 따라가기
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { Slice } from "@tiptap/pm/model";
import { joinBackward, joinForward } from "@tiptap/pm/commands";
import { TrailingNode } from "@tiptap/extensions";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { formatMemoStore, listMemos, parseMemoStore, remapPastedMemos } from "../editor/lib/memos.js";
import { UploadTargets, createEditorImageTarget, followImagePos, uploadTargetsKey } from "../editor/lib/imageUploadTarget.js";
import { lineAtEnd } from "../editor/lib/endClick.js";

const extensions = createEditorExtensions({});
const schema = getSchema(extensions);
const manager = getMarkdownManager({ book: false });
const memoStoreExtension = extensions.find((extension) => extension.name === "memoStore");
const starterKit = extensions.find((extension) => extension.name === "starterKit");

const memoPlugins = (storage = { author: "", newId: null, pendingCopies: [] }) => memoStoreExtension.config.addProseMirrorPlugins.call({ storage });
// 편집기와 같은 TrailingNode 설정 (StarterKit trailingNode)
const trailingPlugins = () =>
  TrailingNode.config.addProseMirrorPlugins.call({ name: "trailingNode", options: { node: undefined, ...starterKit.options.trailingNode }, editor: { schema } });
const commandsOf = (storage) => memoStoreExtension.config.addCommands.call({ name: "memoStore", storage });
const run = (state, command) => {
  let next = state;
  const ok = command({ state, tr: state.tr, dispatch: (tr) => (next = state.apply(tr)) });
  return { state: next, ok };
};
const blocks = (doc) => {
  const out = [];
  doc.forEach((node) => out.push(node.type.name === "memoStore" ? `memoStore(${node.attrs.memos.length})` : `${node.type.name}:${node.textContent}`));
  return out;
};
const memo = (id) => schema.marks.memo.create({ id });
const STORE = { id: "m1", date: "2026-10-28", author: "가람", text: "확인 필요" };
// 메모 하나가 든 문서. after: 숨은 메모 뒤에 이어 친 줄 (예전 편집기·협업 서버가 만든 문서)
const docWithMemo = ({ after = null } = {}) =>
  schema.node("doc", null, [
    schema.node("paragraph", null, [schema.text("회의 "), schema.text("안건", [memo("m1")]), schema.text(" 정리")]),
    schema.node("paragraph", null, [schema.text("마지막 줄")]),
    schema.node("memoStore", { memos: [STORE] }),
    ...(after === null ? [] : [schema.node("paragraph", null, after ? [schema.text(after)] : [])]),
  ]);

test("숨은 메모 뒤 줄 맨 앞 Backspace: 메모 덩어리가 지워지지 않고 끝으로 돌아온다 (메모 내용 그대로)", () => {
  let state = EditorState.create({ schema, doc: docWithMemo({ after: "뒤에 친 줄" }), plugins: [...memoPlugins(), ...trailingPlugins()] });
  const start = state.doc.content.size - state.doc.lastChild.nodeSize + 1;
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, start)));
  // 플러그인 없이는 덩어리가 통째로 지워진다 (10/28 회의록의 빈 메모)
  let bare = EditorState.create({ schema, doc: state.doc, selection: state.selection });
  joinBackward(bare, (tr) => (bare = bare.apply(tr)));
  assert.equal(listMemos(bare.doc)[0].text, "");
  joinBackward(state, (tr) => (state = state.apply(tr)));
  assert.equal(state.doc.lastChild.type.name, "memoStore");
  assert.equal(listMemos(state.doc)[0].text, "확인 필요");
  assert.ok(blocks(state.doc).includes("paragraph:뒤에 친 줄"));
});

test("마지막 줄 끝 Delete: 메모 덩어리가 지워지지 않는다, 그 뒤에 빈 문단이 붙지 않는다", () => {
  let state = EditorState.create({ schema, doc: docWithMemo(), plugins: [...memoPlugins(), ...trailingPlugins()] });
  let end = 0;
  state.doc.forEach((node, offset) => {
    if (node.type.name === "paragraph") end = offset + node.nodeSize - 1;
  });
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, end)));
  joinForward(state, (tr) => (state = state.apply(tr)));
  assert.deepEqual(blocks(state.doc), ["paragraph:회의 안건 정리", "paragraph:마지막 줄", "memoStore(1)"]);
  assert.equal(listMemos(state.doc)[0].text, "확인 필요");
});

test("문서 끝까지 골라 지워도 앞에 남은 메모 표시의 내용은 지킨다, 표시까지 다 지우면 되살리지 않는다", () => {
  const plugins = memoPlugins();
  let state = EditorState.create({ schema, doc: docWithMemo(), plugins });
  const second = state.doc.child(0).nodeSize;
  state = state.apply(state.tr.delete(second, state.doc.content.size));
  assert.equal(listMemos(state.doc)[0].text, "확인 필요");
  state = EditorState.create({ schema, doc: docWithMemo(), plugins });
  state = state.apply(state.tr.delete(0, state.doc.content.size));
  assert.equal(blocks(state.doc).some((name) => name.startsWith("memoStore")), false);
});

test("메모 지우기(removeMemo)로 마지막 메모를 지우면 덩어리를 되살리지 않는다", () => {
  let state = EditorState.create({ schema, doc: docWithMemo(), plugins: memoPlugins() });
  ({ state } = run(state, commandsOf({}).removeMemo("m1")));
  assert.deepEqual(listMemos(state.doc), []);
  assert.equal(blocks(state.doc).some((name) => name.startsWith("memoStore")), false);
});

test("숨은 메모 뒤에 글이 있으면 편집할 때 덩어리를 끝으로 옮기고, 끝 덩어리 앞이 문단이 아니면 빈 문단을 둔다", () => {
  let state = EditorState.create({ schema, doc: docWithMemo({ after: "" }), plugins: [...memoPlugins(), ...trailingPlugins()] });
  const at = state.doc.content.size - 1;
  state = state.apply(state.tr.insertText("abc", at));
  assert.deepEqual(blocks(state.doc).slice(-2), ["paragraph:abc", "memoStore(1)"]);
  // 마지막 블록이 구분선이면 그 뒤(덩어리 앞)에 빈 문단
  const rule = schema.nodes.horizontalRule.create();
  state = state.apply(state.tr.insert(state.doc.content.size - state.doc.lastChild.nodeSize, rule));
  assert.deepEqual(blocks(state.doc).slice(-3), ["horizontalRule:", "paragraph:", "memoStore(1)"]);
});

test("맨 아래 빈 곳 누르기: 숨은 메모 뒤의 빈 문단으로 갈 때 덩어리를 끝으로 옮긴다 (그 줄 Backspace가 덩어리를 지우지 않게)", () => {
  let state = EditorState.create({ schema, doc: docWithMemo({ after: "" }) });
  state = state.apply(lineAtEnd(state));
  assert.deepEqual(blocks(state.doc).slice(-2), ["paragraph:", "memoStore(1)"]);
  assert.equal(state.selection.$from.parent.type.name, "paragraph");
  assert.equal(state.selection.$from.parent.content.size, 0);
  joinBackward(state, (tr) => (state = state.apply(tr)));
  assert.equal(listMemos(state.doc)[0].text, "확인 필요");
});

test("다른 사람의 변경(y-sync)으로 덩어리가 지워지면 이 편집기는 손대지 않는다 (협업은 memoMap이 맞춘다)", () => {
  let state = EditorState.create({ schema, doc: docWithMemo(), plugins: memoPlugins() });
  const store = state.doc.content.size - state.doc.lastChild.nodeSize;
  state = state.apply(state.tr.delete(store, state.doc.content.size).setMeta("y-sync$", { isChangeOrigin: true }));
  assert.equal(blocks(state.doc).some((name) => name.startsWith("memoStore")), false);
});

test("빈 메모 고치기: 덩어리나 번호가 없으면 새로 넣고, 고친 사람·시각을 남긴다 (저장 왕복)", () => {
  const commands = commandsOf({ author: "나래" });
  // 덩어리가 없는 문서 (표시만 남은 빈 메모)
  let state = EditorState.create({ schema, doc: schema.node("doc", null, [schema.node("paragraph", null, [schema.text("안건", [memo("m1")])])]) });
  assert.equal(listMemos(state.doc)[0].text, "");
  let result = run(state, commands.updateMemo("m1", "다시 쓴 메모"));
  assert.equal(result.ok, true);
  state = result.state;
  const [fixed] = listMemos(state.doc);
  assert.equal(fixed.text, "다시 쓴 메모");
  assert.equal(fixed.editedBy, "나래");
  assert.match(fixed.edited, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
  // 덩어리에 그 번호가 없는 메모
  state = EditorState.create({ schema, doc: docWithMemo() });
  state = state.apply(state.tr.addMark(1, 3, memo("m2")));
  state = run(state, commands.updateMemo("m2", "둘째")).state;
  assert.deepEqual(listMemos(state.doc).map((item) => [item.id, item.text]), [["m2", "둘째"], ["m1", "확인 필요"]]);
  // 빈 글은 고치지 않는다
  assert.equal(run(state, commands.updateMemo("m2", "  ")).ok, false);
  // 마크다운으로 저장하고 다시 열어도 고친 사람·시각이 남는다
  const saved = editorDocToMarkdown(state.doc.toJSON(), manager);
  assert.match(saved, /"editedBy":"나래"/);
  const reopened = schema.nodeFromJSON(markdownToEditorDoc(saved, manager).doc);
  const again = listMemos(reopened).find((item) => item.id === "m2");
  assert.equal(again.editedBy, "나래");
  assert.equal(again.edited, listMemos(state.doc).find((item) => item.id === "m2").edited);
  // 고치지 않은 메모는 표기가 그대로다
  assert.equal(formatMemoStore([STORE]), '<!-- wenote:memos\n{"id":"m1","date":"2026-10-28","author":"가람","text":"확인 필요"}\n-->');
  assert.deepEqual(parseMemoStore(formatMemoStore([STORE]).split("\n")[1]), [STORE]);
});

// 붙여 넣는 슬라이스: 메모를 단 글 한 문단 (store: 따라온 숨은 메모 덩어리)
const pastedSlice = (id, store = null) =>
  new Slice(
    schema.node("doc", null, [
      schema.node("paragraph", null, [schema.text("복사한 "), schema.text("글", [memo(id)])]),
      ...(store ? [schema.node("memoStore", { memos: store })] : []),
    ]).content,
    0,
    0
  );
const marksIn = (fragment) => {
  const ids = [];
  fragment.descendants((node) => {
    node.marks.forEach((mark) => mark.type.name === "memo" && ids.push(mark.attrs.id));
    return true;
  });
  return ids;
};

test("붙여넣기: 다른 페이지의 메모(내용 모름)는 표시를 빼고, 같은 문서에서 복사한 메모는 새 번호에 내용을 복사한다", () => {
  const storage = { author: "", newId: () => "m9", pendingCopies: [] };
  let state = EditorState.create({ schema, doc: docWithMemo(), plugins: memoPlugins(storage) });
  // 다른 페이지: 이 문서 덩어리에 없는 번호 → 빈 메모가 생기지 않게 표시를 뺀다
  const foreign = remapPastedMemos(pastedSlice("x7"), state, storage);
  assert.deepEqual(marksIn(foreign.content), []);
  // 같은 문서에서 복사 (원래 표시가 남아 있음): 새 번호 + 내용 복사
  const copied = remapPastedMemos(pastedSlice("m1"), state, storage);
  assert.deepEqual(marksIn(copied.content), ["m9"]);
  state = state.apply(state.tr.replaceSelection(copied).setMeta("uiEvent", "paste"));
  const memos = listMemos(state.doc);
  assert.deepEqual(memos.map((item) => [item.id, item.text]).sort(), [["m1", "확인 필요"], ["m9", "확인 필요"]]);
  assert.equal(state.doc.lastChild.type.name, "memoStore");
  assert.deepEqual(storage.pendingCopies, []);
});

test("붙여넣기: 잘라 낸 글을 다시 붙이면 번호 그대로, 따라온 덩어리는 빼고 그 내용을 쓴다", () => {
  const storage = { author: "", newId: null, pendingCopies: [] };
  // 잘라 냄: 덩어리에는 있고 본문에 표시가 없다
  let state = EditorState.create({
    schema,
    doc: schema.node("doc", null, [schema.node("paragraph", null, [schema.text("남은 글")]), schema.node("memoStore", { memos: [STORE] })]),
    plugins: memoPlugins(storage),
  });
  const cut = remapPastedMemos(pastedSlice("m1"), state, storage);
  assert.deepEqual(marksIn(cut.content), ["m1"]);
  assert.deepEqual(storage.pendingCopies, []);
  // 다른 문서에서 문서 끝까지 복사 (덩어리가 따라옴): 덩어리는 빼고, 같은 번호(1)가 이미 있으면 새 번호
  state = EditorState.create({ schema, doc: docWithMemo(), plugins: memoPlugins(storage) });
  const theirs = { id: "m1", date: "2026-10-01", text: "다른 문서의 메모" };
  const carried = remapPastedMemos(pastedSlice("m1", [theirs]), state, storage);
  let hasStore = false;
  carried.content.descendants((node) => {
    if (node.type.name === "memoStore") hasStore = true;
  });
  assert.equal(hasStore, false);
  const [id] = marksIn(carried.content);
  assert.notEqual(id, "m1");
  state = state.apply(state.tr.replaceSelection(carried));
  assert.equal(listMemos(state.doc).find((item) => item.id === id).text, "다른 문서의 메모");
  assert.equal(listMemos(state.doc).find((item) => item.id === "m1").text, "확인 필요");
});

test("끌어 옮기기(moving)는 번호를 바꾸지 않는다", () => {
  const storage = { author: "", newId: () => "m9", pendingCopies: [] };
  const state = EditorState.create({ schema, doc: docWithMemo(), plugins: memoPlugins(storage) });
  assert.deepEqual(marksIn(remapPastedMemos(pastedSlice("m1"), state, storage, { moving: true }).content), ["m1"]);
});

// 올리는 중인 자리 (UploadTargets)
const fakeEditor = (doc, storage = {}) => {
  const editor = {
    state: EditorState.create({ schema, doc, plugins: UploadTargets.config.addProseMirrorPlugins.call({}) }),
    storage,
    isDestroyed: false,
    on: () => {},
    off: () => {},
    view: { dispatch: (tr) => (editor.state = editor.state.apply(tr)) },
  };
  return editor;
};
const listDoc = () =>
  schema.node("doc", null, [
    schema.node("bulletList", null, ["첫째", "둘째", "셋째"].map((text) => schema.node("listItem", null, [schema.node("paragraph", null, [schema.text(text)])]))),
    schema.node("paragraph", null, [schema.text("목록 뒤")]),
  ]);
const posAfter = (doc, text) => {
  let at = null;
  doc.descendants((node, pos) => {
    if (at === null && node.isText && node.text.includes(text)) at = pos + node.text.indexOf(text) + text.length;
    return at === null;
  });
  return at;
};
// y-tiptap처럼 맨 위 목록 블록을 통째로 바꿔 끼운다 (다른 사람이 첫째 항목을 고침)
const remoteReplaceList = (state) => {
  const list = state.doc.firstChild;
  const items = [];
  list.forEach((item, _offset, index) => items.push(index === 0 ? schema.node("listItem", null, [schema.node("paragraph", null, [schema.text("첫째 고침")])]) : item));
  return state.tr.replaceWith(0, list.nodeSize, schema.node("bulletList", null, items)).setMeta("y-sync$", { isChangeOrigin: true });
};

test("올리는 중 자리: '그림 올리는 중…' 상자를 보이고, 끝나면 그 자리에 넣고 상자를 치운다", () => {
  const editor = fakeEditor(listDoc());
  const target = createEditorImageTarget(editor, posAfter(editor.state.doc, "둘째"));
  const decorations = editor.state.plugins[0].props.decorations(editor.state);
  assert.equal(decorations.find().length, 1);
  target.insert({ url: "https://bucket.test/a.png", name: "a.png", size: 10 });
  target.dispose();
  assert.equal(uploadTargetsKey.getState(editor.state).size, 0);
  const item = editor.state.doc.firstChild.child(1);
  assert.equal(item.textContent, "둘째");
  let image = false;
  item.descendants((node) => {
    if (node.type.name === "image") image = true;
  });
  assert.equal(image, true);
});

test("올리는 동안 다른 사람이 같은 목록을 고치면: 위치 도우미가 있으면 그 자리, 없으면 예전처럼 목록 뒤로 밀린다", () => {
  // 위치 도우미 흉내: 상대 위치 = "둘째" 글자, 절대 위치 = 지금 문서에서 그 글자 뒤
  const positions = { toRelative: () => "둘째", toAbsolute: (state, relative) => posAfter(state.doc, relative) };
  const withHelper = fakeEditor(listDoc(), { collabPositions: positions });
  const helped = createEditorImageTarget(withHelper, posAfter(withHelper.state.doc, "둘째"));
  withHelper.view.dispatch(remoteReplaceList(withHelper.state));
  helped.insert({ url: "https://bucket.test/a.png", name: "a.png", size: 10 });
  assert.equal(withHelper.state.doc.firstChild.child(1).lastChild.type.name, "image");

  const bare = fakeEditor(listDoc());
  const lost = createEditorImageTarget(bare, posAfter(bare.state.doc, "둘째"));
  bare.view.dispatch(remoteReplaceList(bare.state));
  lost.insert({ url: "https://bucket.test/a.png", name: "a.png", size: 10 });
  assert.notEqual(bare.state.doc.firstChild.child(1).lastChild.type.name, "image");
});

test("열어 둔 그림 따라가기: 앞에 글이 들어오면 옮긴 자리, 블록을 바꿔 끼워도 같은 주소의 그림, 지워지면 null", () => {
  const image = (src) => schema.nodes.image.create({ src, alt: "" });
  let state = EditorState.create({ schema, doc: schema.node("doc", null, [schema.node("paragraph", null, [schema.text("위")]), image("a.png"), image("b.png")]) });
  const pos = state.doc.child(0).nodeSize + state.doc.child(1).nodeSize;
  let tr = state.tr.insert(0, schema.node("paragraph", null, [schema.text("새 줄")]));
  assert.equal(followImagePos(tr.doc, tr.mapping, pos, "b.png"), pos + 5);
  state = state.apply(tr);
  // 문서 전체를 바꿔 끼움 (위치 대응으로는 찾지 못함)
  tr = state.tr.replaceWith(0, state.doc.content.size, state.doc.content);
  assert.equal(tr.doc.nodeAt(followImagePos(tr.doc, tr.mapping, pos + 5, "b.png")).attrs.src, "b.png");
  tr = state.tr.delete(pos + 5, pos + 6);
  assert.equal(followImagePos(tr.doc, tr.mapping, pos + 5, "b.png"), null);
});

test("함께 쓰는 문서: 저장(saved)으로 다시 부르는 loadMarkdown이 올리는 중인 그림을 버리지 않는다, 바깥에서 올리는 중인지 묻는다", () => {
  const source = readFileSync(new URL("../editor/components/ContentEditor.jsx", import.meta.url), "utf8");
  const body = source.slice(source.indexOf("const loadMarkdown = useCallback("), source.indexOf("const result = markdownToEditorDoc("));
  assert.ok(body.indexOf("if (collaboration) {") < body.indexOf("uploadEpochRef.current += 1"), "함께 쓰는 문서 분기 뒤에서만 업로드를 버린다");
  assert.match(source, /isUploading: \(\) => uploadCountRef\.current > 0/);
  assert.match(source, /\.concat\(\[AiPrompt, UploadTargets\]\)/);
});
