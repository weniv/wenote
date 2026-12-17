// 데스크톱·문서용 기능 끄기 prop (fontStyles·memos·floatingImages·arrows·tableWidths):
// 새로 쓰는 메뉴·슬래시 항목·입력 규칙만 숨기고, 문서에 이미 든 것은 그대로 읽고 저장한다 (위니버시티 이식용)
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { blockItemsFor } from "../editor/lib/blockCatalog.js";
import { ARROW_INPUTS } from "../editor/lib/markdownInput.js";

const source = (name) => readFileSync(new URL(`../editor/components/${name}`, import.meta.url), "utf8");

test("슬래시 메뉴에 '도장·서명'은 따로 없다 — '이미지'로 넣고 그림 메뉴에서 띄운다", () => {
  assert.ok(!blockItemsFor({ isBook: false }).some((item) => item.key === "stamp"));
  const image = blockItemsFor({ isBook: false }).find((item) => item.key === "image");
  assert.ok(image.keywords.includes("도장") && image.keywords.includes("서명"));
  // 파일 첨부는 쓰는 곳이 파일 올리기(uploadAttachment)를 줄 때만 슬래시 메뉴에 보인다
  assert.ok(!blockItemsFor({ isBook: false }).some((item) => item.key === "file"));
  assert.ok(blockItemsFor({ isBook: false, files: true }).some((item) => item.key === "file"));
});

test("arrows=false: 화살표 입력 규칙만 빠지고 링크·그림 입력 규칙은 남는다", () => {
  const rulesOf = (options) => {
    const extensions = createEditorExtensions(options);
    const schema = getSchema(extensions);
    const input = extensions.find((extension) => extension.name === "markdownInput");
    return input.config.addInputRules.call({ editor: { schema }, options: input.options });
  };
  const on = rulesOf({});
  const off = rulesOf({ arrows: false });
  assert.equal(on.length - off.length, ARROW_INPUTS.length);
  assert.ok(off.length >= 2);
});

test("기능을 꺼도 문서에 든 글꼴 서식·떠 있는 그림·표 너비는 그대로 읽고 저장한다 (파서는 켜 둔다)", () => {
  const markdown = [
    '<span style="font-family: \'Batang\', serif; font-size: 14pt">바탕 글씨</span> 본문',
    "",
    '<img src="images/도장.png" alt="도장" data-wenote-float="front" style="position: absolute; z-index: 2; width: 25mm; margin-left: 120mm; margin-top: -15mm;">',
    "",
    "<!-- wenote:table 30,70 -->",
    "| a | b |",
    "| --- | --- |",
    "| 1 | 2 |",
    "",
  ].join("\n");
  const manager = getMarkdownManager({ book: false });
  const result = markdownToEditorDoc(markdown, manager);
  const schema = getSchema(createEditorExtensions({ tableWidths: false, arrows: false }));
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  assert.equal(result.rawCount, 0);
  assert.ok(doc.content.some((node) => node.type === "floatingImage"));
  assert.equal(editorDocToMarkdown(doc, manager, rekeyBaseline(result.baseline, doc)), markdown);
});

test("ContentEditor가 끄기 prop을 받아(기본 켜짐) 툴바·서식 메뉴·그림 메뉴·속성 창·슬래시·확장에 넘긴다", () => {
  const editor = source("ContentEditor.jsx");
  for (const prop of ["fontStyles = true", "memos = true", "floatingImages = true", "arrows = true", "tableWidths = true"]) {
    assert.ok(editor.includes(prop), prop);
  }
  assert.match(editor, /fontStyles=\{fontStyles\}/);
  assert.match(editor, /<SelectionMenu[^>]*memos=\{memos\}/);
  assert.match(editor, /<ImageMenu[^>]*floatingImages=\{floatingImages\}/);
  assert.match(editor, /<ImagePropertiesDialog[^>]*floatingImages=\{floatingImages\}/);
  assert.match(editor, /blockItemsFor\(\{\s*isBook,\s*site: siteBlocks,\s*pages: canCreatePage,\s*linkPages: canLinkPage,\s*files: Boolean\(uploadAttachment\)/);
  assert.match(editor, /tableWidths,\n\s+arrows,/);
  assert.match(source("EditorToolbar.jsx"), /const fontButtons = fontStyles && editor\.schema\.marks\.fontStyle/);
  assert.match(source("SelectionMenu.jsx"), /memos && editor\.schema\.marks\.memo/);
  assert.match(source("ImageMenu.jsx"), /const canFloat = floatingImages \|\| state\.floating/);
});
