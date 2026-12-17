// 굵게가 바깥인 굵은 기울임(**_글_**): 기울임이 바깥인 것(***글***)과 화면이 같으니 원문 블록이 아니라 문단으로 연다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, isSameMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const schema = getSchema(createEditorExtensions({}));

test("**_글_**·_**글**_·***글***은 같은 뜻으로 본다 (굵게 안의 일부 기울임은 다르다)", () => {
  assert.ok(isSameMarkdown("**_글_**", "***글***"));
  assert.ok(isSameMarkdown("_**글**_", "***글***"));
  assert.ok(!isSameMarkdown("**굵게 _기울임_**", "***굵게 기울임***"));
  assert.ok(!isSameMarkdown("**_글_**", "**글**"));
});

test("링크·취소선을 감싼 굵게(**[링크](주소)**, ~~**글**~~)도 차례만 다르면 같은 뜻 (주소가 다르면 다르다)", () => {
  assert.ok(isSameMarkdown("**[책](/a)**", "[**책**](/a)"));
  assert.ok(isSameMarkdown("~~**글**~~", "**~~글~~**"));
  assert.ok(isSameMarkdown("*~~[링크](b)~~*", "[~~*링크*~~](b)"));
  assert.ok(!isSameMarkdown("**[책](/a)**", "[**책**](/b)"));
  assert.ok(!isSameMarkdown("**[책](/a) 뒤**", "[**책**](/a) **뒤**"));
});

for (const book of [false, true]) {
  const manager = getMarkdownManager({ book });
  test(`${book ? "교재" : "일반"}: 굵은 링크·굵은 취소선이 든 문단·표를 편집할 수 있다`, () => {
    for (const source of ["위니북스의 **[바이브 코딩 에센셜](/essentials-vibecoding)** 책\n", "| a | b |\n| - | - |\n| ~~**Playground**~~ | ~~빠른~~ |\n"]) {
      const result = markdownToEditorDoc(source, manager);
      assert.equal(result.rawCount, 0, source);
      const doc = schema.nodeFromJSON(result.doc).toJSON();
      assert.equal(editorDocToMarkdown(doc, manager, rekeyBaseline(result.baseline, doc)), source);
    }
  });

  test(`${book ? "교재" : "일반"}: **_글_**이 든 인용은 편집할 수 있고, 고치지 않은 블록은 그대로다`, () => {
    const source = "> **_FastAPI is a modern web framework._**\n>\n> FastAPI는 현대적인 웹 프레임워크입니다.\n\n다음 문단\n";
    const result = markdownToEditorDoc(source, manager);
    assert.equal(result.rawCount, 0);
    const doc = schema.nodeFromJSON(result.doc).toJSON();
    const baseline = rekeyBaseline(result.baseline, doc);
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
    doc.content[1].content[0].text = "다음 문단 고침";
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source.replace("다음 문단\n", "다음 문단 고침\n"));
    // 인용 안을 고쳐도 뜻(굵은 기울임)은 그대로다
    const quote = doc.content[0].content[1].content[0];
    quote.text = quote.text.replace("현대적인", "빠른");
    const edited = editorDocToMarkdown(doc, manager, baseline);
    assert.ok(isSameMarkdown(edited, source.replace("현대적인", "빠른").replace("다음 문단\n", "다음 문단 고침\n")), edited);
  });
}
