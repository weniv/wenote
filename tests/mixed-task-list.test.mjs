// 할 일과 보통 항목이 섞인 목록(Claude 계획 문서에 흔하다)을 원문 블록이 아니라 할 일 목록 하나로 연다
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

test("섞인 목록을 할 일 목록 하나로 열고(보통 항목은 체크 상자 없이) 그대로 저장한다", () => {
  const sources = [
    "- 만들 파일: `a.tsx`\n- [ ] **1단계: 시험 쓰기**\n- [x] 2단계\n",
    "- [ ] 할 일\n- 그냥 항목\n",
    "- Create: `portal/a.tsx`\n\n- [ ] **Step 1**\n\n- [ ] Step 2\n",
  ];
  for (const book of [false, true]) {
    for (const source of sources) {
      const { doc, rawCount, manager, baseline } = load(source, book);
      assert.equal(rawCount, 0, source);
      assert.equal(doc.content.length, 1);
      assert.equal(doc.content[0].type, "taskList");
      assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
    }
  }
  const { doc } = load(sources[0]);
  assert.deepEqual(doc.content[0].content.map((item) => [item.attrs.plain, item.attrs.checked]), [[true, false], [false, false], [false, true]]);
});

test("섞인 목록의 항목을 고치거나 체크해도 보통 항목은 '- 글', 할 일은 '- [ ] 글' 그대로", () => {
  const source = "앞 문단\n\n- 만들 파일: a.tsx\n- [ ] 1단계\n- [ ] 2단계\n\n뒤 문단\n";
  const { doc, manager, baseline } = load(source);
  const items = doc.content[1].content;
  items[0].content[0].content[0].text = "만들 파일: b.tsx";
  items[1].attrs.checked = true;
  assert.equal(editorDocToMarkdown(doc, manager, baseline), "앞 문단\n\n- 만들 파일: b.tsx\n- [x] 1단계\n- [ ] 2단계\n\n뒤 문단\n");
});

test("기호가 다른 목록(* 와 -)은 섞인 목록이 아니라 두 목록이다", () => {
  const { doc, rawCount, manager, baseline } = load("* 보통\n- [ ] 할 일\n");
  assert.equal(rawCount, 0);
  assert.deepEqual(doc.content.map((node) => node.type), ["bulletList", "taskList"]);
  assert.equal(editorDocToMarkdown(doc, manager, baseline), "* 보통\n- [ ] 할 일\n");
});
