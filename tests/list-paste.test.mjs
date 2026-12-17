// 목록 항목에 서식 없는 여러 줄 글을 붙이면 줄마다 항목 하나 (markdownClipboard.js listPasteLines·pasteLinesIntoList)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { listPasteLines, pasteLinesIntoList } from "../editor/lib/markdownClipboard.js";

const schema = getSchema(createEditorExtensions({}));
const manager = getMarkdownManager({ book: false });
const clipboard = (text, html = "") => ({
  types: html ? ["text/plain", "text/html"] : ["text/plain"],
  getData: (type) => (type === "text/html" ? html : type === "text/plain" ? text : ""),
});
/** marker 글 끝에 커서를 둔 상태 */
const stateAtEnd = (source, marker) => {
  const doc = schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc);
  let at = null;
  doc.descendants((node, pos) => {
    if (at === null && node.isText && node.text.includes(marker)) at = pos + node.text.indexOf(marker) + marker.length;
  });
  return EditorState.create({ doc, selection: TextSelection.create(doc, at) });
};
const save = (state) => editorDocToMarkdown(state.doc.toJSON(), manager).trim();

test("글머리·번호·할 일 목록 항목에 붙인 여러 줄은 줄마다 항목이 된다 (빈 줄은 건너뛰고 • 같은 글머리 글자는 뗀다)", () => {
  const bullet = stateAtEnd("- 과일: \n- 끝\n", "과일: ");
  const lines = listPasteLines(clipboard("• 사과\n\n• 배\r\n• 감\n"), bullet);
  assert.deepEqual(lines, { lines: ["사과", "배", "감"], itemType: "listItem" });
  assert.equal(save(bullet.apply(pasteLinesIntoList(bullet, lines))), "- 과일: 사과\n- 배\n- 감\n- 끝");

  const ordered = stateAtEnd("1. 첫\n", "첫");
  assert.equal(save(ordered.apply(pasteLinesIntoList(ordered, listPasteLines(clipboard("째\n둘째\n셋째"), ordered)))), "1. 첫째\n2. 둘째\n3. 셋째");

  const task = stateAtEnd("- [x] 끝낸 일\n", "끝낸 일");
  const next = task.apply(pasteLinesIntoList(task, listPasteLines(clipboard("\n새 일 하나\n새 일 둘"), task)));
  // 나눠 만든 할 일은 체크하지 않은 채로
  assert.equal(save(next), "- [x] 끝낸 일새 일 하나\n- [ ] 새 일 둘");
});

test("한 줄 글, 서식 있는 글(HTML), 목록 밖·코드 블록 안에서는 기본 붙여넣기", () => {
  const bullet = stateAtEnd("- 항목\n\n문단\n", "항목");
  assert.equal(listPasteLines(clipboard("한 줄"), bullet), null);
  assert.equal(listPasteLines(clipboard("가\n나", "<p>가</p><p>나</p>"), bullet), null);
  assert.equal(listPasteLines(clipboard("가\n나"), stateAtEnd("- 항목\n\n문단\n", "문단")), null);
  assert.equal(listPasteLines(clipboard("가\n나"), stateAtEnd("```\ncode\n```\n", "code")), null);
});
