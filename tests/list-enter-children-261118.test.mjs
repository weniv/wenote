// 하위 항목이 있는 목록 항목 끝 Enter (11/18 위룸 "하위에 있던 것이 새 줄의 하위로 들어간다", listEnterChildren.js).
// 위룸은 새 항목을 첫 하위 항목으로 넣어 원래 하위 항목이 그대로 위 항목에 딸리게 한다. 다른 편집기는 전처럼.
import assert from "node:assert/strict";
import test from "node:test";
import { Editor } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";

const MODES = {
  room: { book: false, directives: true },
  plain: { book: false, directives: false },
};

// 머리 없는 편집기: 확장이 만드는 플러그인으로 상태를 만들고, 글자는 handleTextInput, 키는 handleKeyDown을 차례로 불러 흉내 낸다
const editorOf = (source, mode = "room") => {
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
    hasFocus: () => true,
    endOfTextblock: () => true,
  };
  Object.defineProperty(real, "view", { configurable: true, get: () => view });
  Object.defineProperty(real, "state", { configurable: true, get: () => view.state });
  const type = (text) => {
    for (const char of text) {
      const { from, to } = view.state.selection;
      const handled = view.state.plugins.some((plugin) => plugin.props.handleTextInput?.call(plugin, view, from, to, char));
      if (!handled) view.dispatch(view.state.tr.insertText(char, from, to));
    }
  };
  const press = (key) => {
    const event = { key, keyCode: 0, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, preventDefault() {}, stopPropagation() {} };
    const handled = view.state.plugins.some((plugin) => plugin.props.handleKeyDown?.call(plugin, view, event));
    assert.ok(handled, `${key}를 편집기가 받지 않았다`);
  };
  /** text 블록의 끝(atEnd) 또는 처음에 커서 */
  const cursorIn = (text, atEnd = true) => {
    let pos = null;
    view.state.doc.descendants((node, nodePos) => {
      if (pos === null && node.isTextblock && node.textContent === text) pos = atEnd ? nodePos + 1 + node.content.size : nodePos + 1;
    });
    assert.notEqual(pos, null, text);
    view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, pos)));
  };
  /** 맨 위 블록 모양: 목록은 종류[항목 수], 나머지는 종류"글" */
  const shape = (doc = view.state.doc) =>
    doc.content.content
      .filter((node) => !(node.type.name === "paragraph" && !node.content.size))
      .map((node) => (node.type.name.endsWith("List") ? `${node.type.name}[${node.childCount}]` : `${node.type.name}"${node.textContent}"`))
      .join(" ");
  const save = () => editorDocToMarkdown(view.state.doc.toJSON(), manager).trim();
  return { view, type, press, cursorIn, shape, save, destroy: () => real.destroy() };
};

/** 목록 나무: 항목마다 깊이만큼 들여 쓴 글 */
const outline = (doc) => {
  const lines = [];
  const walk = (node, depth) =>
    node.forEach((child) => {
      if (child.type.name === "listItem" || child.type.name === "taskItem") {
        lines.push(`${"  ".repeat(depth)}${child.firstChild.textContent}`);
        child.forEach((inner, _offset, index) => index > 0 && walk(inner, depth + 1));
      } else if (child.type.name.endsWith("List")) walk(child, depth);
    });
  walk(doc, 0);
  return lines.join("\n");
};

test("위룸: 하위 항목이 있는 항목 끝 Enter는 새 항목을 첫 하위 항목으로 넣는다", () => {
  for (const source of ["* 가\n  * 나\n* 다\n", "- 가\n  - 나\n"]) {
    const editor = editorOf(source);
    editor.cursorIn("가");
    editor.press("Enter");
    editor.type("새");
    assert.equal(outline(editor.view.state.doc).split("\n").slice(0, 3).join("\n"), "가\n  새\n  나", source);
    editor.destroy();
  }
});

test("위룸: 글 가운데 Enter는 커서 뒤 글을 첫 하위 항목으로 옮긴다", () => {
  const editor = editorOf("- 가나\n  - 다\n");
  editor.cursorIn("가나");
  const { from } = editor.view.state.selection;
  editor.view.dispatch(editor.view.state.tr.setSelection(TextSelection.create(editor.view.state.doc, from - 1)));
  editor.press("Enter");
  assert.equal(outline(editor.view.state.doc), "가\n  나\n  다");
  editor.type("X");
  assert.equal(outline(editor.view.state.doc), "가\n  X나\n  다");
  editor.destroy();
});

test("위룸: 번호·할 일 하위 목록도 같은 종류 항목으로 넣는다", () => {
  const ordered = editorOf("1. 가\n   1. 나\n");
  ordered.cursorIn("가");
  ordered.press("Enter");
  ordered.type("새");
  assert.equal(outline(ordered.view.state.doc), "가\n  새\n  나");
  assert.equal(ordered.save(), "1. 가\n   1. 새\n   2. 나");
  ordered.destroy();

  const task = editorOf("- [ ] 가\n  - [x] 나\n");
  task.cursorIn("가");
  task.press("Enter");
  task.type("새");
  assert.equal(outline(task.view.state.doc), "가\n  새\n  나");
  assert.match(task.save(), /^- \[ \] 가\n {2}- \[ \] 새\n {2}- \[x\] 나$/);
  task.destroy();
});

test("위룸: 하위 항목이 없거나 줄 맨 앞이면 전처럼", () => {
  const flat = editorOf("- 가\n- 나\n");
  flat.cursorIn("가");
  flat.press("Enter");
  flat.type("새");
  assert.equal(outline(flat.view.state.doc), "가\n새\n나");
  flat.destroy();

  const start = editorOf("- 가\n  - 나\n");
  start.cursorIn("가", false);
  start.press("Enter");
  assert.equal(outline(start.view.state.doc), "\n가\n  나");
  start.destroy();
});

test("일반 편집기는 전처럼 새 항목이 하위 목록을 가져간다", () => {
  const editor = editorOf("- 가\n  - 나\n", "plain");
  editor.cursorIn("가");
  editor.press("Enter");
  editor.type("새");
  assert.equal(outline(editor.view.state.doc), "가\n새\n  나");
  editor.destroy();
});
