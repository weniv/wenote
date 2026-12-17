// CRLF 원고의 표에서 칸 하나를 고치면 고친 행의 줄 끝만 \n이 되던 것, 행 끝 공백이 사라지던 것
// (위니버시티 교재 원고 1,616개 왕복 시험에서 찾음: 표 55/738건)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

/** 표 row행 첫 칸 글 가운데에 Q를 넣고 저장한다 */
const editCell = (source, row, book = true) => {
  const manager = getMarkdownManager({ book });
  const result = markdownToEditorDoc(source, manager);
  const doc = getSchema(createEditorExtensions({ book })).nodeFromJSON(result.doc).toJSON();
  const baseline = rekeyBaseline(result.baseline, doc);
  const table = doc.content.find((node) => node.type === "table");
  const paragraph = table.content[row].content[0].content[0];
  const text = paragraph.content.find((node) => node.type === "text" && node.text.length > 1) || paragraph.content[0];
  const middle = Math.floor(text.text.length / 2);
  text.text = `${text.text.slice(0, middle)}Q${text.text.slice(middle)}`;
  return editorDocToMarkdown(doc, manager, baseline);
};

test("CRLF 표: 제목 행·본문 행·마지막 행을 고쳐도 모든 줄 끝이 \\r\\n 그대로", () => {
  const source = "앞\r\n\r\n| 도구 | 데이터 분석 기능 | 장점 |\r\n|------|------|------|\r\n| **가나** | 나 | 다 |\r\n| 라마 | 마 | 바 |\r\n\r\n뒤\r\n";
  for (const row of [0, 1, 2]) {
    const saved = editCell(source, row);
    assert.equal(saved.replace("Q", ""), source, `row ${row}: ${JSON.stringify(saved)}`);
  }
  // 문서 끝의 표 (마지막 행 뒤 줄바꿈이 파일 끝)
  const last = "| 가나 | 다 |\r\n|---|---|\r\n| 라마 | 바 |\r\n";
  assert.equal(editCell(last, 1).replace("Q", ""), last);
  assert.equal(editCell(last, 0).replace("Q", ""), last);
});

test("행 끝 공백·줄 머리 공백이 있는 행을 고쳐도 그 공백은 그대로", () => {
  const source = "| 블로그 상세 페이지 | 태그 페이지 | \n|---|---|\n| a | b |\n";
  assert.equal(editCell(source, 0).replace("Q", ""), source);
  const indented = "  | 가나다 | 라 |\n  |---|---|\n  | 마바사 | 아 |\n";
  assert.equal(editCell(indented, 1, false).replace("Q", ""), indented);
});
