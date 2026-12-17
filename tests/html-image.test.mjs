// HTML 그림 줄(<img src … width="300" />): 원문 블록이 아니라 그림으로 열고, 고치지 않으면 원래 줄 그대로 쓴다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { formatHtmlImage, parseHtmlImage } from "../editor/lib/imageSize.js";

const schema = getSchema(createEditorExtensions({}));
const GITHUB = '<img width="404" alt="스크린샷 2023-08-17 오후 3 13 50" src="https://github.com/weniv/a/assets/1/85cc?x=1&y=2">';
const BOOK = '<img src="/images/intro/weniv-logo.svg" alt="위니브 로고" width="284" />';

test("src·alt·title·width·height(px)만 있는 한 줄을 읽는다 (속성 순서·끝의 / 상관없이)", () => {
  assert.deepEqual(parseHtmlImage(BOOK), { src: "/images/intro/weniv-logo.svg", alt: "위니브 로고", title: null, pixelWidth: 284, pixelHeight: null });
  assert.equal(parseHtmlImage(GITHUB).pixelWidth, 404);
  assert.equal(parseHtmlImage('<img src="a.png">').pixelWidth, null);
  // 다른 속성·% 폭·px 단위·같은 속성 두 번·문자 참조·src 없음은 읽지 않는다 (원문 블록)
  for (const html of [
    '<img src="a.png" class="logo">',
    '<img src="a.png" width="50%">',
    '<img src="a.png" width="300px">',
    '<img src="a.png" alt="a" alt="b">',
    '<img src="a.png" alt="it&#39;s">',
    '<img alt="a" width="30">',
    "<img src='a.png'>",
  ]) {
    assert.equal(parseHtmlImage(html), null, html);
  }
});

for (const book of [false, true]) {
  const manager = getMarkdownManager({ book });
  test(`${book ? "교재" : "일반"}: HTML 그림 줄은 그림으로 열리고 고치지 않으면 한 글자도 바뀌지 않는다`, () => {
    const source = `앞 문단\n\n${GITHUB}\n\n${BOOK}\n\n뒤 문단\n`;
    const result = markdownToEditorDoc(source, manager);
    assert.equal(result.rawCount, 0);
    const images = result.doc.content.filter((node) => node.type === "image");
    assert.equal(images.length, 2);
    assert.equal(images[1].attrs.pixelWidth, 284);
    const doc = schema.nodeFromJSON(result.doc).toJSON();
    const baseline = rekeyBaseline(result.baseline, doc);
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
    // 기준 없이 새로 써도 같은 줄이 나온다
    assert.equal(manager.serialize(result.doc), source.trim());
  });
}

test("설명·캡션을 고치면 그 속성만 바뀌고, %로 정하면 크기 있는 그림 줄, 원래 크기는 width를 뺀다", () => {
  const manager = getMarkdownManager({ book: false });
  const source = `앞 문단\n\n${BOOK}\n\n뒤 문단\n`;
  const result = markdownToEditorDoc(source, manager);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  const baseline = rekeyBaseline(result.baseline, doc);
  const image = doc.content[1];
  image.attrs = { ...image.attrs, alt: "새 로고", title: "그림 1" };
  assert.equal(
    editorDocToMarkdown(doc, manager, baseline),
    '앞 문단\n\n<img src="/images/intro/weniv-logo.svg" alt="새 로고" width="284" title="그림 1" />\n\n뒤 문단\n'
  );
  image.attrs = { ...image.attrs, pixelWidth: null };
  assert.match(editorDocToMarkdown(doc, manager, baseline), /<img src="\/images\/intro\/weniv-logo.svg" alt="새 로고" title="그림 1" \/>/);
  image.attrs = { ...image.attrs, width: 50 };
  assert.match(editorDocToMarkdown(doc, manager, baseline), /<img src="\/images\/intro\/weniv-logo.svg" alt="새 로고" title="그림 1" width="50%">/);
});

test("바꾸지 않은 값은 원래 글자(이스케이프·& 그대로)를 지킨다", () => {
  const attrs = parseHtmlImage(GITHUB);
  assert.equal(formatHtmlImage(GITHUB, attrs), GITHUB);
  assert.equal(
    formatHtmlImage(GITHUB, { ...attrs, alt: '"따옴표" 설명' }),
    '<img width="404" alt="&quot;따옴표&quot; 설명" src="https://github.com/weniv/a/assets/1/85cc?x=1&y=2">'
  );
});

test("편집 화면은 px 폭으로 그린다", () => {
  const node = schema.nodes.image.create({ src: "a.png", pixelWidth: 300, html: '<img src="a.png" width="300" />' });
  const spec = schema.nodes.image.spec.toDOM(node);
  assert.equal(spec[0], "img");
  assert.equal(spec[1].style, "width: 300px");
  assert.equal(spec[1].html, undefined);
});
