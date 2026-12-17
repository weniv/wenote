// 목록 첫 항목의 Tab (11/11 요청 "첫 줄에 *를 하면 Tab을 눌러도 위 요소로 안 들어간다"): 바로 위 블록이 다른 목록이면
// 그 목록 마지막 항목의 하위로 들어간다 (blockIndent.js sinkIntoPreviousList). "- 가" 아래 "* 나"는 마크다운에서 다른 목록이라
// 앞 항목이 없어 Tab이 아무 일도 하지 않았다.
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { sinkIntoPreviousList } from "../editor/lib/blockIndent.js";

const schema = getSchema(createEditorExtensions({ directives: true }));
const manager = getMarkdownManager({ book: false, directives: true });
const save = (doc) => editorDocToMarkdown(doc.toJSON(), manager).trim();

/** text 글자 뒤(at)에 커서를 둔 상태 */
const stateAt = (source, text, at = 1) => {
  const doc = schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc);
  let pos = null;
  doc.descendants((node, nodePos) => {
    if (pos === null && node.isText && node.text.includes(text)) pos = nodePos + node.text.indexOf(text) + at;
  });
  return EditorState.create({ doc, selection: TextSelection.create(doc, pos) });
};
const tab = (state) => {
  const tr = sinkIntoPreviousList(state);
  return tr ? state.apply(tr) : null;
};
const cursorText = (state) => {
  const { $from } = state.selection;
  return { text: $from.parent.textContent, offset: $from.parentOffset };
};

test("'- 가' 아래 '* 나'에서 Tab: 가의 하위로 들어가고 커서는 그 자리", () => {
  const after = tab(stateAt("- 가\n* 나\n", "나"));
  assert.equal(save(after.doc), "- 가\n  * 나");
  assert.deepEqual(cursorText(after), { text: "나", offset: 1 });
});

test("번호 목록·할 일 목록 아래 글머리 목록도 위 마지막 항목의 하위로", () => {
  assert.equal(save(tab(stateAt("1. 가\n2. 나\n\n- 다\n", "다")).doc), "1. 가\n2. 나\n   - 다");
  assert.equal(save(tab(stateAt("- [ ] 가\n\n1. 나\n", "나")).doc), "- [ ] 가\n  1. 나");
});

test("위 항목에 같은 종류 하위 목록이 있으면 그 끝에 붙고, 아래 항목들은 제자리에 남는다", () => {
  const after = tab(stateAt("- 가\n  - 하위\n\n* 나\n* 다\n", "나"));
  assert.equal(save(after.doc), "- 가\n  - 하위\n  - 나\n\n* 다");
  assert.deepEqual(cursorText(after), { text: "나", offset: 1 });
});

test("옮기는 항목의 하위 항목도 함께 간다", () => {
  assert.equal(save(tab(stateAt("- 가\n* 나\n  * 나의 하위\n", "나")).doc), "- 가\n  * 나\n    * 나의 하위");
});

test("하위 목록 안에서도: 위 형제가 목록이면 들어간다", () => {
  assert.equal(save(tab(stateAt("- 바깥\n  1. 가\n  - 나\n", "나")).doc), "- 바깥\n  1. 가\n     - 나");
});

test("들어갈 곳이 없으면 그대로: 문서 첫 목록, 위가 문단·인용, 첫 항목이 아닌 항목", () => {
  assert.equal(tab(stateAt("- 가\n- 나\n", "가")), null);
  assert.equal(tab(stateAt("문단\n\n- 나\n", "나")), null);
  assert.equal(tab(stateAt("> 인용\n\n- 나\n", "나")), null);
  // 둘째 항목은 원래 Tab(sinkListItem)이 맡는다
  assert.equal(tab(stateAt("- 가\n* 나\n* 다\n", "다")), null);
});
