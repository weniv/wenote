import assert from "node:assert/strict";
import test from "node:test";
import { EditorState } from "@tiptap/pm/state";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { blockItemsFor } from "../editor/lib/blockCatalog.js";
import { rowsOf, moveBlock } from "../editor/lib/blockMove.js";
import { deleteRows } from "../editor/lib/blockSelection.js";

const manager = getMarkdownManager({ directives: true });
const schema = getSchema(createEditorExtensions({ directives: true }));
const source = ":::toc\n- [소개](#소개)\n  - [준비](#준비)\n- [마무리](#마무리)\n:::";
const load = (markdown) => schema.nodeFromJSON(markdownToEditorDoc(markdown, manager).doc);
const save = (doc) => editorDocToMarkdown(doc.toJSON(), manager).trim();

test("목차의 경계·중첩 링크는 저장하고 다시 열어도 하나의 블록이다", () => {
  const doc = load(source);
  assert.equal(doc.childCount, 1);
  assert.equal(doc.firstChild.type.name, "tableOfContentsBlock");
  assert.ok(doc.firstChild.isAtom);
  assert.equal(rowsOf(doc).length, 1);
  assert.equal(save(doc), source);
  assert.equal(load(save(doc)).firstChild.type.name, "tableOfContentsBlock");
});

test("목차를 지우면 모든 항목이 함께 지워지고 앞뒤 문단은 남는다", () => {
  const doc = load(`앞 문단\n\n${source}\n\n뒤 문단`);
  const rows = rowsOf(doc);
  assert.deepEqual(rows.map((row) => row.node.type.name), ["paragraph", "tableOfContentsBlock", "paragraph"]);
  const tr = deleteRows(EditorState.create({ doc }), [rows[1].pos]);
  assert.equal(save(tr.doc), "앞 문단\n\n뒤 문단");
});

test("목차를 옮기면 하위 항목을 포함한 전체 블록이 함께 움직인다", () => {
  const doc = load(`앞 문단\n\n${source}\n\n뒤 문단`);
  const toc = rowsOf(doc)[1];
  const tr = moveBlock(EditorState.create({ doc }), toc.pos, { pos: doc.content.size, parentType: "doc" });
  assert.ok(tr);
  assert.equal(save(tr.doc), `앞 문단\n\n뒤 문단\n\n${source}`);
});

test("슬래시 목차는 위룸에서 한 블록, 일반 문서에서는 기존 목록으로 넣는다", () => {
  const toc = blockItemsFor({ isBook: false, site: true }).find((item) => item.key === "toc");
  const headings = load("# 문서\n\n## 소개\n\n### 준비\n\n## 소개");
  let inserted;
  const run = (nodes) => toc.insert({ command: (fn) => fn({ state: { doc: headings, schema: { nodes } }, commands: { insertContent: (node) => { inserted = node; return true; } } }) }, {});
  run(schema.nodes);
  assert.equal(inserted.type, "tableOfContentsBlock");
  assert.equal(save(schema.nodes.doc.create(null, schema.nodeFromJSON(inserted))), ":::toc\n- [소개](#소개)\n  - [준비](#준비)\n- [소개](#소개-1)\n:::");
  run({});
  assert.equal(inserted.type, "bulletList");
});

test("토글·콜아웃 안에 목차를 넣어도 경계가 유지된다", () => {
  for (const head of ["toggle[내용]", "div{.callout}"]) {
    const markdown = `::::${head}\n${source}\n\n뒤 문단\n::::`;
    const doc = load(markdown);
    assert.equal(save(doc), markdown);
    let count = 0;
    doc.descendants((node) => { if (node.type.name === "tableOfContentsBlock") count += 1; });
    assert.equal(count, 1);
  }
});

test("일반 글머리 목록과 예전 목차는 임의로 바꾸지 않는다", () => {
  const doc = load("- [소개](#소개)\n- 일반 항목");
  assert.equal(doc.firstChild.type.name, "bulletList");
  assert.equal(rowsOf(doc).length, 2);
});
