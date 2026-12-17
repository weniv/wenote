// 글머리 목록 항목 맨 앞에 [ ]·[x]를 치면 할 일 항목이 된다 ("- [ ] "를 차례로 친 경우, markdownInput.js)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { TASK_ITEM_INPUT, bulletItemToTask } from "../editor/lib/markdownInput.js";

const schema = getSchema(createEditorExtensions({}));
const manager = getMarkdownManager({ book: false });

/** marker 글이 든 항목의 첫 문단 맨 앞 자리 */
const stateWith = (source, marker) => {
  const doc = schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc);
  let at = null;
  doc.descendants((node, pos) => {
    if (at === null && node.isText && node.text.startsWith(marker)) at = pos;
  });
  return { state: EditorState.create({ doc }), at };
};
const save = (state) => editorDocToMarkdown(state.doc.toJSON(), manager).trim();

test("규칙은 [ ]·[x]·[] 뒤 빈칸에 맞는다", () => {
  assert.ok(TASK_ITEM_INPUT.test("[ ] "));
  assert.ok(TASK_ITEM_INPUT.test("[x] "));
  assert.ok(TASK_ITEM_INPUT.test("[] "));
  assert.ok(!TASK_ITEM_INPUT.test("a [ ] "));
});

test("항목 하나뿐인 글머리 목록은 할 일 목록이 된다 ([x]면 체크한 채로)", () => {
  const { state, at } = stateWith("- [ ]할 일\n", "[ ]");
  const tr = bulletItemToTask(state, at, at + 3, false);
  assert.equal(save(state.apply(tr)), "- [ ] 할 일");
  const checked = stateWith("- [x]끝\n", "[x]");
  assert.equal(save(checked.state.apply(bulletItemToTask(checked.state, checked.at, checked.at + 3, true))), "- [x] 끝");
  // 커서는 할 일 글 맨 앞
  const next = state.apply(tr);
  assert.equal(next.selection.$from.parent.textContent, "할 일");
  assert.equal(next.selection.$from.parentOffset, 0);
});

test("가운데 항목이면 그 항목만 떼어 내고 앞뒤는 글머리 목록(기호 그대로)으로 남긴다", () => {
  const { state, at } = stateWith("* 하나\n* [ ]둘\n* 셋\n", "[ ]");
  const next = state.apply(bulletItemToTask(state, at, at + 3, false));
  assert.deepEqual(next.doc.toJSON().content.map((node) => node.type), ["bulletList", "taskList", "bulletList"]);
  assert.equal(next.doc.firstChild.attrs.marker, "*");
  assert.equal(save(next), "* 하나\n\n- [ ] 둘\n\n* 셋");
});

test("글머리 목록 첫 문단 맨 앞이 아니면(번호 목록, 글 가운데) 바꾸지 않는다", () => {
  const ordered = stateWith("1. [ ]번호\n", "[ ]");
  assert.equal(bulletItemToTask(ordered.state, ordered.at, ordered.at + 3), null);
  const middle = stateWith("- 앞 [ ]뒤\n", "앞");
  assert.equal(bulletItemToTask(middle.state, middle.at + 2, middle.at + 5), null);
});
