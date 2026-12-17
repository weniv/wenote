// 빈 첫 줄로 시작하는 목록 항목("1) " 다음 줄에 코드, "- ::a[버튼]", "- ```js"): 원문 블록이 아니라 목록으로 연다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager, trimBareMarkers } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, isSameMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const schema = getSchema(createEditorExtensions({ book: true }));

test("기호만 있는 목록 줄의 끝 빈칸만 뗀다 (코드 울타리 안은 그대로)", () => {
  assert.equal(trimBareMarkers("1) \n   ```\n   - \n   ```\n- \n  글"), "1)\n   ```\n   - \n   ```\n-\n  글");
  assert.equal(trimBareMarkers("- 글 \n1. 둘 "), "- 글 \n1. 둘 ");
});

for (const book of [false, true]) {
  const manager = getMarkdownManager({ book });
  test(`${book ? "교재" : "일반"}: 빈 첫 줄 항목을 목록으로 열고, 고치지 않으면 그대로, 고쳐도 뜻이 같다`, () => {
    const source = "결과를 고르세요.\n\n1) \n   ```\n   b    2\n   dtype: int64\n   ```\n\n2) \n   ```\n   2\n   3\n   ```\n\n끝\n";
    const result = markdownToEditorDoc(source, manager);
    assert.equal(result.rawCount, 0);
    const doc = schema.nodeFromJSON(result.doc).toJSON();
    const baseline = rekeyBaseline(result.baseline, doc);
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
    // 둘째 항목의 코드를 고친다
    const code = doc.content[1].content[1].content[1];
    assert.equal(code.type, "codeBlock");
    code.content[0].text = "2\n3\n4";
    const edited = editorDocToMarkdown(doc, manager, baseline);
    assert.ok(isSameMarkdown(edited, source.replace("   2\n   3\n", "   2\n   3\n   4\n")), edited);
    // 빈 첫 줄에 글을 쓰면 보통 항목이 된다
    doc.content[1].content[0].content[0].content = [{ type: "text", text: "첫 결과" }];
    assert.match(editorDocToMarkdown(doc, manager, baseline), /1\) 첫 결과 ?\n {3}```/);
  });

  test(`${book ? "교재" : "일반"}: 코드 울타리로 시작하는 항목`, () => {
    const source = "- ```js\n  const a = 1;\n  ```\n- 둘\n";
    const result = markdownToEditorDoc(source, manager);
    assert.equal(result.rawCount, 0);
    assert.ok(isSameMarkdown(manager.serialize(result.doc), source));
  });
}

test("교재: 버튼으로 시작하는 항목", () => {
  const manager = getMarkdownManager({ book: true });
  const source = "- ::a[HeadingsMap]{class='btn-link' href=\"https://chrome.google.com\"}\n\n- ::a[Daum]{class='btn-link' href=\"https://daum.net\"}\n";
  const result = markdownToEditorDoc(source, manager);
  assert.equal(result.rawCount, 0);
  assert.deepEqual(result.doc.content[0].content[0].content.map((node) => node.type), ["paragraph", "directiveLeaf"]);
  assert.ok(isSameMarkdown(manager.serialize(result.doc), source));
});
