// 한글 낱자 찾기(hangulSearch.js)와 슬래시 메뉴 거르기: 입력기가 조합 중인 글자·초성으로도 맞는다
import assert from "node:assert/strict";
import test from "node:test";
import { hangulToLatin, latinToJamo, matchesKorean, toChosung, toJamo } from "../editor/lib/hangulSearch.js";
import { blockItemsFor, filterBlockItems } from "../editor/lib/blockCatalog.js";

test("낱자·초성으로 푼다 (겹낱자도 나눈다)", () => {
  assert.equal(toJamo("제목"), "ㅈㅔㅁㅗㄱ");
  assert.equal(toJamo("괜찮"), "ㄱㅗㅐㄴㅊㅏㄴㅎ");
  assert.equal(toJamo("Code 표"), "code ㅍㅛ");
  assert.equal(toChosung("제목 2"), "ㅈㅁ 2");
});

test("조합 중인 글자와 초성으로도 맞는다", () => {
  assert.ok(matchesKorean("제목", "젬"));
  assert.ok(matchesKorean("제목", "제모"));
  assert.ok(matchesKorean("제목", "ㅈㅁ"));
  assert.ok(matchesKorean("표", "ㅍ"));
  assert.ok(matchesKorean("Table", "tab"));
  assert.ok(!matchesKorean("목록", "젬"));
});

test("슬래시 메뉴: '/ㅍ'·'/젬'처럼 조합 중에도 결과가 이어지고, 이름이 그 말로 시작하는 블록이 앞에 온다", () => {
  const items = blockItemsFor({ isBook: false });
  const keys = (query) => filterBlockItems(items, query).map((item) => item.key);
  assert.ok(keys("ㅍ").includes("table"));
  assert.ok(keys("표").includes("table"));
  assert.equal(keys("젬")[0], "heading1");
  assert.ok(keys("ㅈㅁ").includes("heading1"));
  // 글자 그대로 맞는 것이 먼저 (예전과 같은 결과가 앞에)
  assert.equal(keys("코드")[0], "codeBlock");
  assert.deepEqual(keys("없는말"), []);
});

test("슬래시 메뉴: 한/영을 잘못 둔 채 쳐도 맞는다 ('/gkdnl' → 하위, '/ㅗㅅㅡㅣ' → html)", () => {
  const items = blockItemsFor({ isBook: false, pages: true, htmlPages: true });
  const keys = (query) => filterBlockItems(items, query).map((item) => item.key);
  assert.equal(latinToJamo("gkdnl"), "ㅎㅏㅇㅜㅣ");
  assert.equal(hangulToLatin("ㅗㅅㅡㅣ"), "html");
  assert.equal(hangulToLatin("ㅗ싀"), "html");
  assert.ok(keys("gkdnl").includes("page"));
  assert.ok(keys("gkdn").includes("page"));
  assert.ok(keys("vy").includes("table"));
  assert.ok(keys("ㅗㅅㅡㅣ").includes("htmlPage"));
  // 바로 맞는 것이 먼저
  assert.equal(keys("코드")[0], "codeBlock");
  assert.ok(keys("table").includes("table"));
});
