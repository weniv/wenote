// 문장부호로 시작·끝나는 굵게·기울임·취소선 앞뒤에 글자를 바로 치면 저장한 마크다운에서 서식이 풀리던 것 (F7)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToLoadedDoc } from "../editor/lib/markdownBlocks.js";

const schema = getSchema(createEditorExtensions({}));

function typeAndSave(manager, md, find, ins, atEnd = true) {
  const loaded = markdownToLoadedDoc(md, manager, schema);
  assert.equal(loaded.rawCount, 0, md);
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
  assert.equal(again.rawCount, 0, `다시 읽으면 원문 블록이 돼요: ${out}`);
  assert.equal(JSON.stringify(again.doc), JSON.stringify(state.doc.toJSON()), `다시 읽은 문서가 달라요: ${out}`);
  return out;
}

for (const book of [false, true]) {
  const manager = getMarkdownManager({ book });
  const label = book ? "교재" : "일반";

  test(`${label}: 문장부호로 시작하는 서식 앞에 글자를 바로 쳐도 서식이 풀리지 않는다`, () => {
    for (const [md, find] of [
      ["추정한 내용에는 **(추정)** 을 붙였다.\n", "내용에는 "],
      ["a **(b)** c\n", "a "],
      ["가나 **“인용”** 다\n", "가나 "],
      ["see ~~(x)~~ end\n", "see "],
      ["see *(x)* end\n", "see "],
      ["see **`c`** end\n", "see "],
    ]) {
      const out = typeAndSave(manager, md, find, "X");
      // 교재 변환기는 일부 모양(홑 물결 등)을 다르게 읽으므로, 다시 읽어 같은 문서인지(typeAndSave)만 본다
      if (!book) assert.ok(/<(strong|em|del)>/.test(out), out);
    }
  });

  test(`${label}: 닫는 기호 바로 뒤에 글자를 쳐도 같다`, () => {
    typeAndSave(manager, "a **(b)** c\n", "(b)", "X");
    const out = typeAndSave(manager, "a **b)** c\n", "c", "X");
    assert.ok(out.includes("**b)**"), out);
  });

  test(`${label}: 기호로 읽히는 서식은 그대로 ** 기호로 쓴다`, () => {
    assert.equal(typeAndSave(manager, "a **굵게** c\n", "a ", "X"), "a X**굵게** c\n");
    assert.equal(typeAndSave(manager, "a **(b)** c\n", "(b)", "X"), "a **(b)X** c\n");
    assert.equal(typeAndSave(manager, "a (**b**) c\n", "(", "X"), "a (X**b**) c\n");
  });

  test(`${label}: <strong>·<em>·<del> 태그는 서식으로 읽고 고치지 않으면 그대로 저장한다`, () => {
    const md = "a <strong>(b)</strong> c <em>(d)</em> <del>(e)</del>\n";
    const loaded = markdownToLoadedDoc(md, manager, schema);
    assert.equal(loaded.rawCount, 0);
    const marks = loaded.doc.content[0].content.flatMap((node) => (node.marks || []).map((mark) => mark.type));
    assert.deepEqual(marks, ["bold", "italic", "strike"]);
    assert.equal(editorDocToMarkdown(loaded.doc, manager, loaded.baseline), md);
  });
}
