// 빈칸 글자(&nbsp;·전각 빈칸)만 든 문단·표를 새로 넣어도 고치지 않은 다른 블록은 한 글자도 바뀌지 않는다
// (한글·웹에서 붙여 넣은 빈 줄은 &nbsp; 문단이다. 전에는 문서 전체를 다시 써서 밑줄 제목이 # 제목으로,
//  [서식1]이 \[서식1\]로, &가 &amp;로 바뀌었다.)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const manager = getMarkdownManager({ book: false });
const schema = getSchema(createEditorExtensions({}));
const source = "제목\n===\n\n[서식1] 9.1~9.30 & 기타\n\n시작\n";
const text = (value) => ({ type: "paragraph", content: [{ type: "text", text: value }] });
const cell = (type, value) => ({ type, content: [text(value)] });
const table = {
  type: "table",
  content: [
    { type: "tableRow", content: [cell("tableHeader", "칸1"), cell("tableHeader", "칸2")] },
    { type: "tableRow", content: [cell("tableCell", "가"), cell("tableCell", "나")] },
  ],
};

const saveWith = (extra, at = null) => {
  const result = markdownToEditorDoc(source, manager);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  const baseline = rekeyBaseline(result.baseline, doc);
  if (at === null) doc.content.push(...extra);
  else doc.content.splice(at, 0, ...extra);
  return editorDocToMarkdown(schema.nodeFromJSON(doc).toJSON(), manager, baseline);
};

test("&nbsp;·전각 빈칸만 든 문단을 넣어도 다른 블록의 표기는 그대로", () => {
  for (const blank of ["\u00a0", "\u3000", "\u00a0\u00a0"]) {
    const saved = saveWith([text(blank), text("뒤")]);
    assert.ok(saved.startsWith("제목\n===\n\n[서식1] 9.1~9.30 & 기타\n\n시작\n\n"), JSON.stringify(saved));
    assert.ok(saved.endsWith("\n\n뒤\n"), JSON.stringify(saved));
  }
  // 문서 가운데에 넣어도
  const middle = saveWith([text("\u00a0")], 1);
  assert.equal(middle, "제목\n===\n\n\u00a0\n\n[서식1] 9.1~9.30 & 기타\n\n시작\n");
});

test("새로 넣은 표는 앞뒤에 빈 줄을 더 만들지 않는다 (문서 끝·가운데)", () => {
  assert.equal(saveWith([table]), `${source}\n| 칸1  | 칸2  |\n| --- | --- |\n| 가   | 나   |\n`);
  assert.equal(saveWith([table, text("뒤")]), `${source}\n| 칸1  | 칸2  |\n| --- | --- |\n| 가   | 나   |\n\n뒤\n`);
});

test("긴 문서(고친 곳 둘레만 견주는 경우)에서도 빈칸 문단 때문에 문서 전체를 다시 쓰지 않는다", () => {
  const long = `${Array.from({ length: 900 }, (_, i) => `${i}번째 [메모] 문단 & 9.1~9.30 입니다.`).join("\n\n")}\n`;
  assert.ok(long.length > 20000);
  const result = markdownToEditorDoc(long, manager);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  const baseline = rekeyBaseline(result.baseline, doc);
  doc.content.splice(200, 0, text("\u00a0"));
  const saved = editorDocToMarkdown(schema.nodeFromJSON(doc).toJSON(), manager, baseline);
  assert.equal(saved, long.replace("200번째", "\u00a0\n\n200번째"));
});
