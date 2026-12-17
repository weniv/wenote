// 번호 목록을 CommonMark(marked)로 읽는다: 항목 안 코드 블록·4칸 들여쓴 하위 목록이 있는 따라 하기 문서를 원문 블록이 아니라 목록으로
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const load = (source, book = false) => {
  const manager = getMarkdownManager({ book });
  const result = markdownToEditorDoc(source, manager);
  const doc = getSchema(createEditorExtensions({ book })).nodeFromJSON(result.doc).toJSON();
  return { ...result, doc, manager, baseline: rekeyBaseline(result.baseline, doc) };
};

test("항목 안 코드 블록·4칸 들여쓴 하위 목록이 있는 번호 목록을 목록으로 열고 그대로 저장한다", () => {
  const sources = [
    "1. 설치\n   ```bash\n   npm i\n   ```\n\n2. 실행\n   ```bash\n   npm start\n   ```\n",
    "1. 설치\n   ```bash\n   npm i\n   ```\n2. 실행\n",
    "1. 항목\n    - 하위\n    - 하위2\n2. 둘\n",
    "3. 셋\n4. **넷**\n",
    "0. 영부터\n1. 하나\n",
  ];
  for (const book of [false, true]) {
    for (const source of sources) {
      const { doc, rawCount, manager, baseline } = load(source, book);
      assert.equal(rawCount, 0, JSON.stringify({ book, source }));
      assert.equal(doc.content[0].type, "orderedList");
      assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
    }
  }
  // 하위 목록은 한 단계로 (전에는 "하위2"가 "하위" 아래로 한 단계 더 들어갔다)
  const nested = load("1. 항목\n    - 하위\n    - 하위2\n2. 둘\n").doc.content[0].content[0].content[1];
  assert.equal(nested.type, "bulletList");
  assert.equal(nested.content.length, 2);
  // 시작 번호
  assert.equal(load("0. 영부터\n1. 하나\n").doc.content[0].attrs.start, 0);
  assert.equal(load("3. 셋\n4. **넷**\n").doc.content[0].attrs.start, 3);
});

test("코드 블록이 든 항목을 고쳐도 코드 앞 빈칸이 늘지 않고 다른 항목은 그대로", () => {
  const source = "1. 설치\n   ```bash\n   npm i\n   ```\n2. 실행\n";
  const { doc, manager, baseline } = load(source);
  doc.content[0].content[1].content[0].content[0].text = "실행하기";
  assert.equal(editorDocToMarkdown(doc, manager, baseline), "1. 설치\n   ```bash\n   npm i\n   ```\n2. 실행하기\n");
  // 코드 블록 글에 앞 빈칸이 끼지 않는다
  assert.equal(doc.content[0].content[0].content[1].content[0].text, "npm i");
});

test("a.·i. 같은 기호는 CommonMark처럼 목록이 아닌 글로 읽는다 (공개 화면과 같게)", () => {
  const { doc, rawCount } = load("a. 알파\nb. 베타\n");
  assert.equal(rawCount, 0);
  assert.equal(doc.content[0].type, "paragraph");
});

test("빈 줄 없는 항목 안 코드 블록·인용 뒤 설명은 빈 줄 없이 이어 써서 항목이 느슨해지지 않는다", () => {
  const sources = [
    "1. **검색**\n   ```\n   repo:a 검색어\n   ```\n   예: `repo:x`\n\n2. **사용자**\n   ```\n   user:u\n   ```\n   예: `user:g`\n",
    "- 항목\n  ```js\n  a();\n  ```\n- 둘\n",
    "- 항목\n  > 인용\n- 둘\n",
  ];
  for (const source of sources) {
    const { doc, rawCount, manager, baseline } = load(source, true);
    assert.equal(rawCount, 0, source);
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
    // 처음부터 다시 써도(변환기 표기) 빈 줄이 끼지 않는다
    assert.equal(manager.serialize(doc), source.trimEnd());
  }
});
