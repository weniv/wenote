// 링크 걸린 그림(README 배지, linkedImages.js): 원문 블록이 아니라 문단 안 노드로 열고 같은 표기로 쓴다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { formatLinkedImage, parseLinkedImage } from "../editor/lib/linkedImages.js";

const manager = getMarkdownManager({ book: false });
const schema = getSchema(createEditorExtensions({}));

const load = (source) => {
  const result = markdownToEditorDoc(source, manager);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  return { ...result, doc, baseline: rekeyBaseline(result.baseline, doc) };
};

test("배지 표기: 단순한 모양만 읽고 그대로 다시 쓴다", () => {
  const raw = '[![CI](https://github.com/weniv/wenote/actions/workflows/ci.yml/badge.svg "빌드")](https://github.com/weniv/wenote/actions "작업")';
  const parsed = parseLinkedImage(`${raw} 뒤 글`);
  assert.equal(parsed.raw, raw);
  assert.equal(formatLinkedImage(parsed.attrs), raw);
  for (const other of ["[![a [b]](x.svg)](l)", "[![a](x y.svg)](l)", "[![a](x.svg)](<l>)", "[![a](x.svg 'q')](l)", "![a](x.svg)"]) {
    assert.equal(parseLinkedImage(other), null, other);
  }
});

test("README 머리의 배지 줄을 문단으로 열고, 고치지 않으면 그대로, 다른 글을 고쳐도 배지는 그대로", () => {
  const source = "# wenote\n\n[![CI](https://x/ci.svg)](https://x/actions) [![License](https://x/l.svg)](LICENSE)\n\n설명 문단\n";
  const { doc, rawCount, baseline } = load(source);
  assert.equal(rawCount, 0);
  const badges = doc.content[1];
  assert.deepEqual(badges.content.map((node) => node.type), ["linkedImage", "text", "linkedImage"]);
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
  badges.content.push({ type: "text", text: " 배지 뒤에 글" });
  assert.equal(
    editorDocToMarkdown(doc, manager, baseline),
    "# wenote\n\n[![CI](https://x/ci.svg)](https://x/actions) [![License](https://x/l.svg)](LICENSE) 배지 뒤에 글\n\n설명 문단\n"
  );
});

test("배지 하나를 지우면 그 배지만 빠진다", () => {
  const source = "앞 [![a](a.svg)](l1) 가운데 [![b](b.svg)](l2) 끝\n";
  const { doc, baseline } = load(source);
  doc.content[0].content = doc.content[0].content.filter((node) => node.attrs?.alt !== "a");
  assert.equal(editorDocToMarkdown(doc, manager, baseline), "앞  가운데 [![b](b.svg)](l2) 끝\n");
});
