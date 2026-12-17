// 위룸 하위 페이지 링크 잠금 (pageLinks.js lock, 10/30 요청 "하위 페이지 이름은 앞의 점으로만 고친다")
// 본문에서 링크 글자를 바로 고치지 못하고, 블록 메뉴 '이름 바꾸기'(setPageLinkText)와 남의 변경만 글자를 바꾼다.
import assert from "node:assert/strict";
import test from "node:test";
import { Editor } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { editsLockedText, pageLinkHrefOf, pageLinksKey, setPageLinkText } from "../editor/lib/pageLinks.js";
import { selectedRows } from "../editor/lib/blockSelection.js";

const manager = getMarkdownManager({ book: false });
const isRoomPage = (href) => /^\/room\/[a-z0-9]+\/?$/.test(href);
const SOURCE = "앞 문단\n\n[회의록](/room/abc123def456)\n\n뒤 문단\n";

// 머리 없는 편집기(element: null)는 플러그인을 붙이지 않으므로, 확장이 만드는 플러그인으로 상태를 만들고 dispatch를 흉내 낸다
const editorOf = (source = SOURCE, lock = true) => {
  const real = new Editor({
    element: null,
    extensions: createEditorExtensions({ openLink: () => {}, isPageLink: isRoomPage, lockPageLinks: lock }),
    content: markdownToEditorDoc(source, manager).doc,
  });
  const view = {
    state: EditorState.create({ doc: real.state.doc, plugins: real.extensionManager.plugins }),
    dispatch(tr) {
      this.state = this.state.apply(tr);
    },
  };
  return {
    view,
    get state() {
      return view.state;
    },
    extensionManager: real.extensionManager,
    isDestroyed: false,
    destroy: () => real.destroy(),
  };
};
const save = (editor) => editorDocToMarkdown(editor.state.doc.toJSON(), manager).trim();
const textPos = (doc, marker) => {
  let at = null;
  doc.descendants((node, pos) => {
    if (at === null && node.isText && node.text.includes(marker)) at = pos + node.text.indexOf(marker);
  });
  return at;
};
const press = (editor, key) => {
  const plugin = editor.state.plugins.find((entry) => entry.spec.key === pageLinksKey);
  return plugin.props.handleKeyDown(editor.view, { key, isComposing: false });
};
const putCursor = (editor, pos) => editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos)));

test("잠그면 링크 글자 안에 치거나 지우는 거래는 버린다", () => {
  const editor = editorOf();
  const at = textPos(editor.state.doc, "의록");
  editor.view.dispatch(editor.state.tr.insertText("X", at));
  editor.view.dispatch(editor.state.tr.delete(at, at + 1));
  // 링크 글자 끝 바로 뒤에 치는 것도 링크 글자를 바꾸는 것이다
  editor.view.dispatch(editor.state.tr.insertText("Y", textPos(editor.state.doc, "록") + 1));
  assert.equal(save(editor), SOURCE.trim());
  editor.destroy();
});

test("잠가도 블록째 지우기와 다른 줄 고치기는 된다", () => {
  const editor = editorOf();
  const $link = editor.state.doc.resolve(textPos(editor.state.doc, "회의록"));
  editor.view.dispatch(editor.state.tr.insertText("!", textPos(editor.state.doc, "앞 문단") + 4));
  editor.view.dispatch(editor.state.tr.delete($link.before(), $link.after()));
  assert.equal(save(editor), "앞 문단!\n\n뒤 문단");
  editor.destroy();
});

test("이름 바꾸기(setPageLinkText)와 남의 변경은 잠금을 지나간다", () => {
  const editor = editorOf("[회의록](/room/abc123def456)\n\n중간\n\n[회의록](/room/abc123def456)\n");
  assert.equal(setPageLinkText(editor, "/room/abc123def456", "  10월 회의록 "), 2);
  assert.equal(save(editor), "[10월 회의록](/room/abc123def456)\n\n중간\n\n[10월 회의록](/room/abc123def456)");
  const remote = editor.state.tr.insertText("원격 ", textPos(editor.state.doc, "10월"));
  remote.setMeta("y-sync$", { isChangeOrigin: true });
  editor.view.dispatch(remote);
  assert.match(save(editor), /^원격 \[10월 회의록\]/);
  editor.destroy();
});

test("잠그지 않으면(wenote 데스크톱) 링크 글자를 그대로 고친다", () => {
  const editor = editorOf(SOURCE, false);
  editor.view.dispatch(editor.state.tr.insertText("새 ", textPos(editor.state.doc, "의록")));
  assert.match(save(editor), /\[회새 의록\]/);
  editor.destroy();
});

test("바로 뒤 줄 맨 앞 Backspace는 두 줄을 합치지 않고 링크 블록을 고른다", () => {
  const editor = editorOf();
  putCursor(editor, textPos(editor.state.doc, "뒤 문단"));
  assert.equal(press(editor, "Backspace"), true);
  const rows = selectedRows(editor.state);
  assert.equal(rows?.length, 1);
  assert.equal(editor.state.doc.nodeAt(rows[0]).textContent, "회의록");
  assert.equal(save(editor), SOURCE.trim());
  editor.destroy();
});

test("링크 바로 뒤 빈 줄에서 Backspace는 빈 줄만 지우고 링크 블록을 고른다", () => {
  const editor = editorOf("[회의록](/room/abc123def456)\n\n<br>\n\n뒤\n");
  const $link = editor.state.doc.resolve(textPos(editor.state.doc, "회의록"));
  const empty = $link.after();
  if (editor.state.doc.nodeAt(empty)?.content.size !== 0) {
    // 빈 줄 표기가 바뀌었으면 직접 빈 문단을 끼운다
    editor.view.dispatch(editor.state.tr.insert(empty, editor.state.schema.nodes.paragraph.create()));
  }
  const before = editor.state.doc.childCount;
  putCursor(editor, empty + 1);
  assert.equal(press(editor, "Backspace"), true);
  assert.equal(editor.state.doc.childCount, before - 1);
  assert.equal(editor.state.doc.nodeAt(selectedRows(editor.state)[0]).textContent, "회의록");
  editor.destroy();
});

test("커서가 링크 안에 들어가 있으면 Enter는 아래에 새 줄, Backspace는 블록 고르기", () => {
  const editor = editorOf();
  putCursor(editor, textPos(editor.state.doc, "의록"));
  assert.equal(press(editor, "Enter"), true);
  assert.equal(editor.state.doc.childCount, 4);
  assert.equal(editor.state.doc.child(1).textContent, "회의록");
  assert.equal(editor.state.selection.$from.parent.content.size, 0);
  putCursor(editor, textPos(editor.state.doc, "의록"));
  assert.equal(press(editor, "Delete"), true);
  assert.equal(editor.state.doc.nodeAt(selectedRows(editor.state)[0]).textContent, "회의록");
  editor.destroy();
});

test("블록 메뉴는 문서 링크 블록의 주소를 안다 (보통 문단은 null)", () => {
  const editor = editorOf();
  const $link = editor.state.doc.resolve(textPos(editor.state.doc, "회의록"));
  assert.equal(pageLinkHrefOf(editor, $link.parent), "/room/abc123def456");
  assert.equal(pageLinkHrefOf(editor, editor.state.doc.firstChild), null);
  assert.equal(editsLockedText(editor.state.tr.insertText("Z", $link.pos), isRoomPage), true);
  editor.destroy();
});
