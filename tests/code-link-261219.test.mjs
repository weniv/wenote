// 링크 걸린 인라인 코드 뒤에 코드 글자를 치면 저장 때 링크가 코드 안의 글자로 들어가던 것 (F1)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToLoadedDoc } from "../editor/lib/markdownBlocks.js";

const schema = getSchema(createEditorExtensions({}));
const manager = getMarkdownManager({});

// md에서 find를 찾아 그 끝(atEnd) 또는 앞에 ins를 친 뒤, 저장한 마크다운과 다시 읽은 문서가 편집기 문서와 같은지 본다
function typeAndSave(md, find, ins, atEnd = true) {
  const loaded = markdownToLoadedDoc(md, manager, schema);
  let state = EditorState.create({ doc: schema.nodeFromJSON(loaded.doc) });
  let pos = null;
  state.doc.descendants((node, at) => {
    if (pos === null && node.isText) {
      const i = node.text.indexOf(find);
      if (i >= 0) pos = at + i + (atEnd ? find.length : 0);
    }
  });
  state = state.apply(state.tr.insertText(ins, pos));
  const out = editorDocToMarkdown(state.doc.toJSON(), manager, loaded.baseline);
  const again = markdownToLoadedDoc(out, manager, schema);
  assert.equal(JSON.stringify(again.doc), JSON.stringify(state.doc.toJSON()), `다시 읽은 문서가 달라요: ${out}`);
  return out;
}

test("링크 걸린 코드 바로 뒤에 글을 쳐도 링크가 코드 글자로 들어가지 않는다", () => {
  const out = typeAndSave("사용 [`docs/a.md`](docs/a.md)에 있습니다.\n", "docs/a.md", "X");
  assert.ok(out.includes("[`docs/a.md`](docs/a.md)"), out);
  assert.ok(!out.includes("`[docs"), out);
});

test("굵게로 감싼 링크 코드·이웃한 링크 코드도 같다", () => {
  assert.ok(!typeAndSave("[**`a`**](u)\n", "a", "X").includes("`[a]"));
  const out = typeAndSave("[`a`](u) 와 [`b`](v)\n", "a", "X");
  assert.ok(out.includes("[`a`](u)") && out.includes("[`b`](v)"), out);
});

test("링크 코드 앞·안쪽에 치는 경우와 고치지 않은 문서는 그대로다", () => {
  typeAndSave("사용 [`docs/a.md`](docs/a.md)에 있습니다.\n", "사용 ", "X");
  typeAndSave("사용 [`docs/a.md`](docs/a.md)에 있습니다.\n", "docs", "X");
  const md = "사용 [`docs/a.md`](docs/a.md)에 있습니다.\n";
  const loaded = markdownToLoadedDoc(md, manager, schema);
  assert.equal(editorDocToMarkdown(loaded.doc, manager, loaded.baseline), md);
});
