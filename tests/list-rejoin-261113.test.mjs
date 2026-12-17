// 갈라진 목록 다시 잇기 (11/13 요청 "위룸 목록 간격이 군데군데 다르다", listRejoin.js).
// 목록 가운데에서 Enter 두 번(또는 Enter → Backspace)으로 빈 항목을 문단으로 뺐다가 그 문단을 Backspace로 지우면
// 같은 종류 목록 둘이 맞붙은 채 남아, 그 경계만 블록 간격(1.6rem)으로 벌어졌다. 위룸에서는 다시 한 목록으로 잇는다.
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

test("위룸: 목록 가운데에서 Enter 두 번으로 뺀 빈 줄을 Backspace로 지우면 다시 한 목록이다", () => {
  const editor = editorOf("- 가\n- 나\n- 다\n");
  editor.cursorIn("나");
  editor.press("Enter");
  editor.press("Enter");
  // 빈 줄이 있는 동안은 목록이 둘이다 (문단이 목록을 나눈다)
  assert.equal(editor.shape(), "bulletList[2] bulletList[1]");
  assert.equal(editor.view.state.doc.child(1).type.name, "paragraph");
  editor.press("Backspace");
  assert.equal(editor.shape(), "bulletList[3]");
  assert.equal(editor.save(), "- 가\n- 나\n- 다");
  editor.destroy();
});

test("위룸: 항목 끝 Enter 뒤 Backspace 두 번(새 줄 되돌리기)도 한 목록으로 돌아온다", () => {
  const editor = editorOf("- 가\n- 나\n- 다\n");
  editor.cursorIn("나");
  editor.press("Enter");
  editor.press("Backspace");
  editor.press("Backspace");
  assert.equal(editor.shape(), "bulletList[3]");
  assert.equal(editor.save(), "- 가\n- 나\n- 다");
  editor.destroy();
});

test("위룸: 번호 목록·할 일 목록도 다시 이어 번호가 이어진다", () => {
  const ordered = editorOf("1. 가\n2. 나\n3. 다\n");
  ordered.cursorIn("나");
  ordered.press("Enter");
  ordered.press("Enter");
  ordered.press("Backspace");
  assert.equal(ordered.shape(), "orderedList[3]");
  assert.equal(ordered.save(), "1. 가\n2. 나\n3. 다");
  ordered.destroy();

  const tasks = editorOf("- [ ] 가\n- [x] 나\n- [ ] 다\n");
  tasks.cursorIn("나");
  tasks.press("Enter");
  tasks.press("Enter");
  tasks.press("Backspace");
  assert.equal(tasks.shape(), "taskList[3]");
  assert.equal(tasks.save(), "- [ ] 가\n- [x] 나\n- [ ] 다");
  tasks.destroy();
});

test("위룸: 두 목록 사이 문단을 통째로 지우거나 다른 곳으로 옮겨도 잇는다 (기호가 다른 목록이어도)", () => {
  const editor = editorOf("- 가\n- 나\n\n사이\n\n* 다\n* 라\n\n끝\n");
  const { doc } = editor.view.state;
  const middle = doc.child(0).nodeSize;
  const paragraph = doc.child(1);
  // 끌어 옮기기(blockMove)처럼: 사이 문단을 지우고 문서 끝에 다시 넣는다
  const tr = editor.view.state.tr.delete(middle, middle + paragraph.nodeSize);
  tr.insert(tr.doc.content.size, paragraph);
  editor.view.dispatch(tr);
  assert.equal(editor.shape(), 'bulletList[4] paragraph"끝" paragraph"사이"');
  assert.equal(editor.save(), "- 가\n- 나\n- 다\n- 라\n\n끝\n\n사이");
  editor.destroy();
});

test("위룸: 목록 바로 밑에서 '1. '로 새로 시작한 번호 목록은 따로 둔다 (일부러 새로 매긴 번호)", () => {
  const editor = editorOf("1. 가\n2. 나\n\n끝\n");
  editor.cursorIn("끝", false);
  const at = editor.view.state.selection.from - 1;
  editor.view.dispatch(editor.view.state.tr.insert(at, editor.view.state.schema.nodes.paragraph.create()));
  editor.view.dispatch(editor.view.state.tr.setSelection(TextSelection.create(editor.view.state.doc, at + 1)));
  editor.type("1. 다");
  assert.equal(editor.shape(), 'orderedList[2] orderedList[1] paragraph"끝"');
  editor.destroy();
});

test("위룸: 처음부터 맞붙어 있던 목록(기호가 다른 마크다운 목록)은 그 안을 고쳐도 잇지 않는다", () => {
  const editor = editorOf("- 가\n- 나\n* 다\n* 라\n");
  assert.equal(editor.shape(), "bulletList[2] bulletList[2]");
  editor.cursorIn("나");
  editor.type(" 고침");
  editor.press("Enter");
  editor.type("새 항목");
  editor.cursorIn("다", false);
  editor.type("앞 ");
  assert.equal(editor.shape(), "bulletList[3] bulletList[2]");
  assert.equal(editor.save(), "- 가\n- 나 고침\n- 새 항목\n\n* 앞 다\n* 라");
  editor.destroy();
});

test("위룸: 다른 사람의 변경(y-sync)으로 맞붙은 목록은 이 편집기에서 잇지 않는다 (그 사람 편집기가 잇는다)", () => {
  const editor = editorOf("- 가\n\n사이\n\n- 나\n");
  const { doc } = editor.view.state;
  const from = doc.child(0).nodeSize;
  const tr = editor.view.state.tr.delete(from, from + doc.child(1).nodeSize);
  tr.setMeta("y-sync$", { isChangeOrigin: true });
  editor.view.dispatch(tr);
  assert.equal(editor.shape(), "bulletList[1] bulletList[1]");
  editor.destroy();
});

test("위룸: 인용·콜아웃 안의 목록도 잇는다", () => {
  const editor = editorOf("> - 가\n> - 나\n> - 다\n");
  editor.cursorIn("나");
  editor.press("Enter");
  editor.press("Enter");
  editor.press("Backspace");
  const quote = editor.view.state.doc.child(0);
  assert.equal(quote.type.name, "blockquote");
  assert.equal(editor.shape(quote), "bulletList[3]");
  editor.destroy();
});

// 독립 검토(11/13)가 찾은 흐름: 빈 줄에서 다시 "- "·"3. "을 쳐 위 목록으로 돌아가면, 그 줄은 위 목록에 붙지만
// 아래 목록과는 맞붙은 채 남았다 (앞 목록의 끝이 바뀌어 '편집 전부터 있던 목록'으로 알아보지 못했다)
test("위룸: Enter 두 번으로 빠져나온 줄에서 '- '·'3. '을 다시 치면 위아래 목록이 하나로 이어진다", () => {
  const bullet = editorOf("- 가\n- 나\n- 다\n");
  bullet.cursorIn("나");
  bullet.press("Enter");
  bullet.press("Enter");
  bullet.type("- 새");
  assert.equal(bullet.shape(), "bulletList[4]");
  assert.equal(bullet.save(), "- 가\n- 나\n- 새\n- 다");
  bullet.destroy();

  const ordered = editorOf("1. 가\n2. 나\n3. 다\n");
  ordered.cursorIn("나");
  ordered.press("Enter");
  ordered.press("Enter");
  ordered.type("3. 새");
  assert.equal(ordered.shape(), "orderedList[4]");
  assert.equal(ordered.save(), "1. 가\n2. 나\n3. 새\n4. 다");
  ordered.destroy();
});

test("위룸: 사이 블록과 함께 아래 목록의 첫 항목(또는 위 목록의 끝 항목)을 블록째 지워도 잇는다", async () => {
  const { deleteRows } = await import("../editor/lib/blockSelection.js");
  for (const [pick, expected] of [
    [["사이", "다"], "- 가\n- 나\n- 라"],
    [["나", "사이"], "- 가\n- 다\n- 라"],
  ]) {
    const editor = editorOf("- 가\n- 나\n\n사이\n\n- 다\n- 라\n");
    const rows = [];
    editor.view.state.doc.descendants((node, pos) => {
      if (node.isTextblock && pick.includes(node.textContent)) {
        const $pos = editor.view.state.doc.resolve(pos);
        rows.push($pos.parent.type.name === "listItem" ? $pos.before() : pos);
      }
    });
    editor.view.dispatch(deleteRows(editor.view.state, rows));
    assert.equal(editor.shape(), "bulletList[3]", pick.join("+"));
    assert.equal(editor.save(), expected, pick.join("+"));
    editor.destroy();
  }
});

test("위룸: 할 일 목록 밑에서 '[ ] '로 만든 할 일은 위 할 일 목록에 이어진다", () => {
  const editor = editorOf("- [ ] 가\n- [x] 나\n\n끝\n");
  editor.cursorIn("끝", false);
  const at = editor.view.state.selection.from - 1;
  editor.view.dispatch(editor.view.state.tr.insert(at, editor.view.state.schema.nodes.paragraph.create()));
  editor.view.dispatch(editor.view.state.tr.setSelection(TextSelection.create(editor.view.state.doc, at + 1)));
  editor.type("[ ] 다");
  assert.equal(editor.shape(), 'taskList[3] paragraph"끝"');
  assert.equal(editor.save(), "- [ ] 가\n- [x] 나\n- [ ] 다\n\n끝");
  editor.destroy();
});

test("위룸: 두 번호 목록 사이 빈 줄에서 '1. '로 새로 시작한 번호 목록은 위아래 어느 쪽에도 잇지 않는다", () => {
  const editor = editorOf("1. 가\n2. 나\n\n사이\n\n1. 다\n");
  editor.cursorIn("사이");
  const { from } = editor.view.state.selection;
  editor.view.dispatch(editor.view.state.tr.delete(from - "사이".length, from));
  editor.type("1. 새 목록");
  assert.equal(editor.shape(), "orderedList[2] orderedList[1] orderedList[1]");
  editor.destroy();
});

test("블로그·게시판·교재(위룸 밖)는 전처럼 둔다", () => {
  const editor = editorOf("- 가\n- 나\n- 다\n", "plain");
  editor.cursorIn("나");
  editor.press("Enter");
  editor.press("Enter");
  editor.press("Backspace");
  assert.equal(editor.shape(), "bulletList[2] bulletList[1]");
  editor.destroy();
});
