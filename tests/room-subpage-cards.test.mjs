// 하위 페이지 카드 묶음 (:::subpages{.cards} … :::, 10/27 요청 피드백): 묶음 안에 넣은 페이지 블록만 카드가 된다.
// 원문 왕복, 예전 한 줄(::subpages{.cards})과의 호환·바꾸기, 끌어 넣기·빼기(blockMove), 슬래시 메뉴.
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { blockItemsFor } from "../editor/lib/blockCatalog.js";
import { dropCandidates, moveBlock, rowsOf } from "../editor/lib/blockMove.js";
import { deleteRows } from "../editor/lib/blockSelection.js";
import { hasLegacySubpages, legacySubpagesToCards, subpageCardsNode } from "../editor/lib/subpageCards.js";

const site = getMarkdownManager({ book: false, directives: true });
const plain = getMarkdownManager({ book: false });
const schema = getSchema(createEditorExtensions({ directives: true }));
const docOf = (source, manager = site) => markdownToEditorDoc(source, manager).doc;
const typesOf = (source, manager = site) => docOf(source, manager).content.map((node) => node.type);
const roundTrip = (source, manager = site) => editorDocToMarkdown(docOf(source, manager), manager).trim();

const open = (source) => {
  const result = markdownToEditorDoc(source, site);
  const doc = schema.nodeFromJSON(result.doc);
  return { state: EditorState.create({ doc }), baseline: rekeyBaseline(result.baseline, doc.toJSON()) };
};
const save = ({ state, baseline }) => editorDocToMarkdown(state.doc.toJSON(), site, baseline).trim();
const rowNamed = (doc, text) => rowsOf(doc).find((row) => row.node.textContent === text);
const gapAfter = (doc, text) => {
  const rows = rowsOf(doc);
  const index = rows.findIndex((row) => row.node.textContent === text);
  return { above: rows[index].pos, below: rows[index + 1]?.pos ?? null };
};
const drag = (opened, sourceText, gap, kind) => {
  const source = rowNamed(opened.state.doc, sourceText).pos;
  const candidate = dropCandidates(opened.state.doc, gap, source).find((item) => item.kind === kind);
  assert.ok(candidate, `${kind} 자리가 있어야 한다`);
  const tr = moveBlock(opened.state, source, candidate);
  assert.ok(tr, "옮길 수 있어야 한다");
  return { ...opened, state: opened.state.apply(tr) };
};

const CARDS = [":::subpages{.cards}", "[소개](/room/abc123)", "", "[일정](/room/def456)", ":::"].join("\n");

test("카드 묶음을 노드로 읽고 원문 그대로 저장한다 (안의 줄마다 페이지 블록 하나)", () => {
  const doc = docOf(CARDS);
  assert.deepEqual(doc.content.map((node) => node.type), ["subpageCards"]);
  const cards = doc.content[0];
  assert.deepEqual(cards.content.map((node) => node.type), ["paragraph", "paragraph"]);
  assert.equal(cards.content[0].content[0].marks[0].attrs.href, "/room/abc123");
  assert.equal(roundTrip(CARDS), CARDS);
  // 빈 묶음도 그대로
  assert.equal(roundTrip(":::subpages{.cards}\n:::"), ":::subpages{.cards}\n:::");
  assert.deepEqual(typesOf(":::subpages{.cards}\n:::\n"), ["subpageCards"]);
  // 앞뒤 글과 섞여도
  const mixed = `위 글\n\n${CARDS}\n\n아래 글`;
  assert.deepEqual(typesOf(mixed), ["paragraph", "subpageCards", "paragraph"]);
  assert.equal(roundTrip(mixed), mixed);
});

test("묶음 안에 문단이 아닌 블록이 있으면 보통 상자로 읽어 원문을 지킨다", () => {
  const odd = ":::subpages{.cards}\n## 제목\n\n[소개](/room/abc123)\n:::";
  assert.deepEqual(typesOf(odd), ["directiveContainer"]);
  assert.equal(roundTrip(odd), odd);
});

test("예전 한 줄 ::subpages{.cards}는 그대로 읽고, 끈 편집기는 전과 같다", () => {
  assert.deepEqual(typesOf("::subpages{.cards}\n"), ["subpagesBlock"]);
  assert.equal(roundTrip("::subpages{.cards}\n"), "::subpages{.cards}");
  assert.ok(!typesOf(CARDS, plain).includes("subpageCards"));
  assert.equal(roundTrip(CARDS, plain), CARDS);
  assert.ok(schema.nodes.subpageCards);
  assert.equal(getSchema(createEditorExtensions({})).nodes.subpageCards, undefined);
});

test("콜아웃 안에 든 묶음은 바깥 상자의 콜론을 하나 늘려 쓴다 (안쪽 ::: 가 바깥까지 닫지 않게)", () => {
  const inner = `::::div{.callout}\n${CARDS}\n::::`;
  const doc = docOf(inner);
  assert.equal(doc.content[0].type, "directiveContainer");
  assert.equal(doc.content[0].content[0].type, "subpageCards");
  assert.equal(roundTrip(inner), inner);
});

test("예전 한 줄을 지금 하위 페이지로 채운 묶음으로 바꾼다 (되돌리기 기록에 넣지 않음)", () => {
  const { state, baseline } = open("앞\n\n::subpages{.cards}\n\n뒤\n");
  assert.ok(hasLegacySubpages(state.doc));
  const tr = legacySubpagesToCards(state, [{ href: "/room/abc123", title: "소개" }, { href: "/room/def456", title: " " }]);
  assert.ok(tr);
  assert.equal(tr.getMeta("addToHistory"), false);
  const next = state.apply(tr);
  assert.ok(!hasLegacySubpages(next.doc));
  assert.equal(save({ state: next, baseline }), `앞\n\n:::subpages{.cards}\n[소개](/room/abc123)\n\n[제목 없음](/room/def456)\n:::\n\n뒤`);
  // 바꿀 것이 없으면 null, 하위 페이지가 없으면 빈 묶음
  assert.equal(legacySubpagesToCards(next, []), null);
  const empty = open("::subpages{.cards}\n");
  assert.equal(save({ ...empty, state: empty.state.apply(legacySubpagesToCards(empty.state, [])) }), ":::subpages{.cards}\n:::");
  assert.equal(subpageCardsNode(schema, [{ href: "/room/abc123", title: "소개" }]).childCount, 1);
});

test("페이지 블록을 끌어다 묶음 안에 넣고, 묶음 밖으로 빼낼 수 있다", () => {
  const source = `${CARDS}\n\n[회의록](/room/ghi789)\n\n끝`;
  // 넣기: 묶음의 마지막 카드 아래(병렬) 자리
  const opened = open(source);
  const inside = drag(opened, "회의록", gapAfter(opened.state.doc, "일정"), "sibling");
  assert.equal(save(inside), ":::subpages{.cards}\n[소개](/room/abc123)\n\n[일정](/room/def456)\n\n[회의록](/room/ghi789)\n:::\n\n끝");
  // 빼기: 마지막 카드를 묶음 밖(바깥)으로
  const outside = drag(inside, "회의록", gapAfter(inside.state.doc, "회의록"), "outside");
  assert.equal(save(outside), `${CARDS}\n\n[회의록](/room/ghi789)\n\n끝`);
});

test("묶음에는 페이지 블록만 들어간다 (글 문단·제목은 넣는 자리가 없다)", () => {
  const { state } = open(`## 제목\n\n그냥 글\n\n${CARDS}`);
  const gap = gapAfter(state.doc, "소개");
  for (const text of ["제목", "그냥 글"]) {
    const kinds = dropCandidates(state.doc, gap, rowNamed(state.doc, text).pos).map((item) => item.parentType);
    assert.ok(!kinds.includes("subpageCards"), text);
  }
});

test("카드를 모두 빼거나 지워도 빈 묶음이 남고, 빈 묶음 안으로 끌어 넣을 수 있다", () => {
  const one = open(":::subpages{.cards}\n[소개](/room/abc123)\n:::\n\n끝");
  const out = drag(one, "소개", gapAfter(one.state.doc, "소개"), "outside");
  assert.equal(save(out), ":::subpages{.cards}\n:::\n\n[소개](/room/abc123)\n\n끝");
  // 빈 묶음은 묶음 자체가 행이다. 아래 페이지 블록을 묶음 '하위'로 넣는다
  const rows = rowsOf(out.state.doc);
  assert.equal(rows[0].node.type.name, "subpageCards");
  const back = drag(out, "소개", { above: rows[0].pos, below: rows[1].pos }, "child");
  assert.equal(save(back), ":::subpages{.cards}\n[소개](/room/abc123)\n:::\n\n끝");
  // 고른 카드를 지워도 묶음은 남는다
  const tr = deleteRows(back.state, [rowNamed(back.state.doc, "소개").pos]);
  assert.equal(save({ ...back, state: back.state.apply(tr) }), ":::subpages{.cards}\n:::\n\n끝");
});

test("슬래시 '하위 페이지 카드'는 빈 묶음을 넣는다", () => {
  const item = blockItemsFor({ isBook: false, site: true }).find((entry) => entry.key === "subpages");
  let inserted = null;
  item.insert({ insertContent: (content) => (inserted = content) });
  assert.deepEqual(inserted, { type: "subpageCards" });
});
