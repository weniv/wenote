// 위룸: 빈 줄에 주소 하나만 붙여 넣으면 콘텐츠 카드로 (contentCardPaste.js, 11/10)
// 붙여넣기는 전처럼 링크로 들어가고, 쓰는 곳(resolveCard)이 카드를 주면 그 줄만 카드로 바꾼다. Ctrl+Z 한 번이면 링크로 돌아간다.
import assert from "node:assert/strict";
import test from "node:test";
import { Editor } from "@tiptap/core";
import { undo } from "@tiptap/pm/history";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { cardSpotOf, cardSwapTransaction, contentCardPasteKey, lineIsUrl, singleUrlOf } from "../editor/lib/contentCardPaste.js";

const site = getMarkdownManager({ book: false, directives: true });
const plain = getMarkdownManager({ book: false });
const URL_SECTION = "https://weniversity.co.kr/book/python/chapter03/03-2";
const CARD = { kind: "section", id: "345", title: "3.2 리스트" };
const CARD_LINE = '::content[3.2 리스트]{kind="section" id="345"}';

// 머리 없는 편집기(element: null)는 플러그인을 붙이지 않으므로, 확장이 만드는 플러그인으로 상태를 만들고 view를 흉내 낸다
const editorOf = (source, { directives = true, resolveCard = async () => CARD, editable = true } = {}) => {
  const manager = directives ? site : plain;
  const real = new Editor({
    element: null,
    extensions: createEditorExtensions({ directives, openLink: () => {} }),
    content: markdownToEditorDoc(source, manager).doc,
  });
  if (real.storage.embedBlock) real.storage.embedBlock.resolveCard = resolveCard;
  const view = {
    state: EditorState.create({ doc: real.state.doc, plugins: real.extensionManager.plugins }),
    editable,
    composing: false,
    isDestroyed: false,
    input: { shiftKey: false, lastKeyCode: 86 },
    dispatch(tr) {
      this.state = this.state.apply(tr);
    },
  };
  const plugin = view.state.plugins.find((entry) => entry.spec.key === contentCardPasteKey);
  return {
    view,
    plugin,
    real,
    get state() {
      return view.state;
    },
    save: () => editorDocToMarkdown(view.state.doc.toJSON(), manager).trim(),
    destroy: () => real.destroy(),
  };
};
const clipboard = (text, { files = [], html = "" } = {}) => ({
  clipboardData: { files, getData: (type) => (type === "text/plain" ? text : type === "text/html" ? html : "") },
});
/** 빈 문단들 가운데 n번째(0부터)의 안쪽 위치 */
const emptyLine = (doc, nth = 0) => {
  const found = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "paragraph" && node.content.size === 0) found.push(pos + 1);
  });
  return found[nth];
};
const putCursor = (editor, pos) => editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)));
/** 붙여넣기 사건 → 편집기가 하던 대로 링크 글자를 넣는다 */
const paste = (editor, url, event = clipboard(url)) => {
  const handled = editor.plugin?.props.handleDOMEvents.paste(editor.view, event);
  const { state } = editor;
  const link = state.schema.marks.link.create({ href: url });
  editor.view.dispatch(state.tr.replaceSelectionWith(state.schema.text(url, [link]), false));
  return handled;
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const jobs = (editor) => contentCardPasteKey.getState(editor.state).jobs;
const typesOf = (editor) => {
  const types = [];
  editor.state.doc.forEach((node) => types.push(node.type.name));
  return types;
};

test("주소 하나뿐인 글만 주소로 본다", () => {
  assert.equal(singleUrlOf(` ${URL_SECTION}\n`), URL_SECTION);
  assert.equal(singleUrlOf("http://localhost:3000/vod/1"), "http://localhost:3000/vod/1");
  for (const text of ["", "weniversity.co.kr/book/python", "이 주소 https://weniversity.co.kr/vod/1", "https://a.kr/1\nhttps://a.kr/2", "javascript:alert(1)", "https://", `https://a.kr/${"x".repeat(2100)}`, null]) {
    assert.equal(singleUrlOf(text), null, String(text).slice(0, 40));
  }
});

test("카드로 바꿀 수 있는 자리는 카드 블록을 둘 수 있는 빈 문단뿐이다", () => {
  const editor = editorOf("앞 글\n\n\n\n- 항목\n\n:::toggle[접기]\n안쪽\n:::\n");
  // 글이 있는 문단
  putCursor(editor, 2);
  assert.equal(cardSpotOf(editor.state), null);
  editor.destroy();

  const empty = editorOf("");
  putCursor(empty, 1);
  assert.equal(cardSpotOf(empty.state), 0);
  // 고른 범위가 있으면 아니다
  empty.view.dispatch(empty.state.tr.insertText("가나"));
  assert.equal(cardSpotOf(empty.state), null);
  empty.destroy();

  // 목록 항목의 빈 첫 줄에는 카드를 둘 수 없다
  const list = editorOf("- 항목");
  const { state } = list;
  let item = null;
  state.doc.descendants((node, pos) => {
    if (item === null && node.type.name === "listItem") item = pos;
  });
  list.view.dispatch(state.tr.delete(item + 2, item + 2 + "항목".length));
  putCursor(list, item + 2);
  assert.equal(list.state.selection.$from.parent.content.size, 0);
  assert.equal(cardSpotOf(list.state), null);
  list.destroy();

  // 표 칸의 빈 줄에도 둘 수 없다 (스키마는 블록을 받지만 tableCellGuard가 카드를 빈 문단으로 펴 주소가 사라졌다)
  const table = editorOf("| 가 | 나 |\n| --- | --- |\n| 1 | 2 |");
  let cellText = null;
  table.state.doc.descendants((node, pos) => {
    if (cellText === null && node.isText && node.text === "1") cellText = pos;
  });
  table.view.dispatch(table.state.tr.delete(cellText, cellText + 1));
  putCursor(table, cellText);
  assert.equal(table.state.selection.$from.parent.content.size, 0);
  assert.equal(cardSpotOf(table.state), null);
  // 칸 안 주소 줄은 바꾸는 거래도 만들지 않는다
  const link = table.state.schema.marks.link.create({ href: URL_SECTION });
  table.view.dispatch(table.state.tr.replaceSelectionWith(table.state.schema.text(URL_SECTION, [link]), false));
  assert.equal(cardSwapTransaction(table.state, table.state.selection.$from.before(), URL_SECTION, CARD), null);
  table.destroy();

  // 카드 노드를 모르는 편집기(블로그·게시판)는 아니다
  const blog = editorOf("", { directives: false });
  putCursor(blog, 1);
  assert.equal(cardSpotOf(blog.state), null);
  assert.equal(blog.plugin, undefined);
  blog.destroy();
});

test("빈 줄에 주소를 붙여 넣으면 링크가 들어간 뒤 카드로 바뀌고, 커서는 카드 아래 빈 줄에 있다", async () => {
  const editor = editorOf("앞 글\n\n");
  const { state } = editor;
  // 문서 끝에 빈 줄을 만들고 거기에 붙여 넣는다
  editor.view.dispatch(state.tr.insert(state.doc.content.size, state.schema.nodes.paragraph.create()));
  putCursor(editor, emptyLine(editor.state.doc));
  assert.equal(paste(editor, URL_SECTION), false, "붙여넣기 자체는 편집기가 한다");
  assert.equal(editor.save(), `앞 글\n\n[${URL_SECTION}](${URL_SECTION})`);
  assert.equal(jobs(editor).length, 1);
  await settle();
  assert.deepEqual(typesOf(editor), ["paragraph", "contentCardBlock", "paragraph"]);
  assert.equal(editor.save(), `앞 글\n\n${CARD_LINE}`);
  assert.equal(jobs(editor).length, 0);
  const { $from } = editor.state.selection;
  assert.equal($from.parent.type.name, "paragraph");
  assert.equal($from.parent.content.size, 0);
  assert.equal($from.before(), editor.state.doc.content.size - 2);
  editor.destroy();
});

test("Ctrl+Z 한 번이면 링크로 돌아가고 다시 카드로 바뀌지 않는다", async () => {
  const editor = editorOf("");
  putCursor(editor, 1);
  paste(editor, URL_SECTION);
  await settle();
  assert.equal(editor.save(), CARD_LINE);
  assert.equal(undo(editor.state, (tr) => editor.view.dispatch(tr)), true);
  assert.equal(editor.save(), `[${URL_SECTION}](${URL_SECTION})`);
  await settle();
  assert.equal(editor.save(), `[${URL_SECTION}](${URL_SECTION})`);
  // 한 번 더 되돌리면 붙여넣기 전
  undo(editor.state, (tr) => editor.view.dispatch(tr));
  assert.equal(editor.save(), "");
  editor.destroy();
});

test("카드로 만들 수 없는 주소·확인 실패는 링크 그대로 둔다", async () => {
  for (const resolveCard of [async () => null, async () => ({ kind: "evil", id: "1" }), async () => Promise.reject(new Error("끊김")), () => { throw new Error("바로 실패"); }]) {
    const editor = editorOf("", { resolveCard });
    putCursor(editor, 1);
    paste(editor, URL_SECTION);
    await settle();
    assert.equal(editor.save(), `[${URL_SECTION}](${URL_SECTION})`);
    assert.equal(jobs(editor).length, 0);
    editor.destroy();
  }
});

test("글 중간·고른 범위·서식 없이 붙이기·파일·읽기 전용·resolveCard 없음은 건드리지 않는다", async () => {
  let asked = 0;
  const resolveCard = async () => {
    asked += 1;
    return CARD;
  };
  // 글이 있는 줄
  const middle = editorOf("앞 글", { resolveCard });
  putCursor(middle, 3);
  paste(middle, URL_SECTION);
  assert.equal(jobs(middle).length, 0);
  middle.destroy();

  // 서식 없이 붙이기 (Ctrl+Shift+V)
  const shift = editorOf("", { resolveCard });
  putCursor(shift, 1);
  shift.view.input.shiftKey = true;
  paste(shift, URL_SECTION);
  assert.equal(jobs(shift).length, 0);
  // Shift+Insert는 보통 붙여넣기
  shift.view.input.lastKeyCode = 45;
  shift.view.dispatch(shift.state.tr.delete(1, shift.state.doc.content.size - 1));
  putCursor(shift, 1);
  paste(shift, URL_SECTION);
  assert.equal(jobs(shift).length, 1);
  await settle();
  assert.equal(shift.save(), CARD_LINE);
  shift.destroy();

  // 파일을 붙이는 중
  const files = editorOf("", { resolveCard });
  putCursor(files, 1);
  paste(files, URL_SECTION, clipboard(URL_SECTION, { files: [{}] }));
  assert.equal(jobs(files).length, 0);
  files.destroy();

  // 주소가 아닌 글, 여러 줄
  const text = editorOf("", { resolveCard });
  putCursor(text, 1);
  text.plugin.props.handleDOMEvents.paste(text.view, clipboard("그냥 글"));
  text.plugin.props.handleDOMEvents.paste(text.view, clipboard(`${URL_SECTION}\n${URL_SECTION}`));
  assert.equal(jobs(text).length, 0);
  text.destroy();

  // 읽기 전용
  const readonly = editorOf("", { resolveCard, editable: false });
  putCursor(readonly, 1);
  readonly.plugin.props.handleDOMEvents.paste(readonly.view, clipboard(URL_SECTION));
  assert.equal(jobs(readonly).length, 0);
  readonly.destroy();

  // 쓰는 곳이 resolveCard를 주지 않음 (블로그 등)
  const none = editorOf("", { resolveCard: null });
  putCursor(none, 1);
  paste(none, URL_SECTION);
  assert.equal(jobs(none).length, 0);
  none.destroy();

  await settle();
  assert.equal(asked, 1, "Shift+Insert 한 번만 물었다");
});

test("표 칸의 빈 줄에 붙여 넣으면 링크 그대로 남는다 (주소가 사라지지 않는다)", async () => {
  let asked = 0;
  const editor = editorOf("| 가 | 나 |\n| --- | --- |\n| 1 | 2 |", {
    resolveCard: async () => {
      asked += 1;
      return CARD;
    },
  });
  let cellText = null;
  editor.state.doc.descendants((node, pos) => {
    if (cellText === null && node.isText && node.text === "1") cellText = pos;
  });
  editor.view.dispatch(editor.state.tr.delete(cellText, cellText + 1));
  putCursor(editor, cellText);
  paste(editor, URL_SECTION);
  await settle();
  assert.equal(asked, 0);
  assert.ok(editor.save().includes(URL_SECTION), editor.save());
  assert.ok(!editor.save().includes("::content"));
  editor.destroy();
});

test("확인하는 사이 그 줄에 글을 더 쓰면 바꾸지 않는다", async () => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const editor = editorOf("", { resolveCard: () => gate.then(() => CARD) });
  putCursor(editor, 1);
  paste(editor, URL_SECTION);
  await settle();
  editor.view.dispatch(editor.state.tr.insertText(" 꼭 읽기"));
  release();
  await settle();
  assert.deepEqual(typesOf(editor), ["paragraph"]);
  assert.match(editor.save(), /꼭 읽기$/);
  assert.equal(jobs(editor).length, 0);
  editor.destroy();
});

test("확인하는 사이 앞에 블록이 생기거나 Enter를 쳐도 그 줄을 따라가 바꾼다", async () => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const editor = editorOf("", { resolveCard: () => gate.then(() => CARD) });
  putCursor(editor, 1);
  paste(editor, URL_SECTION);
  await settle();
  // 붙여 넣고 바로 Enter (커서는 아래 새 줄), 그리고 맨 위에 다른 글이 들어옴
  const { state } = editor;
  const end = state.doc.content.size;
  const enter = state.tr.insert(end, state.schema.nodes.paragraph.create());
  editor.view.dispatch(enter.setSelection(TextSelection.create(enter.doc, end + 1)));
  editor.view.dispatch(editor.state.tr.insert(0, editor.state.schema.nodes.paragraph.create(null, editor.state.schema.text("먼저 온 글"))));
  const cursorBefore = editor.state.selection.from;
  release();
  await settle();
  assert.deepEqual(typesOf(editor), ["paragraph", "contentCardBlock", "paragraph"]);
  assert.equal(editor.save(), `먼저 온 글\n\n${CARD_LINE}`);
  // 커서가 그 줄에 없었으니 빈 줄을 더 만들지 않고 커서도 그 문단에 그대로다
  assert.equal(editor.state.selection.$from.parent.content.size, 0);
  assert.equal(editor.state.doc.childCount, 3);
  assert.ok(Math.abs(editor.state.selection.from - cursorBefore) < URL_SECTION.length + 4);
  editor.destroy();
});

test("그 줄이 지워지면 기다리던 일도 버린다", async () => {
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const editor = editorOf("", { resolveCard: () => gate.then(() => CARD) });
  putCursor(editor, 1);
  paste(editor, URL_SECTION);
  await settle();
  const { state } = editor;
  editor.view.dispatch(state.tr.replaceWith(0, state.doc.content.size, state.schema.nodes.paragraph.create(null, state.schema.text("다른 글"))));
  release();
  await settle();
  assert.equal(editor.save(), "다른 글");
  assert.equal(jobs(editor).length, 0);
  editor.destroy();
});

test("카드 아래에 이미 빈 줄이 있으면 새로 만들지 않고 거기에 커서를 둔다", () => {
  const editor = editorOf("");
  const { state } = editor;
  const link = state.schema.marks.link.create({ href: URL_SECTION });
  editor.view.dispatch(state.tr.replaceWith(0, state.doc.content.size, [state.schema.nodes.paragraph.create(null, state.schema.text(URL_SECTION, [link])), state.schema.nodes.paragraph.create(), state.schema.nodes.paragraph.create(null, state.schema.text("뒤 글"))]));
  putCursor(editor, 1 + URL_SECTION.length);
  assert.equal(lineIsUrl(editor.state.doc, 0, URL_SECTION), true);
  const swap = cardSwapTransaction(editor.state, 0, URL_SECTION, CARD);
  editor.view.dispatch(swap.tr);
  assert.deepEqual(typesOf(editor), ["contentCardBlock", "paragraph", "paragraph"]);
  assert.equal(editor.state.selection.$from.before(), swap.landed);
  assert.equal(editor.state.selection.$from.parent.content.size, 0);
  // 주소가 아닌 줄·모양이 틀린 카드는 바꾸지 않는다
  assert.equal(cardSwapTransaction(editor.state, swap.landed + 2, URL_SECTION, CARD), null);
  assert.equal(cardSwapTransaction(state, 0, URL_SECTION, { kind: "book", id: "abc" }), null);
  editor.destroy();
});

test("카드로 바뀐 바로 뒤 Enter 한 번은 삼킨다 (붙여 넣고 Enter를 눌러도 빈 줄이 두 개 생기지 않게)", async () => {
  const editor = editorOf("");
  putCursor(editor, 1);
  paste(editor, URL_SECTION);
  await settle();
  const key = (name, extra = {}) => editor.plugin.props.handleKeyDown(editor.view, { key: name, ...extra });
  assert.equal(key("Enter"), true);
  assert.equal(key("Enter"), false, "두 번째 Enter는 보통대로");
  editor.destroy();

  // 글을 치고 나면 삼키지 않는다
  const typed = editorOf("");
  putCursor(typed, 1);
  paste(typed, URL_SECTION);
  await settle();
  typed.view.dispatch(typed.state.tr.insertText("가"));
  assert.equal(typed.plugin.props.handleKeyDown(typed.view, { key: "Enter" }), false);
  typed.destroy();

  // 다른 글쇠를 누른 뒤의 Enter, Shift+Enter도 삼키지 않는다
  const moved = editorOf("");
  putCursor(moved, 1);
  paste(moved, URL_SECTION);
  await settle();
  assert.equal(moved.plugin.props.handleKeyDown(moved.view, { key: "Enter", shiftKey: true }), false);
  assert.equal(moved.plugin.props.handleKeyDown(moved.view, { key: "Enter" }), false);
  moved.destroy();
});

test("한글 조합 중에는 바꾸지 않고 조합이 끝난 뒤에 바꾼다", async () => {
  const editor = editorOf("");
  putCursor(editor, 1);
  paste(editor, URL_SECTION);
  editor.view.composing = true;
  await settle();
  assert.deepEqual(typesOf(editor), ["paragraph"]);
  editor.view.composing = false;
  await new Promise((resolve) => setTimeout(resolve, 260));
  assert.equal(editor.save(), CARD_LINE);
  editor.destroy();
});
