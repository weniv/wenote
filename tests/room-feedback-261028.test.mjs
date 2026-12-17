// 10/28 위룸 회의 반영: 고른 블록 여러 개 옮기기(moveRows), 형광펜(<mark>), 줄 맨 앞 "| " 인용문
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { dropCandidates, rowsOf } from "../editor/lib/blockMove.js";
import { BlockSelection, moveRows, selectedRows } from "../editor/lib/blockSelection.js";
import { QUOTE_BAR_INPUT } from "../editor/lib/markdownInput.js";

const extensions = createEditorExtensions({});
const schema = getSchema(extensions);
const manager = getMarkdownManager({ book: false });
const plugins = BlockSelection.config.addProseMirrorPlugins.call({});
const stateOf = (source) => EditorState.create({ doc: schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc), plugins });
const save = (doc) => editorDocToMarkdown(doc.toJSON(), manager).trim();
const rowOf = (state, marker) => rowsOf(state.doc).find((row) => row.node.textContent.startsWith(marker)).pos;
/** marker 행 바로 위 틈의 '병렬' 자리 */
const siblingBefore = (state, marker, source) => {
  const below = rowOf(state, marker);
  const rows = rowsOf(state.doc).map((row) => row.pos);
  const above = rows[rows.indexOf(below) - 1] ?? null;
  return dropCandidates(state.doc, { above, below }, source).find((candidate) => candidate.pos === below);
};
const lastSibling = (state, marker, source) => {
  const above = rowOf(state, marker);
  return dropCandidates(state.doc, { above, below: null }, source).find((candidate) => candidate.kind === "sibling");
};

test("고른 문단 둘을 한꺼번에 위로 옮기면 순서를 지킨 채 함께 간다", () => {
  const state = stateOf("가\n\n나\n\n다\n\n라\n");
  const rows = [rowOf(state, "다"), rowOf(state, "라")];
  const next = state.apply(moveRows(state, rows, siblingBefore(state, "가", rows[0])));
  assert.equal(save(next.doc), "다\n\n라\n\n가\n\n나");
  // 옮긴 블록은 계속 골라져 있다
  assert.equal(selectedRows(next).length, 2);
});

test("목록 항목과 문단을 함께 목록 끝으로 옮기면 모두 그 목록의 항목이 된다", () => {
  const state = stateOf("- 하나\n- 둘\n\n가\n\n나\n");
  const rows = [rowOf(state, "가"), rowOf(state, "나")];
  const next = state.apply(moveRows(state, rows, lastSibling(state, "둘", rows[0])));
  assert.equal(save(next.doc), "- 하나\n- 둘\n- 가\n- 나");
});

test("고른 블록 안으로는 옮기지 않는다", () => {
  const state = stateOf("- 위\n  - 아래\n- 다음\n");
  const rows = [rowOf(state, "위"), rowOf(state, "다음")];
  const inside = { pos: rowOf(state, "아래"), kind: "sibling", parentType: "bulletList", noop: false };
  assert.equal(moveRows(state, rows, inside), null);
});

const load = (source) => {
  const result = markdownToEditorDoc(source, manager);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  return { doc, rawCount: result.rawCount, baseline: rekeyBaseline(result.baseline, doc) };
};

test("형광펜 <mark>를 서식으로 읽고 같은 태그로 쓴다", () => {
  const source = "회의는 <mark>10월 22일(목) 저녁</mark> 8시\n";
  const { doc, rawCount, baseline } = load(source);
  assert.equal(rawCount, 0);
  assert.ok(doc.content[0].content.some((node) => node.text === "10월 22일(목) 저녁" && node.marks?.[0]?.type === "highlight"));
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
  doc.content[0].content = [{ type: "text", text: "새 " }, { type: "text", text: "형광펜", marks: [{ type: "highlight" }] }];
  assert.equal(editorDocToMarkdown(doc, manager, baseline).trim(), "새 <mark>형광펜</mark>");
});

test("줄 맨 앞 '| '만 인용문 규칙에 걸린다", () => {
  assert.ok(QUOTE_BAR_INPUT.test("| "));
  assert.ok(QUOTE_BAR_INPUT.test("  | "));
  assert.ok(!QUOTE_BAR_INPUT.test("a | "));
  assert.ok(!QUOTE_BAR_INPUT.test("|"));
});
