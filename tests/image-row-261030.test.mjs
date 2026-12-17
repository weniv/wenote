// 10/30 위룸 그림 줄(:::images): 그림 여러 장을 한 줄에 나란히. 읽고 그대로 저장하고, 그림을 옆에 끌어 놓으면 줄이 생기고 풀린다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { changedRangesOf, fixImageRows, IMAGE_ROW_MAX, moveImageBeside, rowsOf } from "../editor/lib/blockMove.js";

const extensions = createEditorExtensions({ undoRedo: false, directives: true });
const schema = getSchema(extensions);
const manager = getMarkdownManager({ book: false, directives: true });
const plain = getMarkdownManager({ book: false });
const docOf = (source, m = manager) => schema.nodeFromJSON(markdownToEditorDoc(source, m).doc);
const save = (doc) => editorDocToMarkdown(doc.toJSON(), manager).trim();
const roundTrip = (source) => save(docOf(source));
const typesOf = (doc) => doc.content.content.map((node) => node.type.name);
/** src가 name인 그림의 위치 */
const imageAt = (doc, name) => {
  let at = null;
  doc.descendants((node, pos) => {
    if (at === null && node.type.name === "image" && node.attrs.src === name) at = pos;
  });
  if (at === null) throw new Error(`no image ${name}`);
  return at;
};
const beside = (source, from, to, side) => {
  const doc = docOf(source);
  const state = EditorState.create({ doc });
  const tr = moveImageBeside(state, imageAt(doc, from), { target: imageAt(doc, to), side });
  return tr ? { markdown: save(tr.doc), selected: tr.selection.node?.attrs.src } : null;
};

const ROW = ":::images\n![가](a.png)\n\n![나](b.png)\n:::";

test("그림 줄: 그림만 든 :::images를 그림 줄로 읽고 그대로 저장한다", () => {
  const doc = docOf(ROW);
  assert.deepEqual(typesOf(doc), ["imageRow"]);
  assert.deepEqual(doc.firstChild.content.content.map((node) => node.attrs.src), ["a.png", "b.png"]);
  assert.equal(roundTrip(ROW), ROW);
});

test("캡션·크기 있는 그림도 그림 줄로 읽고 그대로 저장한다", () => {
  const source = ':::images\n![가](a.png "첫 캡션")\n\n<img src="b.png" alt="나" width="50%">\n\n![다](c.png)\n:::';
  const doc = docOf(source);
  assert.deepEqual(typesOf(doc), ["imageRow"]);
  const [a, b, c] = doc.firstChild.content.content;
  assert.equal(a.attrs.title, "첫 캡션");
  assert.equal(b.attrs.width, 50);
  assert.equal(c.attrs.src, "c.png");
  assert.equal(roundTrip(source), source);
});

test("빈 줄 없이 붙여 쓴 :::images는 원문 그대로 지킨다 (편집기는 그림마다 빈 줄을 쓴다)", () => {
  const source = ":::images\n![가](a.png)\n![나](b.png)\n:::";
  assert.deepEqual(typesOf(docOf(source)), ["rawMarkdown"]);
  assert.equal(roundTrip(source), source);
});

test("그림이 아닌 줄이 섞인 :::images는 보통 상자로 지킨다, 끈 편집기는 그림 줄로 읽지 않는다", () => {
  const mixed = ":::images\n![가](a.png)\n\n설명 글\n:::";
  assert.deepEqual(typesOf(docOf(mixed)), ["directiveContainer"]);
  assert.equal(roundTrip(mixed), mixed);
  assert.ok(!getSchema(createEditorExtensions({})).nodes.imageRow);
});

// 12/3 요청: "교안 편집에서 사진 2열·3열 구성이 안 된다, 위룸은 되는데" → 교재 편집기도 그림 줄을 쓴다
test("교재 편집기도 그림 줄을 읽고 그대로 저장하며, 그림을 옆에 끌어 놓으면 줄이 생긴다", () => {
  const bookSchema = getSchema(createEditorExtensions({ undoRedo: false, book: true }));
  const book = getMarkdownManager({ book: true });
  assert.ok(bookSchema.nodes.imageRow);
  const bookDoc = (source) => bookSchema.nodeFromJSON(markdownToEditorDoc(source, book).doc);
  const bookSave = (doc) => editorDocToMarkdown(doc.toJSON(), book).trim();
  const source = `:::images
![가](/images/x/a.png "첫 캡션")

![나](/images/x/b.png)

<img src="/images/x/c.png" alt="다" width="50%">
:::`;
  const doc = bookDoc(source);
  assert.deepEqual(doc.content.content.map((node) => node.type.name), ["imageRow"]);
  assert.equal(bookSave(doc), source);
  // 교재 원고의 다른 지시문 상자는 그대로 상자다
  const box = `:::div{.callout}
![가](/images/x/a.png)
:::`;
  assert.deepEqual(bookDoc(box).content.content.map((node) => node.type.name), ["directiveContainer"]);
  assert.equal(bookSave(bookDoc(box)), box);
  // 그림을 다른 그림 오른쪽에 끌어 놓기
  const two = bookDoc(`![가](a.png)

![나](b.png)`);
  const at = (name) => {
    let pos = null;
    two.descendants((node, p) => {
      if (pos === null && node.type.name === "image" && node.attrs.src === name) pos = p;
    });
    return pos;
  };
  const tr = moveImageBeside(EditorState.create({ doc: two }), at("b.png"), { target: at("a.png"), side: "right" });
  assert.equal(bookSave(tr.doc), `:::images
![가](a.png)

![나](b.png)
:::`);
});

test("토글 안 그림 줄은 바깥 콜론을 길게 써서 공개 화면에서도 같은 구조다", () => {
  const source = "::::toggle[사진]\n:::images\n![가](a.png)\n\n![나](b.png)\n:::\n::::";
  const doc = docOf(source);
  assert.deepEqual(doc.firstChild.content.content.map((node) => node.type.name), ["toggleSummary", "imageRow"]);
  assert.equal(roundTrip(source), source);
});

test("그림 줄 안 그림은 각각 행이다 (핸들·고르기·끌기 단위)", () => {
  const doc = docOf(`앞\n\n${ROW}`);
  assert.deepEqual(
    rowsOf(doc).map((row) => row.node.type.name),
    ["paragraph", "image", "image"]
  );
});

test("그림을 다른 그림 오른쪽에 놓으면 둘이 그림 줄이 되고 옮긴 그림이 골라져 있다", () => {
  const result = beside("![가](a.png)\n\n가운데 글\n\n![나](b.png)", "b.png", "a.png", "right");
  assert.equal(result.markdown, ":::images\n![가](a.png)\n\n![나](b.png)\n:::\n\n가운데 글");
  assert.equal(result.selected, "b.png");
  assert.equal(beside("![가](a.png)\n\n![나](b.png)", "b.png", "a.png", "left").markdown, ":::images\n![나](b.png)\n\n![가](a.png)\n:::");
});

test("그림 줄의 그림 옆에 놓으면 그 줄의 그 자리에 들어간다", () => {
  const source = `${ROW}\n\n![다](c.png)`;
  assert.equal(beside(source, "c.png", "a.png", "right").markdown, ":::images\n![가](a.png)\n\n![다](c.png)\n\n![나](b.png)\n:::");
  assert.equal(beside(source, "c.png", "a.png", "left").markdown, ":::images\n![다](c.png)\n\n![가](a.png)\n\n![나](b.png)\n:::");
});

test("같은 줄 안에서는 순서만 바꾸고, 바로 옆 자리면 바뀌지 않는다", () => {
  const three = ":::images\n![가](a.png)\n\n![나](b.png)\n\n![다](c.png)\n:::";
  assert.equal(beside(three, "a.png", "c.png", "right").markdown, ":::images\n![나](b.png)\n\n![다](c.png)\n\n![가](a.png)\n:::");
  assert.equal(beside(three, "a.png", "b.png", "left"), null);
  assert.equal(beside(three, "b.png", "a.png", "right"), null);
});

test("다른 줄로 옮겨 한 장만 남은 줄은 풀린다", () => {
  const source = `${ROW}\n\n:::images\n![다](c.png)\n\n![라](d.png)\n:::`;
  assert.equal(
    beside(source, "b.png", "c.png", "right").markdown,
    "![가](a.png)\n\n:::images\n![다](c.png)\n\n![나](b.png)\n\n![라](d.png)\n:::"
  );
});

test(`한 줄에는 ${IMAGE_ROW_MAX}장까지 (꽉 찬 줄에는 다른 그림을 넣지 않는다)`, () => {
  const names = ["a", "b", "c", "d"].slice(0, IMAGE_ROW_MAX);
  const full = `:::images\n${names.map((name) => `![${name}](${name}.png)`).join("\n\n")}\n:::\n\n![밖](z.png)`;
  assert.equal(beside(full, "z.png", "a.png", "right"), null);
});

test("fixImageRows: 그림이 한 장 남은 줄을 보통 그림으로 푼다", () => {
  const doc = docOf(ROW);
  const state = EditorState.create({ doc });
  const tr = state.tr.delete(imageAt(doc, "b.png"), imageAt(doc, "b.png") + doc.nodeAt(imageAt(doc, "b.png")).nodeSize);
  assert.equal(tr.doc.firstChild.type.name, "imageRow");
  assert.equal(fixImageRows(tr), true);
  assert.equal(save(tr.doc), "![가](a.png)");
  assert.equal(fixImageRows(EditorState.create({ doc }).tr), false);
});

test("그림이 아닌 블록·같은 그림에는 옆에 놓지 않는다", () => {
  const doc = docOf("글\n\n![가](a.png)");
  const state = EditorState.create({ doc });
  assert.equal(moveImageBeside(state, 0, { target: imageAt(doc, "a.png"), side: "left" }), null);
  assert.equal(moveImageBeside(state, imageAt(doc, "a.png"), { target: imageAt(doc, "a.png"), side: "left" }), null);
  // 끈 편집기(블로그)에는 그림 줄이 없다
  const blog = getSchema(createEditorExtensions({}));
  const blogDoc = blog.nodeFromJSON(markdownToEditorDoc("![가](a.png)\n\n![나](b.png)", plain).doc);
  const blogState = EditorState.create({ doc: blogDoc });
  assert.equal(moveImageBeside(blogState, imageAt(blogDoc, "b.png"), { target: imageAt(blogDoc, "a.png"), side: "right" }), null);
});

// 11/11: 그림 줄 바로잡기 플러그인이 글자마다 문서 전체를 훑던 것(3,000블록에서 글자당 약 1ms) — 바뀐 자리에 걸친 블록만 본다
test("changedRangesOf + fixImageRows: 줄 안 그림을 지운 거래는 그 줄을 푼다 (앞에 긴 글이 있어도)", () => {
  const doc = docOf(`${"글 한 줄\n\n".repeat(50)}${ROW}\n\n끝`);
  const state = EditorState.create({ doc });
  const at = imageAt(doc, "b.png");
  const next = state.apply(state.tr.delete(at, at + doc.nodeAt(at).nodeSize));
  const ranges = changedRangesOf([state.tr.delete(at, at + doc.nodeAt(at).nodeSize)], next.doc.content.size);
  assert.ok(ranges.length >= 1 && ranges.every(([from, to]) => to - from < 10), JSON.stringify(ranges));
  const tr = next.tr;
  assert.equal(fixImageRows(tr, ranges), true);
  assert.match(save(tr.doc), /\n\n!\[가\]\(a\.png\)\n\n끝$/);
});

test("changedRangesOf: 다른 곳에 친 글자의 범위는 먼 그림 줄을 보지 않는다, 단계가 아주 많으면 null(전체)", () => {
  const doc = docOf(`처음\n\n${"글 한 줄\n\n".repeat(50)}${ROW}`);
  // 한 장만 남은 줄(바깥에서 만든 문서)을 일부러 둔다
  const lone = schema.nodes.imageRow.create(null, [doc.lastChild.firstChild]);
  const withLone = schema.nodes.doc.create(null, [...doc.content.content.slice(0, -1), lone]);
  const state = EditorState.create({ doc: withLone });
  const typing = state.tr.insertText("가", 2);
  const next = state.apply(typing);
  const ranges = changedRangesOf([typing], next.doc.content.size);
  assert.ok(ranges.every(([from, to]) => to < 20), JSON.stringify(ranges));
  assert.equal(fixImageRows(next.tr, ranges), false);
  // 범위 없이(전체) 보면 찾는다 — 범위를 좁힌 것만 다르다
  assert.equal(fixImageRows(next.tr), true);
  let many = state.tr;
  for (let i = 0; i < 201; i += 1) many = many.insertText("가", 2);
  assert.equal(changedRangesOf([many], many.doc.content.size), null);
});

test("changedRangesOf: 여러 블록을 감싸면(ReplaceAroundStep) 가운데 블록까지 범위에 든다", () => {
  const doc = docOf(`앞\n\n${ROW}\n\n뒤`);
  const state = EditorState.create({ doc });
  const range = state.doc.resolve(1).blockRange(state.doc.resolve(doc.content.size - 1));
  const tr = state.tr.wrap(range, [{ type: schema.nodes.blockquote }]);
  const ranges = changedRangesOf([tr], tr.doc.content.size);
  let rowAt = null;
  tr.doc.descendants((node, pos) => {
    if (node.type.name === "imageRow") rowAt = pos;
  });
  assert.ok(rowAt !== null);
  assert.ok(ranges.some(([from, to]) => from <= rowAt && to > rowAt), JSON.stringify({ ranges, rowAt }));
});
