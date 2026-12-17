// 코드 안에 ``` 줄이 있는 코드 블록(마크다운·프롬프트 예시)은 더 긴 울타리(````)로 쓴다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, isSameMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const schema = getSchema(createEditorExtensions({}));
const code = (text, language = null) => ({ type: "doc", content: [{ type: "codeBlock", attrs: { language }, content: text ? [{ type: "text", text }] : [] }] });

for (const book of [false, true]) {
  const manager = getMarkdownManager({ book });
  test(`${book ? "교재" : "일반"}: 안에 \`\`\` 줄이 있으면 그보다 긴 울타리로 감싼다`, () => {
    assert.equal(manager.serialize(code("const a = 1;", "js")), "```js\nconst a = 1;\n```");
    assert.equal(manager.serialize(code("```mermaid\nflowchart LR\n```", "markdown")), "````markdown\n```mermaid\nflowchart LR\n```\n````");
    assert.equal(manager.serialize(code("`````\n안\n`````")), "``````\n`````\n안\n`````\n``````");
    // 줄 가운데의 ```는 울타리가 아니다
    assert.equal(manager.serialize(code("인라인 ```는 괜찮다")), "```\n인라인 ```는 괜찮다\n```");
  });

  test(`${book ? "교재" : "일반"}: 마크다운 예시 코드가 원문 블록이 아니라 코드 블록으로 열리고, 고쳐도 뜻이 같다`, () => {
    const source = "프롬프트 예:\n\n````text\n## 할 일\n아래 코드를 고쳐 줘.\n\n```js\nconst a = 1;\n```\n````\n\n끝\n";
    const result = markdownToEditorDoc(source, manager);
    assert.equal(result.rawCount, 0);
    const doc = schema.nodeFromJSON(result.doc).toJSON();
    const baseline = rekeyBaseline(result.baseline, doc);
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
    doc.content[1].content[0].text = doc.content[1].content[0].text.replace("고쳐 줘", "고쳐 주세요");
    const edited = editorDocToMarkdown(doc, manager, baseline);
    assert.ok(isSameMarkdown(edited, source.replace("고쳐 줘", "고쳐 주세요")), edited);
  });
}
