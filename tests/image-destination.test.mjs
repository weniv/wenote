// 그림 마크다운 쓰기: 빈칸·<>·짝 안 맞는 괄호가 든 주소도 다시 읽으면 같은 그림이어야 한다
import assert from "node:assert/strict";
import test from "node:test";
import { getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";

const image = (attrs) => ({ type: "doc", content: [{ type: "image", attrs: { alt: null, title: null, ...attrs } }] });
const inline = (attrs) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "앞 " }, { type: "inlineImage", attrs: { alt: null, title: null, ...attrs } }] }] });
const reopen = (markdown, manager) => markdownToEditorDoc(`${markdown}\n`, manager);
const imageOf = (doc) => (doc.content[0].type === "image" ? doc.content[0] : doc.content[0].content?.find((node) => node.type === "inlineImage"));

for (const book of [false, true]) {
  const manager = getMarkdownManager({ book });
  test(`${book ? "교재" : "일반"}: 빈칸·<>·짝 안 맞는 괄호가 든 주소는 <…>로 감싸 다시 읽어도 같은 그림`, () => {
    for (const src of ["images/a b.png", "images/<x>.png", "images/a(1.png", "images/a)b.png"]) {
      for (const make of [image, inline]) {
        const markdown = manager.serialize(make({ src, alt: "그림" }));
        const again = reopen(markdown, manager);
        assert.equal(again.rawCount, 0, markdown);
        assert.equal(imageOf(again.doc)?.attrs.src, src, markdown);
      }
    }
    // 보통 주소는 그대로
    assert.equal(manager.serialize(image({ src: "images/a.png", alt: "그림" })), "![그림](images/a.png)");
    assert.equal(manager.serialize(image({ src: "images/a(1).png", alt: "그림" })), "![그림](images/a(1).png)");
  });

  test(`${book ? "교재" : "일반"}: 크기를 정했다가 원래 크기로 돌린 그림(주소에 빈칸)도 그림으로 남는다`, () => {
    const markdown = manager.serialize(image({ src: "my images/a b.png", alt: "그림", width: null }));
    assert.equal(imageOf(reopen(markdown, manager).doc)?.attrs.src, "my images/a b.png", markdown);
  });
}
