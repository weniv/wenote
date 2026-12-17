// 편집 보기 ↔ 원문 보기를 오갈 때 커서 자리 잇기 (viewPosition.js)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { markdownToLoadedDoc } from "../editor/lib/markdownBlocks.js";
import { markdownOffsetForPosition, positionForMarkdownOffset } from "../editor/lib/viewPosition.js";

const schema = getSchema(createEditorExtensions({}));
const manager = getMarkdownManager({});
const lines = ["# 긴 문서", ""];
for (let i = 1; i <= 60; i += 1) lines.push(i % 7 === 0 ? `- 목록 **${i}** 번째 항목` : `문단 ${i} 번째 줄입니다. 안녕하세요.`, "");
const MD = lines.join("\n");
const doc = schema.nodeFromJSON(markdownToLoadedDoc(MD, manager, schema).doc);

/** 문서에서 text가 끝나는 커서 위치 */
const posAfter = (text) => {
  let found = null;
  doc.descendants((node, pos) => {
    if (found !== null || !node.isText) return;
    const index = node.text.indexOf(text);
    if (index >= 0) found = pos + index + text.length;
  });
  return found;
};

test("편집 → 원문: 같은 글 조각이 여러 번 나와도 그 자리의 줄로 간다", () => {
  for (const target of ["문단 40 번째", "문단 3 번째 줄입", "문단 59 번째 줄입니다."]) {
    const offset = markdownOffsetForPosition(doc, posAfter(target), MD);
    assert.equal(MD.slice(offset - target.length, offset), target, target);
  }
  // 굵게 안
  const offset = markdownOffsetForPosition(doc, posAfter("49"), MD);
  assert.equal(MD.slice(offset - 2, offset), "49");
});

test("원문 → 편집: 줄 앞 기호·꾸밈 기호를 건너 같은 글 자리로 간다", () => {
  for (const target of ["문단 40 번째", "문단 1 번째 줄입니다.", "긴 문"]) {
    const offset = MD.indexOf(target) + target.length;
    const pos = positionForMarkdownOffset(doc, MD, offset);
    assert.equal(doc.textBetween(pos - target.length, pos), target, target);
  }
  // 목록 기호 바로 뒤(글 맨 앞)
  const at = MD.indexOf("- 목록 **14**") + 2;
  const pos = positionForMarkdownOffset(doc, MD, at);
  assert.equal(doc.textBetween(pos, pos + 5), "목록 14");
  // 굵게 표시 안쪽
  const bold = MD.indexOf("**21**") + 4;
  assert.equal(doc.textBetween(positionForMarkdownOffset(doc, MD, bold) - 2, positionForMarkdownOffset(doc, MD, bold)), "21");
});

test("오가도 자리가 그대로다", () => {
  const start = posAfter("문단 33 번째 줄");
  const back = positionForMarkdownOffset(doc, MD, markdownOffsetForPosition(doc, start, MD));
  assert.equal(back, start);
});
