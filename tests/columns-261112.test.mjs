// 11/12 위룸 단 나누기(최소판): 슬래시 '2단'·'3단'은 상자 두 겹(:::div{.columns} 안 :::div{.column})으로 넣고,
// 읽고 그대로 저장한다 (새 노드가 없어 협업 서버·공개 화면·교재 렌더러가 따로 알 필요가 없다)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { BLOCK_ITEMS, blockItemsFor, columnsContent } from "../editor/lib/blockCatalog.js";
import { containerLabel } from "../editor/lib/bookSyntax.js";

const extensions = createEditorExtensions({ undoRedo: false, directives: true });
const schema = getSchema(extensions);
const manager = getMarkdownManager({ book: false, directives: true });
const docOf = (source) => schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc);
const save = (doc) => editorDocToMarkdown(doc.toJSON(), manager).trim();

const TWO = "::::div{.columns}\n:::div{.column}\n왼쪽 글\n:::\n\n:::div{.column}\n오른쪽 글\n:::\n::::";

test("2단 상자를 바깥 상자 하나·단 상자 둘로 읽고 그대로 저장한다", () => {
  const doc = docOf(TWO);
  assert.equal(doc.childCount, 1);
  const outer = doc.firstChild;
  assert.equal(outer.type.name, "directiveContainer");
  assert.equal(outer.attrs.attrs, "{.columns}");
  assert.deepEqual(outer.content.content.map((node) => [node.type.name, node.attrs.attrs, node.textContent]), [
    ["directiveContainer", "{.column}", "왼쪽 글"],
    ["directiveContainer", "{.column}", "오른쪽 글"],
  ]);
  assert.equal(save(doc), TWO);
});

test("슬래시로 넣는 2단·3단: 빈 단 수만큼, 저장하면 바깥 울타리가 한 겹 길다", () => {
  for (const count of [2, 3]) {
    const doc = schema.nodeFromJSON({ type: "doc", content: [columnsContent(count)] });
    const outer = doc.firstChild;
    assert.equal(outer.childCount, count);
    outer.forEach((column) => assert.equal(column.attrs.attrs, "{.column}"));
    const markdown = save(doc);
    assert.ok(markdown.startsWith("::::div{.columns}\n:::div{.column}"), markdown);
    assert.ok(markdown.endsWith(":::\n::::"), markdown);
    // 다시 읽어도 같은 모양
    assert.equal(save(docOf(markdown)), markdown);
  }
});

test("단 안에 콜아웃 같은 상자가 들어가도 울타리가 겹친 깊이만큼 늘어 그대로 읽힌다", () => {
  const source = ":::::div{.columns}\n::::div{.column}\n:::div{.callout}\n안내\n:::\n::::\n\n::::div{.column}\n글\n::::\n:::::";
  const doc = docOf(source);
  assert.equal(doc.firstChild.firstChild.firstChild.attrs.attrs, "{.callout}");
  assert.equal(save(doc), source);
});

test("슬래시 메뉴 '2단'·'3단'은 위룸과 교재에서 (12/3부터 교재도), 상자 이름표는 사람 말로", () => {
  const items = BLOCK_ITEMS.filter((item) => item.key === "columns2" || item.key === "columns3");
  assert.deepEqual(items.map((item) => item.label), ["2단", "3단"]);
  const keysOf = (options) => blockItemsFor(options).map((item) => item.key).filter((key) => key.startsWith("columns"));
  assert.deepEqual(keysOf({ isBook: false, site: true }), ["columns2", "columns3"]);
  assert.deepEqual(keysOf({ isBook: true }), ["columns2", "columns3"]);
  // 블로그·게시판(지시문을 그리지 못하는 공개 화면)과 wenote 앱에는 없다
  assert.deepEqual(keysOf({ isBook: false }), []);
  assert.match(containerLabel("div", "{.columns}"), /^단 나누기/);
  assert.match(containerLabel("div", "{.column}"), /^단 /);
});
