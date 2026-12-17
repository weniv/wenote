// 코드 사이 물결("`<h1>`~`<h6>`"): 뒤 코드를 글자로 읽지 않고 코드 ~ 코드로 연다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, isSameMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const schema = getSchema(createEditorExtensions({}));

for (const book of [false, true]) {
  const manager = getMarkdownManager({ book });
  test(`${book ? "교재" : "일반"}: 코드 ~ 코드는 코드 둘과 물결 하나다`, () => {
    const parsed = manager.parse("`<h1>`~`<h6>` 제목\n");
    const parts = parsed.content[0].content.map((node) => [node.text, node.marks?.[0]?.type ?? null]);
    assert.deepEqual(parts, [["<h1>", "code"], ["~", null], ["<h6>", "code"], [" 제목", null]]);
    // 취소선(~~…~~, 일반 편집기의 ~…~)과 숫자 범위(1~3)는 뜻 그대로 (교재는 ~…~가 글자: 아래 시험)
    for (const source of ["~~`취소`~~ 와 ~`홑`~\n", "1~3장\n", "`a`~ `b`\n"]) {
      const result = markdownToEditorDoc(source, manager);
      assert.equal(result.rawCount, 0, source);
      assert.ok(isSameMarkdown(manager.serialize(result.doc), source, manager), source);
    }
  });

  test(`${book ? "교재" : "일반"}: 코드 ~ 코드가 든 문단·표를 편집할 수 있고 고치지 않으면 그대로다`, () => {
    const source = "**대표적인 블록 요소:** `<div>`, `<h1>`~`<h6>`, `<nav>` 등\n\n| 태그 | 역할 |\n| --- | --- |\n| `<h1>`~`<h3>` | 제목 |\n\n끝\n";
    const result = markdownToEditorDoc(source, manager);
    assert.equal(result.rawCount, 0);
    const doc = schema.nodeFromJSON(result.doc).toJSON();
    const baseline = rekeyBaseline(result.baseline, doc);
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
    doc.content.at(-1).content[0].text = "끝 고침";
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source.replace("끝\n", "끝 고침\n"));
  });
}

// 홑 물결 범위("1~3시간, 5~6명"): 교재·위룸 편집기는 공개 화면(singleTilde: false)처럼 글자로, 일반 편집기는 GFM 그대로 취소선
const marksOf = (paragraph) => paragraph.content.map((node) => [node.text, (node.marks || []).map((mark) => mark.type).join()]);
for (const [name, options, lone] of [["일반", {}, false], ["교재", { book: true }, true], ["위룸", { directives: true }, true]]) {
  const manager = getMarkdownManager(options);
  const modeSchema = getSchema(createEditorExtensions(options));
  const load = (source) => {
    const result = markdownToEditorDoc(source, manager);
    const doc = modeSchema.nodeFromJSON(result.doc).toJSON();
    return { result, doc, baseline: rekeyBaseline(result.baseline, doc) };
  };

  test(`${name}: 홑 물결 범위는 ${lone ? "글자이고 고쳐도 그대로 저장된다" : "GFM처럼 취소선이다"}`, () => {
    const source = "수업은 1~3시간, 인원은 5~6명입니다.\n";
    const { result, doc, baseline } = load(source);
    assert.equal(result.rawCount, 0);
    const struck = marksOf(doc.content[0]).filter(([, marks]) => marks.includes("strike"));
    assert.deepEqual(struck, lone ? [] : [["3시간, 인원은 5", "strike"]]);
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
    if (lone) {
      doc.content[0].content[0].text = "오늘 " + doc.content[0].content[0].text;
      assert.equal(editorDocToMarkdown(doc, manager, baseline), "오늘 " + source);
    }
  });

  test(`${name}: ~~두 개~~는 언제나 취소선이고 코드 ~ 코드는 코드 둘이다`, () => {
    const { result, doc } = load("~~취소~~ 그리고 `<h1>`~`<h6>` 제목\n");
    assert.equal(result.rawCount, 0);
    const parts = marksOf(doc.content[0]);
    assert.deepEqual(parts[0], ["취소", "strike"]);
    assert.ok(parts.slice(1).every(([, marks]) => !marks.includes("strike")), JSON.stringify(parts));
    assert.deepEqual(parts.filter(([, marks]) => marks === "code").map(([text]) => text), ["<h1>", "<h6>"]);
  });
}
