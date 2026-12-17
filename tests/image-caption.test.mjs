// 그림 캡션(제목)과 대체 글: 편집 화면은 캡션을 <figure>로 그리고, 마크다운은 ![설명](주소 "캡션")으로 쓴다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const manager = getMarkdownManager({ book: false });
const schema = getSchema(createEditorExtensions({}));

test("캡션이 있는 그림은 figure·figcaption으로, 없으면 img 하나로 그린다", () => {
  const withCaption = schema.nodes.image.create({ src: "a.png", alt: "설명", title: "그림 1. 첫 화면" });
  const spec = schema.nodes.image.spec.toDOM(withCaption);
  assert.equal(spec[0], "figure");
  assert.equal(spec[2][0], "img");
  assert.deepEqual(spec[3], ["figcaption", {}, "그림 1. 첫 화면"]);
  assert.equal(schema.nodes.image.spec.toDOM(schema.nodes.image.create({ src: "a.png" }))[0], "img");
});

test("짝이 맞지 않는 설명의 [ ]·캡션의 \"는 이스케이프해 다시 열어도 같다 (짝 맞는 [ ]·마크다운이 든 설명은 그대로)", () => {
  const image = (alt, title = null) => ({ type: "doc", content: [{ type: "image", attrs: { src: "images/a.png", alt, title } }] });
  const markdown = manager.serialize(image("깃허브 [저장소", '새 "저장소" 화면'));
  assert.equal(markdown, '![깃허브 \\[저장소](images/a.png "새 \\"저장소\\" 화면")');
  const reopened = markdownToEditorDoc(`${markdown}\n`, manager);
  assert.equal(reopened.rawCount, 0);
  assert.equal(reopened.doc.content[0].attrs.title, '새 "저장소" 화면');
  // 짝 맞는 [ ], 마크다운 링크가 든 설명(읽은 그대로)은 바꾸지 않는다
  assert.equal(manager.serialize(image("깃허브 [저장소]")), "![깃허브 [저장소]](images/a.png)");
  const withLink = "![논문 *제목*. [https://a.com](https://a.com).](images/a.png)\n";
  const loaded = markdownToEditorDoc(withLink, manager);
  assert.equal(loaded.rawCount, 0);
  assert.equal(manager.serialize(loaded.doc), withLink.trim());
});

test("캡션을 더하거나 바꿔도 그 그림 줄만 바뀐다", () => {
  const source = "앞 문단 [괄호]\n\n![설명](images/a.png)\n\n뒤 문단\n";
  const result = markdownToEditorDoc(source, manager);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  const baseline = rekeyBaseline(result.baseline, doc);
  doc.content[1].attrs.title = "그림 1";
  assert.equal(editorDocToMarkdown(doc, manager, baseline), '앞 문단 [괄호]\n\n![설명](images/a.png "그림 1")\n\n뒤 문단\n');
});
