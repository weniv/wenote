// 원문 블록이 HTML 주석 하나뿐이면 주석 글을 옅게 보여 준다 (RawMarkdownView, markdownBlocks.js htmlCommentText)
import assert from "node:assert/strict";
import test from "node:test";
import { getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { htmlCommentText, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";

test("주석 하나뿐인 원문 블록에서 주석 글을 꺼내고, 주석이 아니거나 여러 개면 null", () => {
  assert.equal(htmlCommentText("<!-- 캡처: 돌담 커피 첫 화면 -->"), "캡처: 돌담 커피 첫 화면");
  assert.equal(htmlCommentText("<!--\n여러 줄\n주석\n-->\n"), "여러 줄\n주석");
  assert.equal(htmlCommentText("<!---->"), "");
  assert.equal(htmlCommentText("<!-- a --> 글 <!-- b -->"), null);
  assert.equal(htmlCommentText("<details>열기</details>"), null);
  assert.equal(htmlCommentText(null), null);
});

test("문서의 주석 줄은 원문 블록(HTML)으로 지키고, 그 원문이 주석으로 읽힌다", () => {
  const { doc } = markdownToEditorDoc("# 제목\n\n<!-- 캡처: 첫 화면 -->\n\n본문\n", getMarkdownManager({ book: true }));
  const raw = doc.content.find((node) => node.type === "rawMarkdown");
  assert.equal(htmlCommentText(raw.attrs.source), "캡처: 첫 화면");
});
