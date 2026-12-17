// 줄 끝 인라인 코드·키보드 키 다음 Enter: 새 줄에 그 서식을 넘기지 않는다 (markBoundaries.js)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions } from "../editor/lib/editorExtensions.js";
import { stopCodeMarksAfterSplit } from "../editor/lib/markBoundaries.js";

const schema = getSchema(createEditorExtensions({}));
const paragraph = (...content) => schema.nodes.paragraph.create(null, content);

/** 문단 끝에서 Enter를 친 것처럼: 나누고, 넘어온 서식을 담고, 커서를 새 줄 맨 앞에 */
const pressEnterAtEnd = (marks) => {
  const doc = schema.nodes.doc.create(null, [paragraph(schema.text("파일 "), schema.text("a.tsx", [schema.marks.code.create()]))]);
  const end = doc.firstChild.nodeSize - 1;
  const oldState = EditorState.create({ doc, selection: TextSelection.create(doc, end) });
  const tr = oldState.tr.split(end);
  tr.setSelection(TextSelection.create(tr.doc, end + 2)).setStoredMarks(marks);
  return { oldState, newState: oldState.apply(tr) };
};

test("코드·키 서식은 빼고 굵게 같은 서식은 그대로 넘긴다", () => {
  const bold = schema.marks.bold.create();
  const { oldState, newState } = pressEnterAtEnd([schema.marks.code.create(), bold]);
  const tr = stopCodeMarksAfterSplit(oldState, newState);
  assert.ok(tr);
  assert.deepEqual(newState.apply(tr).storedMarks.map((mark) => mark.type.name), ["bold"]);
  const kbd = pressEnterAtEnd([schema.marks.kbd.create()]);
  assert.deepEqual(kbd.newState.apply(stopCodeMarksAfterSplit(kbd.oldState, kbd.newState)).storedMarks, []);
});

test("문서가 바뀌지 않은 때(빈 줄에서 일부러 코드 서식을 켬)나 넘어온 서식에 코드가 없으면 그대로", () => {
  const { oldState, newState } = pressEnterAtEnd([schema.marks.bold.create()]);
  assert.equal(stopCodeMarksAfterSplit(oldState, newState), null);
  const doc = schema.nodes.doc.create(null, [paragraph()]);
  const empty = EditorState.create({ doc, selection: TextSelection.create(doc, 1) });
  const toggled = empty.apply(empty.tr.setStoredMarks([schema.marks.code.create()]));
  assert.equal(stopCodeMarksAfterSplit(empty, toggled), null);
});
