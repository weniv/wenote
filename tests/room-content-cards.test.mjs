// 위룸 위니버시티 콘텐츠 카드 (::content[제목]{kind id}): /문제·/교재·/강의
// 노드로 읽고 원문 그대로 저장한다. 모양이 틀린 줄과 끈 편집기·교재 편집기는 전과 같다(원문으로 지킨다).
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { blockItemsFor, filterBlockItems } from "../editor/lib/blockCatalog.js";
import {
  CONTENT_CARD_KINDS,
  contentCardMarkdown,
  contentCardRef,
  escapeCardTitle,
  isContentCard,
  unescapeCardTitle,
} from "../editor/lib/contentCards.js";

const site = getMarkdownManager({ book: false, directives: true });
const plain = getMarkdownManager({ book: false });
const book = getMarkdownManager({ book: true });
const docOf = (source, manager = site) => markdownToEditorDoc(source, manager).doc;
const typesOf = (source, manager = site) => docOf(source, manager).content.map((node) => node.type);
const roundTrip = (source, manager = site) => editorDocToMarkdown(docOf(source, manager), manager).trim();
const save = (doc, manager = site) => editorDocToMarkdown(doc, manager).trim();

test("카드 다섯 종류를 노드로 읽고 그대로 저장한다", () => {
  const source = [
    '::content[더하기]{kind="algo" id="basic100-1"}',
    "",
    '::content[공급업체 전체 보기]{kind="sql" id="sql-basic-1"}',
    "",
    '::content[파이썬 베이스캠프]{kind="book" id="12"}',
    "",
    '::content[3.2 리스트]{kind="section" id="345"}',
    "",
    '::content[무료 파이썬]{kind="vod" id="1100"}',
  ].join("\n");
  const doc = docOf(source);
  assert.deepEqual(doc.content.map((node) => node.type), Array(5).fill("contentCardBlock"));
  assert.deepEqual(doc.content.map((node) => ({ ...node.attrs })), [
    { kind: "algo", id: "basic100-1", title: "더하기" },
    { kind: "sql", id: "sql-basic-1", title: "공급업체 전체 보기" },
    { kind: "book", id: "12", title: "파이썬 베이스캠프" },
    { kind: "section", id: "345", title: "3.2 리스트" },
    { kind: "vod", id: "1100", title: "무료 파이썬" },
  ]);
  assert.equal(roundTrip(source), source);
});

test("카드 앞뒤 글과 섞여도 제자리에 남는다", () => {
  const source = ["이번 주 문제", "", '::content[더하기]{kind="algo" id="basic100-1"}', "", "- 다 풀면 인증하기"].join("\n");
  assert.deepEqual(typesOf(source), ["paragraph", "contentCardBlock", "bulletList"]);
  assert.equal(roundTrip(source), source);
});

test("제목의 대괄호·강조 기호는 \\로 지켜 저장하고 다시 읽으면 그대로다", () => {
  const doc = { type: "doc", content: [{ type: "contentCardBlock", attrs: { kind: "algo", id: "best20-3", title: "배열 a[0]와 *별*_밑줄_" } }] };
  const saved = save(doc);
  assert.equal(saved, '::content[배열 a\\[0\\]와 \\*별\\*\\_밑줄\\_]{kind="algo" id="best20-3"}');
  assert.equal(docOf(saved).content[0].attrs.title, "배열 a[0]와 *별*_밑줄_");
  assert.equal(unescapeCardTitle(escapeCardTitle("a\\b [c]")), "a\\b [c]");
  assert.equal(escapeCardTitle("두 줄\n제목"), "두 줄 제목");
  assert.equal(contentCardMarkdown({ kind: "vod", id: "7", title: "" }), '::content[]{kind="vod" id="7"}');
  // 제목이 비어도 카드다
  assert.deepEqual(typesOf('::content[]{kind="vod" id="7"}'), ["contentCardBlock"]);
});

test("모양이 틀린 카드 줄은 카드로 읽지 않고 원문 그대로 지킨다", () => {
  const broken = [
    '::content[가짜]{kind="evil" id="1"}',
    '::content[번호 없음]{kind="book"}',
    '::content[알고리즘에 SQL]{kind="algo" id="sql-basic-1"}',
    '::content[숫자 아님]{kind="vod" id="abc"}',
    '::content[다른 속성]{kind="book" id="1" href="https://evil.test"}',
  ];
  for (const line of broken) {
    assert.ok(!typesOf(line).includes("contentCardBlock"), line);
    assert.equal(roundTrip(line), line);
  }
});

test("끈 편집기(블로그·게시판)·교재 편집기에서는 카드가 아니다", () => {
  const source = '::content[더하기]{kind="algo" id="basic100-1"}';
  assert.ok(!typesOf(source, plain).includes("contentCardBlock"));
  assert.ok(!typesOf(source, book).includes("contentCardBlock"));
  assert.equal(roundTrip(source, book), source);
  const schema = getSchema(createEditorExtensions({ book: false }));
  assert.equal(schema.nodes.contentCardBlock, undefined);
  // 협업 서버도 같은 확장으로 스키마를 만든다: 위룸 스키마에는 있어야 한다
  assert.ok(getSchema(createEditorExtensions({ directives: true, undoRedo: false })).nodes.contentCardBlock);
});

test("종류·번호 규칙 (BE weroom CONTENT_CARD_REF_PATTERNS와 같다)", () => {
  assert.ok(isContentCard("algo", "basic100-1"));
  assert.ok(!isContentCard("algo", "sql-basic-1"));
  assert.ok(isContentCard("sql", "sql-join-12"));
  assert.ok(!isContentCard("sql", "basic100-1"));
  assert.ok(isContentCard("book", "12") && isContentCard("section", 345) && isContentCard("vod", "1100"));
  // 교재는 주소(slug)로도 가리키므로 "1e3"은 교재 주소 모양이다 (room-content-card-address.test.mjs). 강의는 번호뿐
  assert.ok(!isContentCard("book", "0") && !isContentCard("vod", "1e3") && !isContentCard("vod", "-1"));
  assert.ok(!isContentCard("toString", "1") && !isContentCard("", ""));
  assert.equal(contentCardRef({ kind: "book", id: "12" }), "book:12");
  assert.deepEqual(Object.keys(CONTENT_CARD_KINDS), ["algo", "sql", "book", "section", "vod"]);
  assert.equal(CONTENT_CARD_KINDS.algo.done, "푼 사람");
  assert.equal(CONTENT_CARD_KINDS.section.done, "읽은 사람");
  assert.equal(CONTENT_CARD_KINDS.vod.done, "끝낸 사람");
});

test("슬래시 /문제는 고르기를 주는 위룸에서만 보이고 고르기 창을 연다. /교재·/강의는 메뉴에서 뺐다 ()", () => {
  const keys = (options) => blockItemsFor(options).map((item) => item.key);
  assert.ok(keys({ isBook: false, site: true, content: true }).includes("problemCard"));
  for (const options of [{ isBook: false, site: true }, { isBook: false }, { isBook: true }]) assert.ok(!keys(options).includes("problemCard"));
  for (const options of [{ isBook: false, site: true, content: true }, { isBook: true }]) {
    assert.ok(!keys(options).includes("bookCard"));
    assert.ok(!keys(options).includes("vodCard"));
  }
  const items = blockItemsFor({ isBook: false, site: true, content: true });
  // 웹 공개용 묶음이 아니라 보통 블록이다
  assert.ok(!items.find((item) => item.key === "problemCard").group);
  assert.equal(filterBlockItems(items, "문제")[0].key, "problemCard");
  // '강의'·'교재'로 찾으면 카드가 아니라 임베드 등 다른 블록이 나온다
  assert.ok(!filterBlockItems(items, "강의").some((item) => item.key.endsWith("Card")));
  const asked = [];
  items.find((item) => item.key === "problemCard").insert({ marker: true }, { pickContent: (group) => asked.push(group) });
  assert.deepEqual(asked, ["problem"]);
});
