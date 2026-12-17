// 10/30 위룸 토글 키: 안쪽에서 Shift+Tab·첫 줄 맨 앞 Backspace는 토글 밖(바로 아래)으로 꺼내고, 토글 바로 아래 줄 Tab은 다시 넣는다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { liftFromToggle, sinkIntoToggle, toggleBackspaceLift, toggleLiftRange } from "../editor/lib/bookSyntax.js";

const extensions = createEditorExtensions({ undoRedo: false, directives: true });
const schema = getSchema(extensions);
const manager = getMarkdownManager({ book: false, directives: true });
const save = (doc) => editorDocToMarkdown(doc.toJSON(), manager).trim();
const textPos = (doc, marker, atEnd = false) => {
  let at = null;
  doc.descendants((node, pos) => {
    if (at === null && node.isText && node.text.includes(marker)) at = pos + node.text.indexOf(marker) + (atEnd ? marker.length : 0);
  });
  if (at === null) throw new Error(`no text ${marker}`);
  return at;
};

// 키 처리(ToggleKeys)가 부르는 함수들. 헤드리스 편집기에는 화면이 없어 키를 직접 누르지 못한다.
const KEYS = {
  "Shift-Tab": (state) => {
    const range = toggleLiftRange(state);
    return range ? liftFromToggle(state, range) : null;
  },
  Backspace: toggleBackspaceLift,
  Tab: sinkIntoToggle,
};

/** marker 글자 앞(atEnd면 뒤)에 커서를 두고 key를 누른 뒤의 { markdown, cursorText(커서가 든 줄 글), offset, state }. 받지 않으면 handled=false */
const press = (source, marker, key, { atEnd = false, to = null, doc: given = null } = {}) => {
  const doc = given || schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc);
  const from = textPos(doc, marker, atEnd);
  const before = EditorState.create({ doc, selection: TextSelection.create(doc, from, to ? textPos(doc, to, true) : from) });
  const tr = KEYS[key](before);
  const state = tr ? before.apply(tr) : before;
  const { $from } = state.selection;
  return { handled: Boolean(tr), markdown: save(state.doc), cursorText: $from.parent.textContent, offset: $from.parentOffset, state };
};

const TOGGLE = ":::toggle[제목]\n하나\n\n둘\n:::";

test("안쪽 마지막 줄에서 Shift+Tab: 그 줄이 토글 바로 아래로 나가고 커서는 그 줄 같은 자리", () => {
  const { markdown, cursorText, offset } = press(TOGGLE, "둘", "Shift-Tab", { atEnd: true });
  assert.equal(markdown, ":::toggle[제목]\n하나\n:::\n\n둘");
  assert.equal(cursorText, "둘");
  assert.equal(offset, 1);
});

test("안쪽 줄이 하나뿐이면 꺼낸 뒤 토글에는 빈 줄을 남긴다", () => {
  const { markdown, cursorText } = press(":::toggle[제목]\n하나\n:::", "하나", "Shift-Tab");
  assert.equal(markdown, ":::toggle[제목]\n\n:::\n\n하나");
  assert.equal(cursorText, "하나");
});

test("여러 줄을 끌어 고른 채 Shift+Tab: 고른 줄을 모두 순서대로 꺼낸다", () => {
  const { markdown, state } = press(":::toggle[제목]\n하나\n\n둘\n\n셋\n:::", "둘", "Shift-Tab", { to: "셋" });
  assert.equal(markdown, ":::toggle[제목]\n하나\n:::\n\n둘\n\n셋");
  assert.equal(state.doc.textBetween(state.selection.from, state.selection.to, "|"), "둘|셋");
});

test("안쪽 첫 줄 맨 앞 Backspace: 제목에 붙지 않고 토글 밖으로 나간다", () => {
  const { markdown, cursorText, offset } = press(":::toggle[제목]\n하나\n:::", "하나", "Backspace");
  assert.equal(markdown, ":::toggle[제목]\n\n:::\n\n하나");
  assert.equal(cursorText, "하나");
  assert.equal(offset, 0);
});

test("막 만든 토글의 빈 안쪽 줄에서 Backspace: 토글 밖 빈 줄로 나간다", () => {
  const doc = schema.nodeFromJSON({
    type: "doc",
    content: [{ type: "toggleBlock", content: [{ type: "toggleSummary", content: [{ type: "text", text: "제목" }] }, { type: "paragraph" }] }],
  });
  const inside = textPos(doc, "제목", true) + 2;
  const before = EditorState.create({ doc, selection: TextSelection.create(doc, inside) });
  assert.equal(before.selection.$from.parent.type.name, "paragraph");
  const state = before.apply(toggleBackspaceLift(before));
  const { $from } = state.selection;
  assert.equal($from.node(-1).type.name, "doc", "커서가 토글 밖에 있다");
  assert.equal(state.doc.childCount, 2);
  assert.equal(state.doc.firstChild.child(0).textContent, "제목", "제목은 그대로");
});

test("받지 않는 자리: 안쪽 둘째 줄 맨 앞·줄 가운데 Backspace, 제목, 목록·코드 안 Shift+Tab, 토글 아닌 줄 Tab", () => {
  assert.equal(press(TOGGLE, "둘", "Backspace").handled, false, "둘째 줄은 평소대로 위 줄에 붙는다");
  assert.equal(press(TOGGLE, "하나", "Backspace", { atEnd: true }).handled, false);
  assert.equal(press(TOGGLE, "제목", "Backspace").handled, false, "제목 맨 앞은 전처럼 토글을 푼다");
  assert.equal(press(TOGGLE, "제목", "Shift-Tab").handled, false);
  assert.equal(press(":::toggle[제목]\n- 가\n  - 나\n:::", "나", "Shift-Tab").handled, false, "목록 Shift+Tab이 먼저");
  assert.equal(press(":::toggle[제목]\n```js\ncode\n```\n:::", "code", "Shift-Tab").handled, false, "코드 내어쓰기가 먼저");
  assert.equal(press("하나\n\n둘", "둘", "Tab").handled, false);
  assert.equal(press("밖\n\n:::toggle[제목]\n하나\n:::", "밖", "Tab").handled, false);
});

test("토글 바로 아래 줄에서 Tab: 토글 안쪽 맨 끝으로 들어간다 (Shift+Tab의 반대)", () => {
  const { markdown, cursorText, offset } = press(":::toggle[제목]\n하나\n:::\n\n둘", "둘", "Tab", { atEnd: true });
  assert.equal(markdown, ":::toggle[제목]\n하나\n\n둘\n:::");
  assert.equal(cursorText, "둘");
  assert.equal(offset, 1);
  // 다시 Shift+Tab이면 제자리
  const back = press(null, "둘", "Shift-Tab", { doc: schema.nodeFromJSON(markdownToEditorDoc(markdown, manager).doc) });
  assert.equal(back.markdown, ":::toggle[제목]\n하나\n:::\n\n둘");
});

test("빈 안쪽 줄만 있는 토글 아래 줄 Tab은 그 빈 줄 자리로 들어간다", () => {
  const { markdown } = press(":::toggle[제목]\n\n:::\n\n하나", "하나", "Tab");
  assert.equal(markdown, ":::toggle[제목]\n하나\n:::");
});

test("토글 안 토글: Shift+Tab은 한 단계씩 바깥으로", () => {
  const source = "::::toggle[바깥]\n:::toggle[안]\n깊은 줄\n:::\n::::";
  const once = press(source, "깊은 줄", "Shift-Tab");
  assert.equal(once.markdown, "::::toggle[바깥]\n:::toggle[안]\n\n:::\n\n깊은 줄\n::::");
  const twice = press(once.markdown, "깊은 줄", "Shift-Tab");
  assert.equal(twice.markdown, "::::toggle[바깥]\n:::toggle[안]\n\n:::\n::::\n\n깊은 줄");
});
