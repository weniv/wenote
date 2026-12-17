// 그림 크기(imageSize.js): 본문 폭에 대한 %를 <img … width="N%"> 한 줄로 쓰고 읽는다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { formatSizedImage, normalizeImageWidth, parseSizedImage, percentOf } from "../editor/lib/imageSize.js";

const manager = getMarkdownManager({ book: false });
const schema = getSchema(createEditorExtensions({}));

const load = (source, book = false) => {
  const m = getMarkdownManager({ book });
  const result = markdownToEditorDoc(source, m);
  const doc = getSchema(createEditorExtensions({ book })).nodeFromJSON(result.doc).toJSON();
  return { ...result, doc, manager: m, baseline: rekeyBaseline(result.baseline, doc) };
};

test("폭 값: 10~100 사이 정수 %, % 값만 읽는다", () => {
  assert.equal(normalizeImageWidth("49.6"), 50);
  assert.equal(normalizeImageWidth(3), 10);
  assert.equal(normalizeImageWidth(250), 100);
  assert.equal(normalizeImageWidth(""), null);
  assert.equal(normalizeImageWidth(null), null);
  assert.equal(percentOf("50%"), 50);
  assert.equal(percentOf(" 33.3 % "), 33);
  assert.equal(percentOf("600"), null);
  assert.equal(percentOf("600px"), null);
});

test("그림 한 줄: wenote가 쓴 모양만 읽고, 따옴표·꺾쇠는 속성 안에서 바꿔 쓴다", () => {
  const line = formatSizedImage({ src: "images/a b.png", alt: '말 "따옴표" <꺾쇠> & 그림', title: "제목", width: 40 });
  assert.equal(line, '<img src="images/a b.png" alt="말 &quot;따옴표&quot; &lt;꺾쇠&gt; &amp; 그림" title="제목" width="40%">');
  assert.deepEqual(parseSizedImage(line), { src: "images/a b.png", alt: '말 "따옴표" <꺾쇠> & 그림', title: "제목", width: 40 });
  for (const other of [
    '<img src="a.png" alt="x" width="300">',
    '<img src="a.png" alt="x" width="50%" class="c">',
    '<img alt="x" src="a.png" width="50%">',
    '<img src="a.png" alt="x" width="5%">',
    '<img src="" alt="x" width="50%">',
    "<img src='a.png' alt='x' width='50%'>",
  ]) {
    assert.equal(parseSizedImage(other), null, other);
  }
});

test("크기 있는 그림 줄은 블록 그림으로 열고, 고치지 않으면 한 글자도 바뀌지 않는다", () => {
  for (const book of [false, true]) {
    const source = '# 제목\n\n<img src="images/그림.png" alt="설명" width="50%">\n\n<img src="b.png" alt="" title="t" width="100%">\n\n끝\n';
    const { doc, rawCount, manager: m, baseline } = load(source, book);
    assert.equal(rawCount, 0, `book=${book}`);
    assert.equal(doc.content[1].type, "image");
    assert.equal(doc.content[1].attrs.width, 50);
    assert.equal(editorDocToMarkdown(doc, m, baseline), source);
  }
});

test("폭을 정하면 그 그림만 HTML 한 줄로, 원래 크기로 돌리면 원래 그림 문법으로 쓴다", () => {
  const source = "앞 문단\n\n![설명](images/그림.png \"제목\")\n\n뒤 문단 *그대로*\n";
  const { doc, baseline } = load(source);
  const image = doc.content[1];
  assert.equal(image.attrs.width, null);
  image.attrs.width = 30;
  const sized = editorDocToMarkdown(doc, manager, baseline);
  assert.equal(sized, '앞 문단\n\n<img src="images/그림.png" alt="설명" title="제목" width="30%">\n\n뒤 문단 *그대로*\n');
  image.attrs.width = null;
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
  // 크기를 정한 문서를 다시 열어도 같은 폭
  const reopened = load(sized);
  assert.equal(reopened.doc.content[1].attrs.width, 30);
});

test("다른 속성이 든 HTML 그림은 원문 블록으로 지키고(px 폭 줄은 html-image 시험), 글자 사이 그림은 크기를 두지 않는다", () => {
  const raw = load('<img src="a.png" alt="x" width="320" class="logo">\n');
  assert.equal(raw.doc.content[0].type, "rawMarkdown");
  assert.equal(editorDocToMarkdown(raw.doc, manager, raw.baseline), '<img src="a.png" alt="x" width="320" class="logo">\n');
  assert.ok(!("width" in schema.nodes.inlineImage.spec.attrs));
});
