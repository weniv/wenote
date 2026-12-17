// 인라인 코드 앞뒤 빈칸("`Bearer `"): 코드 밖으로 빼지 않고 코드 안에 둔다
import assert from "node:assert/strict";
import test from "node:test";
import { getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { isSameMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";

for (const book of [false, true]) {
  const manager = getMarkdownManager({ book });
  test(`${book ? "교재" : "일반"}: 끝이나 앞에 빈칸이 있는 인라인 코드를 그대로 쓴다`, () => {
    for (const source of [
      "1. 헤더에서 `Bearer ` 뒤의 문자열을 꺼냅니다.\n2. 둘\n",
      "`POST ` 요청과 ` GET` 요청, **굵게 `a ` 코드**\n",
      "빈칸 하나 코드 ` ` 와 탭\n",
    ]) {
      const result = markdownToEditorDoc(source, manager);
      assert.equal(result.rawCount, 0, source);
      const written = manager.serialize(result.doc);
      assert.ok(isSameMarkdown(written, source), written);
    }
    // 서식이 없는 글의 빈칸은 그대로, 굵게의 끝 빈칸은 전처럼 서식 밖으로 뺀다
    const bold = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "굵게 ", marks: [{ type: "bold" }] }, { type: "text", text: "뒤" }] }] };
    assert.equal(manager.serialize(bold), "**굵게** 뒤");
  });
}
