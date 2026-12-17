// 위룸 인용 입력 (11/01 요청 "인용 밑에 새 인용을 만들면 위 인용과 합쳐진다"): 줄 맨 앞 '" '·"| "는 늘 새 인용.
// 위룸의 "> "는 토글이고 인용은 '" '(따옴표)다.
// 위 인용에 이어 쓰려면 그 인용 안에서 Shift+Enter(줄바꿈). 블로그·교재 편집기는 오늘 전 그대로 (Tiptap 기본: 위 인용에 붙는다).
import assert from "node:assert/strict";
import test from "node:test";
import { Editor } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { BLOCK_ITEMS } from "../editor/lib/blockCatalog.js";

const MODES = {
  site: { book: false, directives: true },
  plain: { book: false, directives: false },
};

// 머리 없는 편집기(element: null)는 플러그인을 붙이지 않으므로, 확장이 만드는 플러그인으로 상태를 만들고
// 글자 치기는 플러그인 handleTextInput을 차례로 불러 흉내 낸다 (ProseMirror someProp과 같은 순서)
const editorOf = (mode, source) => {
  const options = MODES[mode];
  const manager = getMarkdownManager(options);
  const real = new Editor({
    element: null,
    extensions: createEditorExtensions({ ...options, undoRedo: false }),
    content: markdownToEditorDoc(source, manager).doc,
  });
  const view = {
    composing: false,
    state: EditorState.create({ doc: real.state.doc, plugins: real.extensionManager.plugins }),
    dispatch(tr) {
      this.state = this.state.apply(tr);
    },
  };
  // 입력 규칙은 editor.view로 문서를 읽고 바꾼다
  Object.defineProperty(real, "view", { configurable: true, get: () => view });
  Object.defineProperty(real, "state", { configurable: true, get: () => view.state });
  const type = (text) => {
    for (const char of text) {
      const { from, to } = view.state.selection;
      const handled = view.state.plugins.some((plugin) => plugin.props.handleTextInput?.call(plugin, view, from, to, char));
      if (!handled) view.dispatch(view.state.tr.insertText(char, from, to));
    }
  };
  const save = () => editorDocToMarkdown(view.state.doc.toJSON(), manager).trim();
  return { view, type, save, chain: () => real.chain(), destroy: () => real.destroy() };
};

// 문서 맨 끝 빈 문단에 커서를 둔다 (끝 블록이 빈 문단이 아니면 하나 붙인다)
const atEnd = (view) => {
  const last = view.state.doc.lastChild;
  if (last.type.name !== "paragraph" || last.content.size) {
    view.dispatch(view.state.tr.insert(view.state.doc.content.size, view.state.schema.nodes.paragraph.create()));
  }
  const end = view.state.doc.content.size - 1;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
  assert.equal(view.state.selection.$from.parent.type.name, "paragraph");
  assert.equal(view.state.selection.$from.parent.content.size, 0);
};
const quotes = (view) => view.state.doc.content.content.filter((node) => node.type.name === "blockquote");

for (const mark of ['"', "|", "“"]) {
  test(`위룸: 인용 바로 밑 빈 줄에서 "${mark} "를 치면 새 인용이 생긴다`, () => {
    const editor = editorOf("site", "> 첫 인용\n\n");
    atEnd(editor.view);
    editor.type(`${mark} 둘째 인용`);
    const found = quotes(editor.view);
    assert.equal(found.length, 2);
    assert.equal(found[0].textContent, "첫 인용");
    assert.equal(found[1].textContent, "둘째 인용");
    assert.equal(editor.save(), "> 첫 인용\n\n> 둘째 인용");
    editor.destroy();
  });
}

test("위룸: 인용이 아닌 줄 맨 앞 '\" '·'| '도 그대로 인용이 된다", () => {
  for (const mark of ['"', "|"]) {
    const editor = editorOf("site", "문단\n\n");
    atEnd(editor.view);
    editor.type(`${mark} 인용`);
    assert.equal(quotes(editor.view).length, 1, mark);
    assert.equal(editor.save(), "문단\n\n> 인용", mark);
    editor.destroy();
  }
});

test("위룸: 인용 안 Shift+Enter는 같은 인용 안 줄바꿈이다", () => {
  const editor = editorOf("site", "> 첫 줄\n");
  const { view } = editor;
  let end = null;
  view.state.doc.descendants((node, pos) => {
    if (node.isText) end = pos + node.nodeSize;
  });
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
  const { hardBreak } = view.state.schema.nodes;
  view.dispatch(view.state.tr.replaceSelectionWith(hardBreak.create()));
  editor.type("둘째 줄");
  assert.equal(quotes(view).length, 1);
  assert.equal(quotes(view)[0].childCount, 1);
  editor.destroy();
});

test("블로그·게시판 편집기: '> '는 오늘 전처럼 바로 위 인용에 붙는다 (위룸만 바꾼다)", () => {
  const editor = editorOf("plain", "> 첫 인용\n\n");
  atEnd(editor.view);
  editor.type("> 이어");
  const found = quotes(editor.view);
  assert.equal(found.length, 1);
  assert.equal(found[0].childCount, 2);
  editor.destroy();
});

test("위룸: 인용 밑 빈 줄에서 슬래시 메뉴 '인용'도 새 인용이다", () => {
  const editor = editorOf("site", "> 첫 인용\n\n");
  atEnd(editor.view);
  const quote = BLOCK_ITEMS.find((item) => item.key === "blockquote");
  assert.ok(quote.insert(editor.chain()).run());
  editor.type("둘째 인용");
  assert.equal(quotes(editor.view).length, 2);
  assert.equal(editor.save(), "> 첫 인용\n\n> 둘째 인용");
  editor.destroy();
});

const toggles = (view) => view.state.doc.content.content.filter((node) => node.type.name === "toggleBlock");

test("위룸: 빈 줄 맨 앞 '> '는 토글이 되고 커서는 제목에 있다", () => {
  const editor = editorOf("site", "문단\n\n");
  atEnd(editor.view);
  editor.type("> 자주 묻는 질문");
  const found = toggles(editor.view);
  assert.equal(found.length, 1);
  assert.equal(found[0].child(0).type.name, "toggleSummary");
  assert.equal(found[0].child(0).textContent, "자주 묻는 질문");
  assert.equal(found[0].childCount, 2);
  assert.equal(quotes(editor.view).length, 0);
  assert.equal(editor.view.state.selection.$from.parent.type.name, "toggleSummary");
  editor.destroy();
});

test("위룸: 글이 있는 줄 맨 앞에 '> '를 치면 그 글이 토글 제목이 된다", () => {
  const editor = editorOf("site", "정답 보기\n");
  const { view } = editor;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, 1)));
  editor.type("> ");
  const found = toggles(view);
  assert.equal(found.length, 1);
  assert.equal(found[0].child(0).textContent, "정답 보기");
  editor.destroy();
});

test("위룸: 토글이 올 수 없는 목록 항목 첫 줄에서는 '> '가 글자 그대로 남는다", () => {
  const editor = editorOf("site", "- 항목\n");
  const { view } = editor;
  let start = null;
  view.state.doc.descendants((node, pos) => {
    if (start === null && node.type.name === "paragraph") start = pos + 1;
  });
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, start)));
  editor.type("> ");
  assert.equal(toggles(view).length, 0);
  assert.equal(quotes(view).length, 0);
  assert.match(view.state.doc.textContent, /^> 항목/);
  editor.destroy();
});

test("Ctrl+Shift+H 형광펜은 위룸에만 있다 (위노트 앱은 메모장 모드 키)", () => {
  const names = (options) => createEditorExtensions({ ...options, undoRedo: false }).map((extension) => extension.name);
  assert.ok(names(MODES.site).includes("roomHighlightKey"));
  assert.ok(!names(MODES.plain).includes("roomHighlightKey"));
  assert.ok(!names({ book: true, directives: true }).includes("roomHighlightKey"));
});

test("위룸 Ctrl+Shift+H: 형광펜이 없으면 <mark>, 있으면(<mark>·교재 <highlight>) 모두 푼다 (서식 메뉴 단추와 같다)", async () => {
  const { RoomHighlightKey } = await import("../editor/lib/inlineTags.js");
  const manager = getMarkdownManager(MODES.site);
  const run = (source) => {
    const editor = new Editor({ element: null, extensions: createEditorExtensions({ ...MODES.site, undoRedo: false }), content: markdownToEditorDoc(source, manager).doc });
    const end = editor.state.doc.firstChild.nodeSize - 1;
    editor.commands.setTextSelection({ from: 1, to: end });
    RoomHighlightKey.config.addKeyboardShortcuts.call({ editor })["Mod-Shift-h"]();
    const out = editorDocToMarkdown(editor.state.doc.toJSON(), manager).trim();
    editor.destroy();
    return out;
  };
  assert.equal(run("형광펜\n"), "<mark>형광펜</mark>");
  assert.equal(run("<mark>형광펜</mark>\n"), "형광펜");
  assert.equal(run("<highlight>형광펜</highlight>\n"), "형광펜");
});
