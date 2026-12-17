// 다른 프로그램에서 붙여 넣기 다듬기 (editor/lib/pasteHtml.js, 2026-11-10)
// HTML을 고치는 부분(워드 목록·체크 상자 목록)은 브라우저 DOM이 있어야 해서 scripts/editor-smoke.mjs 16)에서 본다.
// 여기서는 브라우저 없이 되는 것: 편집기 안 복사 알아보기, DOM이 없을 때 그대로 두기, 줄바꿈만 든 문단 → 빈 문단.
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { Slice } from "@tiptap/pm/model";
import { createEditorExtensions } from "../editor/lib/editorExtensions.js";
import { cleanPastedHtml, isEditorClipboardHtml, pastedBlankLines } from "../editor/lib/pasteHtml.js";

const schema = getSchema(createEditorExtensions({}));
const node = (json) => schema.nodeFromJSON(json);
const sliceOf = (content, openStart = 0, openEnd = 0) => new Slice(schema.nodeFromJSON({ type: "doc", content }).content, openStart, openEnd);
const text = (value) => ({ type: "text", text: value });
const br = { type: "hardBreak" };
const para = (...content) => ({ type: "paragraph", ...(content.length ? { content } : {}) });
const types = (slice) => {
  const list = [];
  slice.content.forEach((child) => list.push(child.type.name === "paragraph" ? `p(${child.textContent || child.childCount})` : child.type.name));
  return list;
};

test("편집기 안에서 복사한 HTML(data-pm-slice)을 알아본다", () => {
  assert.equal(isEditorClipboardHtml('<meta charset="utf-8"><p data-pm-slice="1 1 []">글</p>'), true);
  assert.equal(isEditorClipboardHtml('<b id="docs-internal-guid-1"><p>글</p></b>'), false);
  assert.equal(isEditorClipboardHtml(null), false);
});

test("고칠 것이 없거나 DOM이 없으면 받은 HTML 그대로", () => {
  const html = '<p class=MsoNormal style="mso-list:l0 level1 lfo1">글</p>';
  // node에는 document가 없다 (서버·시험): 그대로 둔다
  assert.equal(cleanPastedHtml(html, undefined), html);
  assert.equal(cleanPastedHtml("<p>그냥 글</p>", { implementation: {} }), "<p>그냥 글</p>");
  // 편집기 안에서 복사한 것은 워드 모양이 들어 있어도 건드리지 않는다
  const inside = '<p data-pm-slice="0 0 []" style="mso-list:l0 level1 lfo1">글</p>';
  assert.equal(cleanPastedHtml(inside, { implementation: { createHTMLDocument: () => assert.fail("읽지 않는다") } }), inside);
  // 표 조각(<tr>로 시작)은 ProseMirror가 표로 감싸 읽으므로 건드리지 않는다
  const row = '<tr><td><input type="checkbox" checked> 칸</td></tr>';
  assert.equal(cleanPastedHtml(row, { implementation: { createHTMLDocument: () => assert.fail("읽지 않는다") } }), row);
});

test("블록 사이 줄바꿈만 든 문단(구글 문서의 빈 줄)은 그 수만큼 빈 문단", () => {
  const slice = sliceOf([para(text("첫")), para(br), para(text("둘")), para(br, br), para(text("끝"))]);
  assert.deepEqual(types(pastedBlankLines(slice, schema)), ["p(첫)", "p(0)", "p(둘)", "p(0)", "p(0)", "p(끝)"]);
});

test("글과 함께 든 줄바꿈·표 칸 안·줄바꿈만 붙여 넣기는 그대로", () => {
  const withText = sliceOf([para(text("첫"), br, text("이어진 줄")), para(text("둘"))]);
  assert.equal(pastedBlankLines(withText, schema), withText);
  const only = sliceOf([para(br)], 1, 1);
  assert.equal(pastedBlankLines(only, schema), only);
  const table = sliceOf([
    {
      type: "table",
      content: [{ type: "tableRow", content: [{ type: "tableCell", content: [para(br)] }, { type: "tableCell", content: [para(text("칸"))] }] }],
    },
    para(text("뒤")),
  ]);
  assert.equal(pastedBlankLines(table, schema), table);
});

test("목록 항목·인용 안의 줄바꿈만 든 문단도 빈 문단, 열린 끝은 그대로 열려 있다", () => {
  const slice = sliceOf(
    [
      para(text("앞")),
      { type: "bulletList", content: [{ type: "listItem", content: [para(text("항목")), para(br)] }] },
      { type: "blockquote", content: [para(br), para(text("인용"))] },
      para(br),
    ],
    1,
    1
  );
  const result = pastedBlankLines(slice, schema);
  assert.notEqual(result, slice);
  assert.equal(result.openStart, 1);
  assert.equal(result.openEnd, 1);
  const json = result.content.toJSON();
  assert.deepEqual(json[1].content[0].content[1], { type: "paragraph" });
  assert.deepEqual(json[2].content[0], { type: "paragraph" });
  assert.deepEqual(json.at(-1), { type: "paragraph" });
  // 문서에 그대로 넣을 수 있는 모양이다
  node({ type: "doc", content: json }).check();
});
