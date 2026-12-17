// 홈페이지 블록 (siteBlocks/directives, 위룸): 소개 상자 :::hero · 링크 버튼 ::a[…]{.btn-link} · 하위 페이지 카드 ::subpages{.cards}
// 교재가 아닌 편집기에서도 노드로 읽고 원문 그대로 저장한다. 끈 편집기(블로그·게시판)는 전과 같다.
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { blockItemsFor, BLOCK_ITEMS, filterBlockItems } from "../editor/lib/blockCatalog.js";

const site = getMarkdownManager({ book: false, directives: true });
const plain = getMarkdownManager({ book: false });
const typesOf = (source, manager) => markdownToEditorDoc(source, manager).doc.content.map((node) => node.type);
const roundTrip = (source, manager = site) => editorDocToMarkdown(markdownToEditorDoc(source, manager).doc, manager);

const SAMPLE = [
  ":::hero",
  "# 파이썬 알고리즘 8주",
  "",
  "매주 화요일 밤 같이 풀어요.",
  ":::",
  "",
  '::a[참여 신청]{.btn-link href="https://weniversity.co.kr/study" target="_blank"}',
  "",
  "::subpages{.cards}",
  "",
].join("\n");

test("홈페이지 블록을 켜면 세 블록을 노드로 읽고 원문 그대로 저장한다", () => {
  assert.deepEqual(typesOf(SAMPLE, site), ["directiveContainer", "directiveLeaf", "subpagesBlock"]);
  const hero = markdownToEditorDoc(SAMPLE, site).doc.content[0];
  assert.equal(hero.attrs.name, "hero");
  assert.deepEqual(hero.content.map((node) => node.type), ["heading", "paragraph"]);
  assert.equal(roundTrip(SAMPLE).trim(), SAMPLE.trim());
});

test("속성 없는 ::subpages 줄은 원문 그대로 보존한다 (슬래시 메뉴는 늘 ::subpages{.cards}로 쓴다)", () => {
  assert.deepEqual(typesOf("::subpages\n", site), ["rawMarkdown"]);
  assert.equal(roundTrip("::subpages\n").trim(), "::subpages");
  assert.deepEqual(typesOf("::subpages{.cards}\n", site), ["subpagesBlock"]);
  // 이름이 다른 한 줄은 카드가 아니다
  assert.notDeepEqual(typesOf("::subpagesx\n", site), ["subpagesBlock"]);
});

test("끈 편집기(블로그·게시판)는 전처럼 원문 블록·문단으로 보존한다", () => {
  assert.ok(!typesOf(SAMPLE, plain).includes("subpagesBlock"));
  assert.ok(!typesOf(SAMPLE, plain).includes("directiveContainer"));
  assert.equal(roundTrip(SAMPLE, plain).trim(), SAMPLE.trim());
  // 교재 변환기는 따로 캐시한다 (켠 변환기와 섞이지 않는다)
  assert.notEqual(getMarkdownManager({ book: true }), site);
  assert.notEqual(plain, site);
});

test("편집기 스키마에도 같은 노드가 있다 (협업 서버도 같은 옵션으로 만들어야 저장이 깨지지 않는다)", () => {
  const on = getSchema(createEditorExtensions({ directives: true }));
  const off = getSchema(createEditorExtensions({}));
  for (const name of ["directiveContainer", "directiveLeaf", "subpagesBlock"]) assert.ok(on.nodes[name], name);
  assert.equal(off.nodes.subpagesBlock, undefined);
});

test("슬래시 메뉴: 소개·하위 페이지 카드·링크 버튼은 홈페이지 블록을 켠 곳에만 보인다", () => {
  const keys = (options) => blockItemsFor(options).map((item) => item.key);
  for (const key of ["hero", "subpages", "button"]) {
    assert.ok(keys({ isBook: false, site: true }).includes(key), key);
    assert.ok(!keys({ isBook: false }).includes(key), key);
  }
  // 교재에는 링크 버튼만 (소개·카드는 위룸 전용)
  assert.ok(keys({ isBook: true }).includes("button"));
  assert.ok(!keys({ isBook: true }).includes("hero"));
  // 콜아웃은 위룸 블록으로 연다 (room-blocks.test.mjs). 박스·HTML 실습도 2026-11-12부터 연다 (room-book-syntax-261112.test.mjs).
  // 형광펜 문단 같은 나머지 교재 블록은 슬래시 메뉴에 넣지 않는다
  assert.ok(keys({ isBook: false, site: true }).includes("box"));
  assert.ok(keys({ isBook: false, site: true }).includes("htmlPlay"));
  assert.ok(!keys({ isBook: false, site: true }).includes("highlightBlock"));
  assert.ok(BLOCK_ITEMS.find((item) => item.key === "hero").insert);
});

test("슬래시 메뉴: 소개·하위 페이지 카드는 맨 아래 '웹 공개용 블록' 칸에 따로 모이고, 링크 버튼은 보통 블록 칸에 있다", () => {
  const items = blockItemsFor({ isBook: false, site: true, pages: true, htmlPages: true });
  const firstSite = items.findIndex((item) => item.group === "site");
  assert.deepEqual(items.slice(firstSite).map((item) => item.key), ["hero", "subpages"]);
  // 링크 버튼은 칸 아래에 숨지 않는다 (맨 아래 칸에 두면 찾기 어렵다)
  assert.ok(items.findIndex((item) => item.key === "button") < firstSite);
  assert.ok(!items.find((item) => item.key === "button").group);
  assert.ok(items.slice(0, firstSite).every((item) => !item.group));
  // "/하위"를 치면 하위 문서가 먼저, 하위 HTML 문서는 그 아래, 카드는 맨 뒤 (Enter로 카드가 들어가지 않게)
  assert.deepEqual(filterBlockItems(items, "하위").map((item) => item.key), ["page", "htmlPage", "subpages"]);
  // 교재 편집기의 링크 버튼은 따로 묶지 않는다
  assert.ok(blockItemsFor({ isBook: true }).every((item) => !item.group));
});

test("일정 블록 ::calendar{page=\"…\"}: 홈페이지 블록 편집기에서 노드로 읽고 그대로 저장한다", () => {
  const source = '::calendar{page="ldwa1my11dz2"}\n';
  assert.deepEqual(typesOf(source, site), ["calendarBlock"]);
  assert.equal(markdownToEditorDoc(source, site).doc.content[0].attrs.page, "ldwa1my11dz2");
  assert.equal(roundTrip(source).trim(), source.trim());
  // 번호가 없거나 끈 편집기는 원문 그대로
  assert.ok(!typesOf("::calendar{}\n", site).includes("calendarBlock"));
  assert.notDeepEqual(typesOf(source, plain), ["calendarBlock"]);
  assert.ok(getSchema(createEditorExtensions({ directives: true })).nodes.calendarBlock);
  // 메뉴는 쓰는 곳이 일정을 만들 수 있을 때만
  assert.ok(!blockItemsFor({ isBook: false, site: true }).some((item) => item.key === "calendar"));
  assert.ok(blockItemsFor({ isBook: false, site: true, calendar: true }).some((item) => item.key === "calendar"));
});

test("목록 블록 ::db{page=\"…\"}: 홈페이지 블록 편집기에서 노드로 읽고 그대로 저장한다", () => {
  const source = '::db{page="k2m9x8db0q1a"}\n';
  assert.deepEqual(typesOf(source, site), ["dbBlock"]);
  assert.equal(markdownToEditorDoc(source, site).doc.content[0].attrs.page, "k2m9x8db0q1a");
  assert.equal(roundTrip(source).trim(), source.trim());
  // 일정 블록과 함께 써도 각자
  assert.deepEqual(typesOf('::calendar{page="ldwa1my11dz2"}\n\n' + source, site), ["calendarBlock", "dbBlock"]);
  // 번호가 없거나 끈 편집기는 원문 그대로
  assert.ok(!typesOf("::db{}\n", site).includes("dbBlock"));
  assert.notDeepEqual(typesOf(source, plain), ["dbBlock"]);
  assert.ok(getSchema(createEditorExtensions({ directives: true })).nodes.dbBlock);
  // 메뉴 '목록'은 쓰는 곳이 목록을 만들 수 있을 때만
  assert.ok(!blockItemsFor({ isBook: false, site: true }).some((item) => item.key === "db"));
  assert.ok(blockItemsFor({ isBook: false, site: true, db: true }).some((item) => item.key === "db"));
});

test("슬래시 'AI 쓰기'는 쓰는 곳이 AI 쓰기(onAiWrite)를 줄 때만 맨 위에 보인다", () => {
  assert.ok(!blockItemsFor({ isBook: false, site: true }).some((item) => item.key === "aiWrite"));
  assert.equal(blockItemsFor({ isBook: false, site: true, ai: true })[0].key, "aiWrite");
  assert.equal(filterBlockItems(blockItemsFor({ isBook: false, ai: true }), "요약")[0]?.key, "aiWrite");
  assert.equal(filterBlockItems(blockItemsFor({ isBook: false, ai: true }), "ai")[0]?.key, "aiWrite");
});

// 2026-10-27 홈페이지 UI/UX: 안내 문구가 "/링크 버튼"·"/하위 페이지 카드"라고 알려 주는데 공백에서 메뉴가 닫혔다
test("슬래시 검색어는 띄어 쓴 이름도 이어 받는다 (공백 두 칸·슬래시 없는 자리는 닫는다)", async () => {
  const { slashQueryOf } = await import("../editor/lib/slashCommand.js");
  assert.equal(slashQueryOf("/링크 버튼"), "링크 버튼");
  assert.equal(slashQueryOf("글 /하위 페이지 카드"), "하위 페이지 카드");
  assert.equal(slashQueryOf("/"), "");
  assert.equal(slashQueryOf("/링크 "), "링크 ");
  assert.equal(slashQueryOf("/링크  버튼"), null);
  assert.equal(slashQueryOf("/ 링크"), null);
  assert.equal(slashQueryOf("1/2 정도"), null);
});

test("띄어 쓴 검색어도 블록 이름으로 찾고, 한글 조합 중 글자도 이어 맞는다", () => {
  const items = blockItemsFor({ isBook: false, site: true, pages: true });
  assert.equal(filterBlockItems(items, "링크 버튼")[0]?.key, "button");
  assert.equal(filterBlockItems(items, "하위 페이지 카드")[0]?.key, "subpages");
  assert.equal(filterBlockItems(items, "링크 벝")[0]?.key, "button");
  // 글을 이어 쓰면 맞는 블록이 없다 → 메뉴가 닫힌다 (slashCommand hasMatch)
  assert.equal(filterBlockItems(items, "tmp 폴더에 저장").length, 0);
});

test("위룸 슬래시 메뉴는 교재 문법 대신 쓰임새를 보인다 (교재 편집기는 그대로)", () => {
  const room = blockItemsFor({ isBook: false, site: true });
  const book = blockItemsFor({ isBook: true });
  assert.equal(room.find((item) => item.key === "button").hint, "신청·연락 단추");
  assert.equal(room.find((item) => item.key === "callout").hint, "눈에 띄는 안내 상자");
  assert.equal(book.find((item) => item.key === "button").hint, "::a[…]{.btn-link}");
  assert.equal(book.find((item) => item.key === "callout").hint, ":::div{.callout}");
});
