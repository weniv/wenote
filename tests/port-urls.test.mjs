// 포트·IP가 든 주소(http://127.0.0.1:8000, http://localhost:3000)가 있는 문단·목록·표를 원문 블록이 아니라 편집할 수 있게 연다
// ([주소](주소)로 쓰면 링크 글의 ":8000"이 텍스트 지시문으로 읽혀 뜻이 달라 보이던 것)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, isSameMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const load = (source, book) => {
  const manager = getMarkdownManager({ book });
  const result = markdownToEditorDoc(source, manager);
  const doc = getSchema(createEditorExtensions({ book })).nodeFromJSON(result.doc).toJSON();
  return { ...result, doc, manager, baseline: rekeyBaseline(result.baseline, doc) };
};

test("이름만 있는 텍스트 지시문(:8000)은 글자와 같은 뜻으로 본다", () => {
  assert.ok(isSameMarkdown("http://127.0.0.1:8000", "[http://127.0.0.1:8000](http://127.0.0.1:8000)"));
  assert.ok(isSameMarkdown("16:9 비율", "16:9 비율"));
  // 이름표·속성이 있는 지시문은 다르다
  assert.ok(!isSameMarkdown(":abbr[HTML]{title=x}", ":abbr"));
});

test("포트·IP 주소가 든 문단·목록·표를 열고, 고치지 않으면 그대로, 고쳐도 맨 주소 표기를 지킨다", () => {
  const source =
    "# 실행\n\n실행 후 http://127.0.0.1:8000 에 접속하세요.\n\n- 주소: http://localhost:3000/admin/\n- 계정: admin\n\n| 할 일 | 주소 |\n|---|---|\n| 관리 | http://localhost:8080/a |\n";
  for (const book of [false, true]) {
    const { doc, rawCount, manager, baseline } = load(source, book);
    assert.equal(rawCount, 0, `book=${book}`);
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
    doc.content[1].content.at(-1).text += " 끝";
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source.replace("접속하세요.", "접속하세요. 끝"));
  }
});
