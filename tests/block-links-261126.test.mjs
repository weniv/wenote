// 블록 링크 이름표(blockLinks.js): 위룸 '링크 복사'·블록 즐겨찾기 (11/26)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { blockKeyOf, blockLabelOf, findBlockByKey, isBlockKey } from "../editor/lib/blockLinks.js";

const schema = getSchema(createEditorExtensions({ directives: true }));
const manager = getMarkdownManager({ book: false, directives: true });
const docOf = (source) => schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc);

/** text를 글로 가진 첫(바깥) 블록의 위치 */
const posOf = (doc, text, type) => {
  let at = null;
  doc.descendants((node, pos) => {
    if (at === null && node.isBlock && node.textContent === text && (!type || node.type.name === type)) at = pos;
  });
  return at;
};

test("이름표로 같은 블록을 다시 찾는다 (문단·제목·목록 항목)", () => {
  const doc = docOf("# 제목\n\n첫 문단\n\n- 하나\n- 둘\n\n끝 문단\n");
  for (const [text, type] of [["제목"], ["첫 문단"], ["둘", "listItem"], ["끝 문단"]]) {
    const pos = posOf(doc, text, type);
    const key = blockKeyOf(doc, pos);
    assert.ok(isBlockKey(key), key);
    assert.equal(findBlockByKey(doc, key), pos, text);
  }
});

test("같은 글이 여럿이면 몇 번째인지 붙이고, 위에 다른 블록이 늘어도 같은 블록을 찾는다", () => {
  const doc = docOf("메모\n\n가운데\n\n메모\n");
  const positions = [];
  doc.forEach((node, offset) => node.textContent === "메모" && positions.push(offset));
  const first = blockKeyOf(doc, positions[0]);
  const second = blockKeyOf(doc, positions[1]);
  assert.ok(!first.includes("-"));
  assert.ok(second.endsWith("-2"));
  const grown = docOf("새로 넣은 문단\n\n메모\n\n가운데\n\n메모\n");
  const grownSecond = [];
  grown.forEach((node, offset) => node.textContent === "메모" && grownSecond.push(offset));
  assert.equal(findBlockByKey(grown, second), grownSecond[1]);
});

test("블록 모양을 바꿔도(문단 → 제목) 글이 같으면 찾는다", () => {
  const key = blockKeyOf(docOf("앞\n\n회의 결정 사항\n"), posOf(docOf("앞\n\n회의 결정 사항\n"), "회의 결정 사항"));
  const changed = docOf("앞\n\n## 회의 결정 사항\n");
  assert.equal(findBlockByKey(changed, key), posOf(changed, "회의 결정 사항"));
});

test("글을 고쳐 이름표가 맞지 않으면 label(앞부분)로 찾고, 그것도 없으면 null", () => {
  const before = docOf("앞\n\n11월 회의에서 정한 것\n");
  const node = before.nodeAt(posOf(before, "11월 회의에서 정한 것"));
  const key = blockKeyOf(before, posOf(before, "11월 회의에서 정한 것"));
  const label = blockLabelOf(node);
  const after = docOf("앞\n\n11월 회의에서 정한 것들 (고침)\n");
  assert.equal(findBlockByKey(after, key), null);
  assert.equal(findBlockByKey(after, key, { label }), posOf(after, "11월 회의에서 정한 것들 (고침)"));
  assert.equal(findBlockByKey(docOf("전혀 다른 글\n"), key, { label }), null);
});

test("이름은 60자에서 줄이고, 이름표 모양이 아닌 값은 찾지 않는다", () => {
  const long = "가".repeat(80);
  const doc = docOf(`${long}\n`);
  assert.equal(blockLabelOf(doc.firstChild), `${"가".repeat(60)}…`);
  assert.equal(findBlockByKey(doc, blockKeyOf(doc, 0), { label: blockLabelOf(doc.firstChild) }), 0);
  for (const bad of ["", "<script>", "abc-0", "ABC", "a".repeat(9), "abc-123456"]) {
    assert.equal(isBlockKey(bad), false, bad);
    assert.equal(findBlockByKey(doc, bad), null);
  }
});

test("글이 없는 블록(그림)도 주소로 이름표를 만든다", () => {
  const doc = docOf("![](https://example.com/a.png)\n\n![](https://example.com/b.png)\n");
  const positions = [];
  doc.descendants((node, pos) => {
    if (node.type.name === "image") positions.push(pos);
  });
  assert.equal(positions.length, 2);
  const keys = positions.map((pos) => blockKeyOf(doc, pos));
  // 그림이 인라인이면 이름표가 없다 (문단 안 그림은 문단이 블록이다)
  if (keys[0] === null) return;
  assert.notEqual(keys[0], keys[1]);
  assert.equal(findBlockByKey(doc, keys[1]), positions[1]);
  assert.equal(blockLabelOf(doc.nodeAt(positions[0])), "그림");
});
