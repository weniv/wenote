// 블록 규칙의 start: 문단 둘째 글자에서 시작하는 "::이름"·"<img"을 줄 맨 앞으로 잘못 보고 문단을 끊지 않는다
import assert from "node:assert/strict";
import test from "node:test";
import { getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { isSameMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { lineStartIndex } from "../editor/lib/blockStart.js";

test("줄바꿈 바로 뒤에서 맞는 자리만 돌려준다 (0번 자리는 줄 맨 앞이 아니다)", () => {
  assert.equal(lineStartIndex("::before`와", / {0,3}::[a-zA-Z]/), -1);
  assert.equal(lineStartIndex("글\n::a[버튼]{.btn-link}", / {0,3}::[a-zA-Z]/), 2);
  assert.equal(lineStartIndex("글\n  :::div{.box}", / {0,3}:{3,}[a-zA-Z]/), 2);
  assert.equal(lineStartIndex("<img src=\"a.png\">", /<img\s/), -1);
});

for (const book of [false, true]) {
  const manager = getMarkdownManager({ book });
  test(`${book ? "교재" : "일반"}: 문단 둘째 글자의 ::·<img가 코드·글을 바꾸지 않는다`, () => {
    for (const source of [
      "`::before`와 `::after`는 가상 요소입니다.\n",
      "`:::div` 상자 문법\n",
      "`<highlight>` 태그\n",
    ]) {
      const result = markdownToEditorDoc(source, manager);
      assert.equal(result.rawCount, 0, source);
      assert.equal(result.doc.content.length, 1, source);
      assert.ok(isSameMarkdown(manager.serialize(result.doc), source), source);
    }
    // 줄 맨 앞의 버튼·상자는 그대로 블록으로 읽는다 (교재)
    if (book) {
      const doc = manager.parse("설명\n::a[바로 가기]{.btn-link href=\"https://a.com\"}\n");
      assert.deepEqual(doc.content.map((node) => node.type), ["paragraph", "directiveLeaf"]);
    }
  });
}
