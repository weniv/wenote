// 끄기 prop(fontStyles·memos·floatingImages)을 끈 편집기에 붙여 넣을 때: 떠 있는 그림은 보통 그림으로, 글꼴 span·메모는 글만 남긴다
// (위니버시티처럼 공개 화면이 그 표기를 그리지 못하는 곳의 배치를 깨지 않게). 원고를 읽는 파서는 그대로다.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { markdownSlice } from "../editor/lib/markdownClipboard.js";
import { filterPastedSlice } from "../editor/lib/pasteFilters.js";

const schema = getSchema(createEditorExtensions({}));
const manager = getMarkdownManager({ book: false });
const pasted = [
  '<span style="font-family: \'Batang\', serif; font-size: 14pt">바탕 글씨</span> 본문 <span data-memo="1">메모 단 글</span>',
  "",
  '<img src="images/도장.png" alt="직인" data-wenote-float="front" style="position: absolute; z-index: 2; width: 25mm; margin-left: 120mm; margin-top: -15mm;">',
  "",
  "<!-- wenote:memos",
  '{"id":"1","date":"2026-10-07","text":"의견"}',
  "-->",
  "",
].join("\n");

const summary = (slice) => {
  const marks = new Set();
  const nodes = [];
  slice.content.descendants((node) => {
    nodes.push(node.type.name);
    node.marks.forEach((mark) => marks.add(mark.type.name));
  });
  return { marks: [...marks].sort(), nodes, text: slice.content.textBetween(0, slice.content.size, "\n") };
};

test("기능을 켠 편집기(기본)는 붙여 넣은 것을 그대로 받는다", () => {
  const slice = markdownSlice(schema, pasted, manager);
  const before = summary(slice);
  assert.ok(before.marks.includes("fontStyle") && before.marks.includes("memo"), JSON.stringify(before));
  assert.ok(before.nodes.includes("floatingImage") && before.nodes.includes("memoStore"), JSON.stringify(before));
  assert.equal(filterPastedSlice(slice, schema, {}), slice);
});

test("끈 기능은 붙여넣기로 들어오지 않는다: 글꼴 span·메모는 글만, 떠 있는 그림은 보통 그림", () => {
  const slice = markdownSlice(schema, pasted, manager);
  const after = summary(filterPastedSlice(slice, schema, { fontStyles: false, memos: false, floatingImages: false }));
  assert.deepEqual(after.marks, []);
  assert.ok(!after.nodes.includes("floatingImage") && !after.nodes.includes("memoStore"), JSON.stringify(after));
  assert.ok(after.nodes.includes("image"));
  assert.match(after.text, /바탕 글씨 본문 메모 단 글/);
  const image = [];
  filterPastedSlice(slice, schema, { floatingImages: false }).content.descendants((node) => {
    if (node.type.name === "image") image.push(node.attrs);
  });
  assert.equal(image[0].src, "images/도장.png");
  assert.equal(image[0].alt, "직인");
});

test("하나만 끄면 그것만 걸러 낸다", () => {
  const slice = markdownSlice(schema, pasted, manager);
  const onlyFont = summary(filterPastedSlice(slice, schema, { fontStyles: false }));
  assert.deepEqual(onlyFont.marks, ["memo"]);
  assert.ok(onlyFont.nodes.includes("floatingImage"));
});

test("ContentEditor가 HTML 붙여넣기(transformPasted)와 마크다운 붙여넣기 둘 다에 거른다", () => {
  const source = readFileSync(new URL("../editor/components/ContentEditor.jsx", import.meta.url), "utf8");
  assert.match(source, /transformPasted:/);
  assert.equal((source.match(/filterPastedSlice\(/g) || []).length >= 2, true);
});
