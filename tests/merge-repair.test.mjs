// 블록을 지워 이웃 블록끼리 붙어 뜻이 바뀌면(들여쓴 코드 두 개가 하나로 합쳐짐 등) 문서 전체가 아니라 그 블록만 다시 쓴다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, isSameMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const manager = getMarkdownManager({ book: false });
const schema = getSchema(createEditorExtensions({}));

test("사이 문단을 지워 들여쓴 코드 두 개가 붙어도 다른 블록의 표기(밑줄 제목·괄호·& 등)는 그대로", () => {
  const source =
    "Tests\n=====\n\n[서식1] 9.1~9.30 & 기타\n\n    >>> import test\n    >>> test.run()\n\n사이 문단\n\n    >>> second()\n\n끝 문단 [괄호] & 그대로\n";
  const result = markdownToEditorDoc(source, manager);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  const baseline = rekeyBaseline(result.baseline, doc);
  const index = doc.content.findIndex((node) => node.type === "paragraph" && node.content?.[0]?.text === "사이 문단");
  doc.content.splice(index, 1);
  const saved = editorDocToMarkdown(doc, manager, baseline);
  // 편집 화면처럼 코드 블록 두 개로 읽힌다
  assert.ok(isSameMarkdown(saved, manager.serialize(doc)));
  // 처음 두 블록과 마지막 문단은 원래 표기 그대로
  assert.ok(saved.startsWith("Tests\n=====\n\n[서식1] 9.1~9.30 & 기타\n\n"), saved);
  assert.ok(saved.endsWith("\n\n끝 문단 [괄호] & 그대로\n"), saved);
  // 붙을 뻔한 코드 하나만 변환기 표기(```)로 바뀐다
  assert.equal((saved.match(/```/g) || []).length, 2, saved);
});
