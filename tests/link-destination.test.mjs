// 주소에 빈칸·짝이 맞지 않는 괄호가 있는 링크는 [글자](<주소>)로 써서 ")"에서 끊기지 않게 한다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, isSameMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const manager = getMarkdownManager({ book: false });
const schema = getSchema(createEditorExtensions({}));

test("괄호 안 주소 바로 뒤에 한글이 붙은 자동 링크(https://…)에) 문단을 원문 블록이 아니라 문단으로 연다", () => {
  const source = "파이썬 공식 사이트(https://www.python.org)에 접속해 내려받으세요.\n\n다음 문단 [괄호] 그대로\n";
  const result = markdownToEditorDoc(source, manager);
  assert.equal(result.rawCount, 0);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  const baseline = rekeyBaseline(result.baseline, doc);
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
  // 그 문단을 고쳐도 링크 주소가 줄지 않는다 (뜻이 같다)
  doc.content[0].content.at(-1).text += " 끝";
  const saved = editorDocToMarkdown(doc, manager, baseline);
  assert.ok(saved.endsWith("\n\n다음 문단 [괄호] 그대로\n"), saved);
  assert.ok(isSameMarkdown(saved, source.replace("내려받으세요.", "내려받으세요. 끝")), saved);
});

test("링크 주소: 짝 맞는 괄호는 그대로, 짝이 맞지 않는 괄호·빈칸은 꺾쇠로", () => {
  const link = (href, text = "글") => ({
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text, marks: [{ type: "link", attrs: { href } }] }] }],
  });
  assert.equal(manager.serialize(link("https://en.wikipedia.org/wiki/Foo_(bar)")), "[글](https://en.wikipedia.org/wiki/Foo_(bar))");
  assert.equal(manager.serialize(link("https://a.com/x)y")), "[글](<https://a.com/x)y>)");
  assert.equal(manager.serialize(link("문서 이름.md")), "[글](<문서 이름.md>)");
  assert.equal(manager.serialize(link("https://a.com")), "[글](https://a.com)");
});
