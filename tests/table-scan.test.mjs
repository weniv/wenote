// 표가 없는 문서는 표 맞추기 플러그인이 훑지 않는다 (2026-11-11 tableWidths.js docHasTable)
import assert from "node:assert/strict";
import test from "node:test";
import { Editor, getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { docHasTable } from "../editor/lib/tableWidths.js";

const schema = getSchema(createEditorExtensions({}));
const docOf = (markdown) => schema.nodeFromJSON(markdownToEditorDoc(markdown, getMarkdownManager({})).doc);
const TABLE = "| 이름 | 값 |\n| --- | --- |\n| 가 | 1 |";

test("표가 있는지: 없음·맨 위·인용 안·목록 안, 글자를 친 뒤·표를 지운 뒤", () => {
  assert.equal(docHasTable(docOf("# 제목\n\n문단\n\n- 목록\n  - 하위\n\n> 인용\n")), false);
  assert.equal(docHasTable(docOf(`문단\n\n${TABLE}\n`)), true);
  assert.equal(docHasTable(docOf(`> 인용\n>\n> ${TABLE.replaceAll("\n", "\n> ")}\n`)), true);
  const listed = docOf(`- 항목\n\n  ${TABLE.replaceAll("\n", "\n  ")}\n`);
  assert.equal(docHasTable(listed), true);
  // 같은 문서를 거듭 물어도 같은 답 (블록마다 기억)
  assert.equal(docHasTable(listed), true);

  let state = EditorState.create({ schema, doc: docOf(`첫 문단\n\n${TABLE}\n\n끝 문단\n`) });
  state = state.apply(state.tr.setSelection(TextSelection.atStart(state.doc)).insertText("가"));
  assert.equal(docHasTable(state.doc), true);
  let tablePos = -1;
  state.doc.forEach((node, offset) => {
    if (node.type.name === "table") tablePos = offset;
  });
  state = state.apply(state.tr.delete(tablePos, tablePos + state.doc.nodeAt(tablePos).nodeSize));
  assert.equal(docHasTable(state.doc), false);
});

test("실제 플러그인: 표가 있으면 첫 행을 제목 칸으로 맞추고, 표가 없는 문서에 표를 붙이면 그 표도 맞춘다", () => {
  const editor = new Editor({ element: null, extensions: createEditorExtensions({}), content: docOf("문단 하나\n").toJSON() });
  const { schema: real } = editor;
  let state = EditorState.create({ doc: editor.state.doc, plugins: editor.extensionManager.plugins });
  assert.equal(docHasTable(state.doc), false);
  // 글자만 치면 아무것도 덧붙이지 않는다
  const typed = state.applyTransaction(state.tr.setSelection(TextSelection.atEnd(state.doc)).insertText("가"));
  assert.equal(typed.transactions.length, 1);
  state = typed.state;
  // 첫 행이 보통 칸인 표를 넣으면(붙여넣기로 어긋난 것) 표 맞추기가 제목 칸으로 바꾼다
  const cell = (type, text) => real.nodes[type].create(null, real.nodes.paragraph.create(null, real.text(text)));
  const row = (type, ...texts) => real.nodes.tableRow.create(null, texts.map((text) => cell(type, text)));
  const table = real.nodes.table.create(null, [row("tableCell", "이름", "값"), row("tableCell", "가", "1")]);
  const result = state.applyTransaction(state.tr.insert(state.doc.content.size, table));
  let found = null;
  result.state.doc.forEach((node) => {
    if (node.type.name === "table") found = node;
  });
  assert.ok(found);
  assert.deepEqual(
    [found.child(0).child(0).type.name, found.child(0).child(1).type.name, found.child(1).child(0).type.name],
    ["tableHeader", "tableHeader", "tableCell"]
  );
  editor.destroy();
});
