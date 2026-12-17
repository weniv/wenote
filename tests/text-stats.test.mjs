// 상태 표시줄 글자 수(textStats.js): 보이는 글자만, 줄바꿈 제외, 공백 포함·제외
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { countText, docText, markdownText } from "../editor/lib/textStats.js";

test("마크다운 기호와 줄바꿈은 세지 않고 띄어쓰기는 센다", () => {
  const markdown = "# 제목\n\n**굵은** 글 `코드`\n\n- 하나\n- 둘\n";
  assert.deepEqual(countText(markdownText(markdown)), { chars: 12, noSpace: 10 });
});

test("편집기 문서로 세도 마크다운으로 센 것과 같다", () => {
  const schema = getSchema(createEditorExtensions({}));
  const manager = getMarkdownManager({ book: false });
  const markdown = "## 회의록\n\n오늘 **결정한** 일:\n\n1. 데모 준비\n2. [링크](https://a.kr) 정리\n\n| 가 | 나 |\n| --- | --- |\n| 1 | 2 |\n";
  const doc = schema.nodeFromJSON(markdownToEditorDoc(markdown, manager).doc);
  assert.deepEqual(countText(docText(doc)), countText(markdownText(markdown)));
});

test("이모지·한자도 한 자로 센다", () => {
  assert.equal(countText("가😀漢").chars, 3);
});
