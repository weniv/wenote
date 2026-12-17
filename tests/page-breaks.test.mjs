// 쪽 윤곽의 쪽 나눔(pageBreaks.js): 브라우저 없이 블록 위치만 흉내 낸 가짜 화면으로 검사한다.
// 쪽 나눔 자리마다 밀어 내릴 요소(anchor)가 있어야 한다. 없으면 쪽 수만 늘고 뒤의 글이 종이 아래 여백과 종이 사이에 그려진다.
import assert from "node:assert/strict";
import test from "node:test";
import { computePageBreaks } from "../desktop/renderer/page/pageBreaks.js";

const STYLE = {
  display: "block",
  position: "static",
  breakBefore: "auto",
  breakAfter: "auto",
  breakInside: "auto",
  lineHeight: "20px",
  widows: "2",
  orphans: "2",
  marginTop: "0px",
  paddingTop: "0px",
  borderTopWidth: "0px",
};

/** 가짜 요소: top·height는 root 위에서 잰 위치(px), lines는 글줄 [top, bottom] */
const el = (tagName, { top = 0, height = 0, style = {}, lines = [], children = [], text = "" } = {}) => {
  const node = {
    tagName,
    text,
    style: { ...STYLE, ...style },
    lines,
    children,
    parentElement: null,
    getBoundingClientRect: () => ({ top, bottom: top + height, height }),
    hasAttribute: () => false,
    get previousElementSibling() {
      const siblings = this.parentElement?.children || [];
      return siblings[siblings.indexOf(this) - 1] || null;
    },
    closest(tag) {
      for (let current = this; current; current = current.parentElement) if (current.tagName === tag.toUpperCase()) return current;
      return null;
    },
    querySelector() {
      // tr:not([data-page-gap])만 쓴다: 첫 행
      const stack = [...this.children];
      while (stack.length) {
        const next = stack.shift();
        if (next.tagName === "TR") return next;
        stack.unshift(...next.children);
      }
      return null;
    },
  };
  children.forEach((child) => {
    child.parentElement = node;
  });
  return node;
};

const documentFor = (root) => {
  const doc = {
    defaultView: { getComputedStyle: (node) => node.style },
    createRange: () => {
      let target = null;
      return {
        selectNodeContents: (node) => {
          target = node;
        },
        getClientRects: () => (target?.lines || []).map(([top, bottom]) => ({ top, bottom, height: bottom - top })),
        setStart() {},
        setEnd() {},
      };
    },
    createTreeWalker: () => ({ nextNode: () => null }),
  };
  const attach = (node) => {
    node.ownerDocument = doc;
    node.children.forEach(attach);
  };
  attach(root);
  return root;
};

const rootOf = (children) => documentFor(el("DIV", { top: 0, height: 10000, children }));
// 한 쪽 본문 높이: 인쇄처럼 올림한 101px에서 1px을 덜 채워, 100px까지 들어간다
const PAGE = 100.4;

test("글줄은 쪽에 들고 상자만 쪽 끝을 넘으면, 다음 블록을 밀어 내릴 자리로 삼는다", () => {
  const before = el("P", { top: 0, height: 80, lines: [[0, 20], [20, 40], [40, 60], [60, 80]], text: "앞" });
  // 문서 링크 블록처럼 안쪽 여백이 있어 상자(81~101)가 쪽 끝(100)을 1px 넘는다. 글줄(84~98)은 쪽 안이다.
  const link = el("P", { top: 81, height: 20, style: { lineHeight: "14px" }, lines: [[84, 98]], text: "링크" });
  const after = el("P", { top: 109, height: 20, lines: [[109, 129]], text: "뒤" });
  const breaks = computePageBreaks(rootOf([before, link, after]), PAGE);
  assert.equal(breaks.length, 1);
  assert.equal(breaks[0].anchor?.type, "block");
  assert.equal(breaks[0].anchor.element, after);
  assert.equal(breaks[0].y, 109);
});

test("표: 칸 너비 정의(colgroup)는 세지 않고 행 사이에서 나눈다. 머리 행은 첫 행과 함께 넘긴다", () => {
  const rows = Array.from({ length: 8 }, (_, index) =>
    el("TR", { top: 10 + index * 30, height: 30, style: { display: "table-row" }, children: [el(index === 0 ? "TH" : "TD")] })
  );
  const colgroup = el("COLGROUP", { top: 10, height: 240, style: { display: "table-column-group" }, children: [el("COL", { style: { display: "table-column" } })] });
  const tbody = el("TBODY", { top: 10, height: 240, style: { display: "table-row-group" }, children: rows });
  const table = el("TABLE", { top: 10, height: 240, style: { display: "table" }, children: [colgroup, tbody] });
  const breaks = computePageBreaks(rootOf([el("P", { top: 0, height: 10, lines: [[0, 10]] }), table]), PAGE);
  assert.ok(breaks.length >= 3);
  assert.ok(breaks.every((item) => item.anchor), "모든 쪽 나눔에 밀어 내릴 자리가 있다");
  // 한 쪽보다 큰 표는 인쇄처럼 먼저 다음 쪽으로 통째로 넘긴 뒤 행 사이에서 나눈다
  assert.equal(breaks[0].anchor.type, "block");
  assert.equal(breaks[0].anchor.element, table);
  assert.ok(breaks.slice(1).every((item) => item.anchor.type === "row"));
  // 머리 행(0)만 앞 쪽에 남지 않는다
  assert.ok(breaks.every((item) => item.anchor.element !== rows[1]));
});

test("표가 쪽 끝에서 시작하면 첫 행 앞이 아니라 표를 통째로 넘긴다", () => {
  const rows = Array.from({ length: 3 }, (_, index) =>
    el("TR", { top: 70 + index * 30, height: 30, style: { display: "table-row" }, children: [el(index === 0 ? "TH" : "TD")] })
  );
  const tbody = el("TBODY", { top: 70, height: 90, style: { display: "table-row-group" }, children: rows });
  const table = el("TABLE", { top: 70, height: 90, style: { display: "table" }, children: [tbody] });
  const wrapper = el("DIV", { top: 70, height: 90, children: [table] });
  const breaks = computePageBreaks(rootOf([el("P", { top: 0, height: 60, lines: [[0, 20], [20, 40], [40, 60]] }), wrapper]), PAGE);
  assert.equal(breaks[0].anchor.type, "block");
  assert.equal(breaks[0].anchor.element, wrapper);
});

test("체크 목록 항목은 체크 상자와 글을 함께 넘긴다", () => {
  const items = Array.from({ length: 6 }, (_, index) => {
    const top = index * 20;
    const label = el("LABEL", { top, height: 20, style: { display: "flex" } });
    const paragraph = el("P", { top, height: 20, lines: [[top, top + 20]] });
    const body = el("DIV", { top, height: 20, children: [paragraph] });
    return el("LI", { top, height: 20, style: { display: "flex" }, children: [label, body] });
  });
  const list = el("UL", { top: 0, height: 120, children: items });
  const breaks = computePageBreaks(rootOf([list]), PAGE);
  assert.equal(breaks.length, 1);
  assert.equal(breaks[0].anchor.element, items[5]);
});

test("쪽 첫 블록 앞에 떠 있는 그림의 자리표(display: contents)가 있어도 앞 블록 아래를 기준으로 간격을 잰다", () => {
  const before = el("P", { top: 0, height: 80, lines: [[0, 20], [20, 40], [40, 60], [60, 80]], text: "앞" });
  // 자리표는 상자가 없어 위치가 0으로 잰다. 앞 블록으로 삼으면 간격이 80px 어긋난다.
  const anchor = el("DIV", { top: 0, height: 0, style: { display: "contents" } });
  const after = el("P", { top: 90, height: 40, lines: [[90, 110], [110, 130]], text: "뒤" });
  const breaks = computePageBreaks(rootOf([before, anchor, after]), PAGE);
  assert.equal(breaks.length, 1);
  assert.equal(breaks[0].anchor.element, after);
  assert.equal(breaks[0].anchor.base, 80);
});

test("제목 다음 목록의 첫 항목을 넘기면 제목도 함께 넘긴다 (제목이 쪽 끝에 홀로 남지 않게)", () => {
  const before = el("P", { top: 0, height: 60, lines: [[0, 20], [20, 40], [40, 60]], text: "앞" });
  const heading = el("H2", { top: 64, height: 16, lines: [[64, 80]], text: "3. 본문 서술 규칙" });
  // 첫 항목은 두 줄(84~124)이라 쪽 끝(100)에 한 줄만 남길 수 없어 통째로 넘어간다
  const paragraph = el("P", { top: 84, height: 40, lines: [[84, 104], [104, 124]], text: "항목" });
  const item = el("LI", { top: 84, height: 40, style: { display: "list-item" }, children: [paragraph] });
  const list = el("UL", { top: 84, height: 40, children: [item] });
  const breaks = computePageBreaks(rootOf([before, heading, list]), PAGE);
  assert.equal(breaks.length, 1);
  assert.equal(breaks[0].y, 64);
  assert.equal(breaks[0].anchor.element, heading);
});

test("제목 2 바로 다음 제목 3과 표: 표를 넘기면 이어진 제목 둘을 함께 넘긴다 (제목 2가 쪽 끝에 홀로 남지 않게)", () => {
  const before = el("P", { top: 0, height: 40, lines: [[0, 20], [20, 40]], text: "앞" });
  const h2 = el("H2", { top: 44, height: 16, lines: [[44, 60]], text: "기반 자료" });
  const h3 = el("H3", { top: 62, height: 16, lines: [[62, 78]], text: "확정된 항목" });
  const table = el("TABLE", { top: 80, height: 60, style: { display: "table" } });
  const breaks = computePageBreaks(rootOf([before, h2, h3, table]), PAGE);
  assert.equal(breaks.length, 1);
  assert.equal(breaks[0].y, 44);
  assert.equal(breaks[0].anchor.element, h2);
});

test("한 쪽보다 큰 인용은 인쇄처럼 다음 쪽 맨 위로 넘긴 뒤 그 안의 문단 사이에서 나눈다", () => {
  const before = el("P", { top: 0, height: 60, lines: [[0, 20], [20, 40], [40, 60]], text: "앞" });
  // 문단 여덟 개(160px)짜리 인용: 쪽(100px)보다 크다
  const paragraphs = Array.from({ length: 8 }, (_, index) => el("P", { top: 60 + index * 20, height: 20, lines: [[60 + index * 20, 80 + index * 20]] }));
  const quote = el("BLOCKQUOTE", { top: 60, height: 160, style: { breakInside: "avoid" }, children: paragraphs });
  const breaks = computePageBreaks(rootOf([before, quote]), PAGE);
  // 1쪽: 앞 문단만, 2쪽: 인용 처음부터 다섯 문단, 3쪽: 나머지
  assert.equal(breaks.length, 2);
  assert.equal(breaks[0].y, 60);
  assert.equal(breaks[0].anchor.element, quote);
  assert.equal(breaks[1].anchor.element, paragraphs[5]);
  // 쪽 맨 위에서 시작하는 큰 인용은 넘기지 않고 바로 안에서 나눈다
  const atTop = computePageBreaks(rootOf([el("BLOCKQUOTE", { top: 0, height: 160, style: { breakInside: "avoid" }, children: paragraphs.map((p, i) => el("P", { top: i * 20, height: 20, lines: [[i * 20, i * 20 + 20]] })) })]), PAGE);
  assert.equal(atTop.length, 1);
  assert.equal(atTop[0].y, 100);
});

// 인쇄(Chromium)에서 잰 결과: 세 줄에 두 줄 자리 → 2 + 1, 네 줄에 세 줄 자리 → 2 + 2, 다섯 줄에 네 줄 자리 → 3 + 2,
// 한 줄 자리 → 통째로 다음 쪽
for (const [count, fit, expected] of [
  [3, 2, 2],
  [4, 3, 2],
  [5, 4, 3],
  [3, 1, 0],
]) {
  test(`글 문단 나누기: ${count}줄 문단에 ${fit}줄 자리면 앞 쪽에 ${expected}줄 (인쇄와 같게)`, () => {
    const top = 100 - fit * 20;
    const before = el("DIV", { top: 0, height: top, text: "앞" });
    const lines = Array.from({ length: count }, (_, index) => [top + index * 20, top + index * 20 + 20]);
    const paragraph = el("P", { top, height: count * 20, lines, text: "문단" });
    const breaks = computePageBreaks(rootOf([before, paragraph]), PAGE);
    assert.equal(breaks[0].y, top + expected * 20);
  });
}
