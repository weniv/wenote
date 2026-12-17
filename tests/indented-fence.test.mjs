// 1~3칸 들여 쓴 코드 울타리("   ```js"): 원문 블록이 아니라 코드 블록으로 열고, 고치지 않으면 들여쓰기 그대로 둔다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const schema = getSchema(createEditorExtensions({}));

for (const book of [false, true]) {
  const manager = getMarkdownManager({ book });
  const open = (source) => {
    const result = markdownToEditorDoc(source, manager);
    const doc = schema.nodeFromJSON(result.doc).toJSON();
    return { result, doc, baseline: rekeyBaseline(result.baseline, doc) };
  };

  test(`${book ? "교재" : "일반"}: 들여 쓴 울타리 코드는 코드 블록으로 열리고 옆 블록을 고쳐도 그대로다`, () => {
    const source = "### 배열 생성\n배열은 빈 배열로 만듭니다.\n\n   ```javascript-exec\n   const arr1 = [];\n     console.log(arr1)\n   ```\n\n끝\n";
    const { result, doc, baseline } = open(source);
    assert.equal(result.rawCount, 0);
    const codes = result.doc.content.filter((node) => node.type === "codeBlock");
    assert.equal(codes.length, 1);
    assert.equal(codes[0].attrs.language, "javascript-exec");
    // 울타리 들여쓰기만큼 줄 앞 공백을 덜어 낸다 (더 들여 쓴 줄은 남은 만큼 들여 쓴다)
    assert.equal(codes[0].content[0].text, "const arr1 = [];\n  console.log(arr1)");
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
    doc.content.at(-1).content[0].text = "끝 고침";
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source.replace("끝\n", "끝 고침\n"));
  });

  test(`${book ? "교재" : "일반"}: 들여 쓴 코드를 고쳐도 원래 들여쓰기를 지킨다, 들여 쓴 ~~~ 울타리는 원문 블록`, () => {
    const { doc, baseline } = open("앞\n\n   ```js\n   const a = 1;\n   ```\n");
    doc.content[1].content[0].text = "const a = 2;";
    assert.equal(editorDocToMarkdown(doc, manager, baseline), "앞\n\n   ```js\n   const a = 2;\n   ```\n");
    assert.equal(open("앞\n\n  ~~~\n  물결\n  ~~~\n").result.rawCount, 1);
  });
}
