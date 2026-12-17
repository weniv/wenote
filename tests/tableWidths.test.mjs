import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { addColumnAfter, deleteColumn } from "@tiptap/pm/tables";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeRaw from "rehype-raw";
import {
  changedColumnIndex,
  parseTableWidthsComment,
  rehypeTableWidths,
  resizeWidthsForColumns,
  widthCleanupPlugin,
} from "../editor/lib/tableWidths.js";

const load = (source) => {
  const manager = getMarkdownManager({ book: false });
  const schema = getSchema(createEditorExtensions({ book: false }));
  const result = markdownToEditorDoc(source, manager);
  const node = schema.nodeFromJSON(result.doc);
  node.check();
  const doc = node.toJSON();
  return { ...result, doc, manager, baseline: rekeyBaseline(result.baseline, doc) };
};

const TABLE = "| 이름 | 설명 | 비고 |\n| --- | --- | --- |\n| 가 | 나 | 다 |";

test("a width note right above a table is read into the table, not left as a raw block", () => {
  const source = `앞 문단\n\n<!-- wenote:table 20,50,30 -->\n${TABLE}\n\n뒤 문단\n`;
  const { doc, rawCount, manager, baseline } = load(source);
  assert.equal(rawCount, 0);
  const table = doc.content.find((node) => node.type === "table");
  assert.deepEqual(table.attrs.colWidths, [20, 50, 30]);
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
});

test("changing widths rewrites the note, and clearing them removes it", () => {
  const { doc, manager, baseline } = load(`${TABLE}\n`);
  const table = doc.content.find((node) => node.type === "table");
  table.attrs = { ...table.attrs, colWidths: [25.5, 40, 14.5] };
  const saved = editorDocToMarkdown(doc, manager, baseline);
  assert.match(saved, /^<!-- wenote:table 25\.5,40,14\.5 -->\n\| 이름/);
  // 다시 열면 같은 너비로 읽힌다
  assert.deepEqual(load(saved).doc.content.find((node) => node.type === "table").attrs.colWidths, [25.5, 40, 14.5]);
  table.attrs = { ...table.attrs, colWidths: null };
  assert.equal(editorDocToMarkdown(doc, manager, baseline), `${TABLE}\n`);
});

test("a note that does not fit the table stays as it was", () => {
  const source = `<!-- wenote:table 50,50 -->\n${TABLE}\n`;
  const { doc, manager, baseline } = load(source);
  assert.equal(doc.content.find((node) => node.type === "table").attrs.colWidths, null);
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
});

test("width notes are validated", () => {
  assert.deepEqual(parseTableWidthsComment("<!-- wenote:table 20, 30.5 -->"), [20, 30.5]);
  assert.equal(parseTableWidthsComment("<!-- wenote:table 80,40 -->"), null);
  assert.equal(parseTableWidthsComment("<!-- other -->"), null);
});

test("adding or deleting a column keeps the table's total width", () => {
  assert.deepEqual(resizeWidthsForColumns([40, 40], 3, 1), [26.7, 26.7, 26.7]);
  assert.deepEqual(resizeWidthsForColumns([20, 50, 30], 2, 0), [62.5, 37.5]);
  assert.deepEqual(resizeWidthsForColumns([20, 60], 4, null), [20, 20, 20, 20]);
});

// 표 안 n번째 칸 글자 자리 (첫 행)
const cellTextPos = (doc, column) => {
  let found = null;
  doc.descendants((node, pos) => {
    if (found != null) return false;
    if (node.type.name === "tableRow") {
      let offset = pos + 1;
      for (let i = 0; i < column; i += 1) offset += node.child(i).nodeSize;
      found = offset + 2;
      return false;
    }
    return true;
  });
  return found;
};

const columnChange = (command, column) => {
  const schema = getSchema(createEditorExtensions({ book: false }));
  const doc = schema.nodeFromJSON(load("| x | x | x |\n| --- | --- | --- |\n| x | x | x |\n").doc);
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, cellTextPos(doc, column)) });
  let tr = null;
  command(state, (next) => {
    tr = next;
  });
  return changedColumnIndex([tr], doc.firstChild, 0, tr.doc.firstChild);
};

test("the deleted or added column is found even when every cell looks the same", () => {
  assert.equal(columnChange(deleteColumn, 0), 0);
  assert.equal(columnChange(deleteColumn, 2), 2);
  assert.equal(columnChange(addColumnAfter, 0), 1);
  assert.equal(columnChange(addColumnAfter, 2), 3);
});

const renderWidths = async (markdown) => {
  const processor = unified().use(remarkParse).use(remarkGfm).use(remarkRehype, { allowDangerousHtml: true }).use(rehypeRaw);
  const tree = await processor.run(processor.parse(markdown));
  rehypeTableWidths()(tree);
  const find = (node) => (node.tagName === "table" ? node : (node.children || []).map(find).find(Boolean));
  return find(tree);
};

test("preview and export apply a width note only where the editor would", async () => {
  const applied = await renderWidths(`<!-- wenote:table 20,50,30 -->\n${TABLE}\n`);
  assert.equal(applied.properties.dataColWidths, "20,50,30");
  assert.equal(applied.children[0].tagName, "colgroup");
  // 칸 수가 다르다 (다른 편집기에서 칸을 늘린 표)
  const mismatch = await renderWidths(`<!-- wenote:table 50,50 -->\n${TABLE}\n`);
  assert.equal(mismatch.properties.dataColWidths, undefined);
  // 메모와 표 사이에 빈 줄이 있다
  const apart = await renderWidths(`<!-- wenote:table 20,50,30 -->\n\n${TABLE}\n`);
  assert.equal(apart.properties.dataColWidths, undefined);
});

test("a table moved into a quote loses its widths (the note cannot be read back there)", () => {
  const schema = getSchema(createEditorExtensions({ book: false }));
  const table = load(`<!-- wenote:table 30,70 -->\n| a | b |\n| --- | --- |\n| c | d |\n`).doc.content[0];
  assert.deepEqual(table.attrs.colWidths, [30, 70]);
  const json = { type: "doc", content: [{ type: "paragraph" }, { type: "blockquote", content: [table] }] };
  const doc = schema.nodeFromJSON(json);
  const nestedWidths = (state) => {
    let found;
    state.doc.descendants((node) => {
      if (node.type.name === "table") found = node.attrs.colWidths;
    });
    return found;
  };
  for (const [allowed, topLevel] of [
    [true, false],
    [false, false],
  ]) {
    const state = EditorState.create({ doc, plugins: [widthCleanupPlugin(allowed)] });
    const { state: next } = state.applyTransaction(state.tr.insertText("x", 1));
    assert.equal(nestedWidths(next), null, `allowed=${allowed} topLevel=${topLevel}`);
  }
  // 맨 위 단계 표는 너비를 지키고, 너비를 쓰지 않는 문서에서는 지운다
  const top = schema.nodeFromJSON({ type: "doc", content: [{ type: "paragraph" }, table] });
  const keep = EditorState.create({ doc: top, plugins: [widthCleanupPlugin(true)] });
  assert.deepEqual(nestedWidths(keep.applyTransaction(keep.tr.insertText("x", 1)).state), [30, 70]);
  const drop = EditorState.create({ doc: top, plugins: [widthCleanupPlugin(false)] });
  assert.equal(nestedWidths(drop.applyTransaction(drop.tr.insertText("x", 1)).state), null);
});
