// 글머리 기호(-, *, +)를 목록마다 기억한다: 기호가 다른 목록이 붙어 있어도 원문 블록이 아니라 편집할 수 있는 목록으로 연다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";

const manager = getMarkdownManager({ book: false });
const schema = getSchema(createEditorExtensions({}));

const load = (source) => {
  const result = markdownToEditorDoc(source, manager);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  return { ...result, doc, baseline: rekeyBaseline(result.baseline, doc) };
};
const itemText = (list, index) => list.content[index].content[0].content[0];

test("기호가 다른 목록이 붙어 있으면 두 목록으로 열고, 고치지 않으면 그대로 저장한다", () => {
  for (const source of ["- a\n- b\n* c\n* d\n", "* a\n+ b\n- c\n", "- 하나\n\n* 둘\n\n+ 셋\n"]) {
    const { doc, rawCount, baseline } = load(source);
    assert.equal(rawCount, 0, source);
    assert.ok(doc.content.every((node) => node.type === "bulletList"), source);
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
  }
});

test("* 목록의 항목을 고치거나 더해도 * 기호로 쓰고, 앞 목록과 합쳐지지 않는다", () => {
  const source = "- a\n- b\n* c\n* d\n";
  const { doc, baseline } = load(source);
  const second = doc.content[1];
  assert.equal(second.attrs.marker, "*");
  itemText(second, 0).text = "c 고침";
  second.content.push(JSON.parse(JSON.stringify(second.content[1])));
  itemText(second, 2).text = "e";
  assert.equal(editorDocToMarkdown(doc, manager, baseline), "- a\n- b\n* c 고침\n* d\n* e\n");
  // 기억한 기호 없이 처음부터 다시 써도(전체 직렬화) 두 목록으로 남는다
  assert.equal(manager.serialize(doc), "- a\n- b\n\n* c 고침\n* d\n* e");
});

test("기호가 다른 두 목록 사이 블록을 지워도 두 목록은 합쳐지지 않고 문서를 다시 쓰지 않는다", () => {
  const source = "1. 첫째\n\n- 가\n- 나\n\n사이 문단\n\n* 다\n* 라\n\n끝 문단 *강조* 그대로\n";
  const { doc, baseline } = load(source);
  doc.content.splice(2, 1);
  assert.equal(editorDocToMarkdown(doc, manager, baseline), "1. 첫째\n\n- 가\n- 나\n\n* 다\n* 라\n\n끝 문단 *강조* 그대로\n");
});

test("하위 목록도 제 기호를 지키고, 느슨한 목록(빈 줄)·새 목록은 그대로", () => {
  const source = "- 위\n  * 아래 하나\n  * 아래 둘\n- 위 둘\n";
  const { doc, baseline, rawCount } = load(source);
  assert.equal(rawCount, 0);
  const inner = doc.content[0].content[0].content[1];
  assert.equal(inner.attrs.marker, "*");
  itemText(inner, 1).text = "아래 둘 고침";
  assert.equal(editorDocToMarkdown(doc, manager, baseline), "- 위\n  * 아래 하나\n  * 아래 둘 고침\n- 위 둘\n");

  const loose = "+ 하나\n\n+ 둘\n";
  const looseDoc = load(loose);
  itemText(looseDoc.doc.content[0], 1).text = "둘 고침";
  assert.equal(editorDocToMarkdown(looseDoc.doc, manager, looseDoc.baseline), "+ 하나\n\n+ 둘 고침\n");

  // 편집 화면에서 새로 만든 목록(기호 정보 없음)은 "-"
  const fresh = { type: "doc", content: [{ type: "bulletList", content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "새" }] }] }] }] };
  assert.equal(manager.serialize(schema.nodeFromJSON(fresh).toJSON()), "- 새");
});

test("번호 뒤 기호(1. / 1))도 목록마다 기억해, 붙어 있는 두 번호 목록을 편집할 수 있다", () => {
  const source = "1. 하나\n2. 둘\n1) 가\n2) 나\n";
  const { doc, rawCount, baseline } = load(source);
  assert.equal(rawCount, 0);
  assert.deepEqual(doc.content.map((node) => node.attrs.delimiter), [".", ")"]);
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
  const second = doc.content[1];
  second.content.push(JSON.parse(JSON.stringify(second.content[1])));
  itemText(second, 2).text = "다";
  assert.equal(editorDocToMarkdown(doc, manager, baseline), "1. 하나\n2. 둘\n1) 가\n2) 나\n3) 다\n");
  assert.equal(manager.serialize(doc), "1. 하나\n2. 둘\n\n1) 가\n2) 나\n3) 다");
  // 느슨한 번호 목록(빈 줄)도 같다
  const loose = load("1) 가\n\n   본문\n\n2) 나\n");
  assert.equal(loose.rawCount, 0);
  assert.equal(manager.serialize(loose.doc), "1) 가\n\n   본문\n\n2) 나");
});

test("번호 뒤 기호가 \")\"인 목록은 편집 화면에도 data-delimiter로 알린다 (\"1)\"로 보이게)", () => {
  const { doc } = load("1) 가\n2) 나\n");
  const node = schema.nodeFromJSON(doc.content[0]);
  const [, attrs] = node.type.spec.toDOM(node);
  assert.equal(attrs["data-delimiter"], ")");
  const plain = schema.nodeFromJSON(load("1. 가\n").doc.content[0]);
  assert.equal(plain.type.spec.toDOM(plain)[1]["data-delimiter"], undefined);
});
