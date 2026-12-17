// 그림 마크다운 쓰기: 대체 글이 \로 끝나도("경로 C:\") 그림 문법이 깨지지 않아야 한다
import assert from "node:assert/strict";
import test from "node:test";
import { getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";

const image = (attrs) => ({ type: "doc", content: [{ type: "image", attrs: { alt: null, title: null, ...attrs } }] });

for (const book of [false, true]) {
  const manager = getMarkdownManager({ book });
  test(`${book ? "교재" : "일반"}: \\로 끝나는 대체 글도 그림으로 다시 읽힌다`, () => {
    for (const alt of ["경로 C:\\", "끝\\\\\\"]) {
      const markdown = manager.serialize(image({ src: "images/a.png", alt }));
      const again = markdownToEditorDoc(`${markdown}\n`, manager);
      assert.equal(again.rawCount, 0, markdown);
      assert.equal(again.doc.content[0].type, "image", markdown);
      assert.equal(again.doc.content[0].attrs.src, "images/a.png", markdown);
    }
    // 짝수 개(이미 막힌 \)는 그대로
    assert.equal(manager.serialize(image({ src: "a.png", alt: "끝\\\\" })), "![끝\\\\](a.png)");
  });
}
