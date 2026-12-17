// 편집 용지(F7): 용지 크기·방향·여백, HTML 문서의 @page 읽고 쓰기
import assert from "node:assert/strict";
import test from "node:test";
import {
  applyPageStyle,
  DEFAULT_PAGE_SETUP,
  describePageSetup,
  normalizePageSetup,
  pageGeometry,
  parsePageCss,
  toPageCss,
  validatePageSetup,
} from "../desktop/renderer/page/pageSetup.js";

test("기본 편집 용지는 A4 세로, 본문 크기는 용지에서 여백을 뺀 것", () => {
  const geometry = pageGeometry(DEFAULT_PAGE_SETUP);
  assert.equal(geometry.paperWidth, 210);
  assert.equal(geometry.paperHeight, 297);
  assert.equal(geometry.contentWidth, 170);
  assert.equal(geometry.contentHeight, 262);
  assert.equal(describePageSetup(DEFAULT_PAGE_SETUP), "A4 세로");
});

test("가로로 놓으면 폭과 길이가 바뀐다", () => {
  const setup = { ...DEFAULT_PAGE_SETUP, orientation: "landscape" };
  assert.deepEqual([pageGeometry(setup).paperWidth, pageGeometry(setup).paperHeight], [297, 210]);
  assert.equal(toPageCss(setup), "@page { size: A4 landscape; margin: 20mm 20mm 15mm 20mm; }");
});

test("사용자 정의 용지와 잘못된 값", () => {
  const custom = normalizePageSetup({ paper: "custom", width: 100, height: 150, margin: { top: 10, right: 10, bottom: 10, left: 10 } });
  assert.equal(custom.paper, "custom");
  assert.equal(toPageCss(custom), "@page { size: 100mm 150mm; margin: 10mm 10mm 10mm 10mm; }");
  assert.deepEqual(normalizePageSetup({ paper: "x", width: "abc", margin: { top: -5 } }).margin.top, DEFAULT_PAGE_SETUP.margin.top);
  assert.match(validatePageSetup({ ...DEFAULT_PAGE_SETUP, margin: { top: 20, bottom: 15, left: 100, right: 100 } }), /왼쪽·오른쪽/);
  assert.equal(validatePageSetup(DEFAULT_PAGE_SETUP), "");
});

test("HTML의 @page를 읽는다 (이름·길이·여백 줄임 표기)", () => {
  assert.equal(parsePageCss("<p>@page 없음</p>"), null);
  const named = parsePageCss("<style>@page { size: A4; margin: 15mm; }</style>");
  assert.equal(named.paper, "A4");
  assert.deepEqual(named.margin, { top: 15, right: 15, bottom: 15, left: 15 });
  const landscape = parsePageCss("<style>@page{size:A3 landscape;margin:1cm 2cm}</style>");
  assert.equal(landscape.paper, "A3");
  assert.equal(landscape.orientation, "landscape");
  assert.deepEqual(landscape.margin, { top: 10, right: 20, bottom: 10, left: 20 });
  const lengths = parsePageCss("<style>@page { size: 297mm 210mm; margin-left: 25mm }</style>");
  assert.equal(lengths.paper, "A4");
  assert.equal(lengths.orientation, "landscape");
  assert.equal(lengths.margin.left, 25);
});

test("HTML에 @page를 적고, 다시 적으면 바꾼다", () => {
  const html = "<!doctype html>\n<html><head><title>x</title></head><body></body></html>";
  const once = applyPageStyle(html, DEFAULT_PAGE_SETUP);
  assert.equal(once, "<!doctype html>\n<html><head><title>x</title><style data-wenote-page>@page { size: A4 portrait; margin: 20mm 20mm 15mm 20mm; }</style>\n</head><body></body></html>");
  const twice = applyPageStyle(once, { ...DEFAULT_PAGE_SETUP, orientation: "landscape" });
  assert.equal(twice.match(/data-wenote-page/g).length, 1);
  assert.equal(parsePageCss(twice).orientation, "landscape");
});

test("쪽 나눔 간격: 다음 쪽 본문이 다음 종이의 위쪽 여백 바로 아래에서 시작하도록 민다", async () => {
  const { planSpacers } = await import("../desktop/renderer/page/pageBreaks.js");
  const stride = 1146; // 종이 한 장 + 간격
  const breaks = [
    { y: 963, anchor: { type: "line", top: 963 } }, // 1쪽 문단 중간
    { y: 1831, anchor: { type: "block", top: 1831, base: 1791 } }, // 2쪽 끝: 표를 통째로 넘김 (앞 블록 아래 1791)
  ];
  const [line, block] = planSpacers(breaks, stride);
  // 줄: 963이 1146으로 가도록 183 끼운다
  assert.equal(line.size, 183);
  // 블록: 앞 블록 아래(1791 + 앞에서 민 183)에서 2292까지 위쪽 여백을 늘린다
  assert.equal(block.size, 2 * stride - (1791 + 183));
  assert.deepEqual(planSpacers([{ y: 500, anchor: null }], stride), []);
});

test("저장 전에 쪽 나눔 간격을 걷어 낸다", async () => {
  const { stripPageGaps, mergeTextNodes } = await import("../desktop/renderer/html/htmlSplice.js");
  const tree = {
    type: "element",
    tagName: "body",
    properties: {},
    children: [
      { type: "element", tagName: "section", properties: { dataPageGapMargin: "", style: "color: red; --page-gap-margin: 120px;" }, children: [] },
      { type: "element", tagName: "h2", properties: { dataPageGapMargin: "", style: "--page-gap-margin: 80px" }, children: [] },
      {
        type: "element",
        tagName: "p",
        properties: {},
        children: [
          { type: "text", value: "앞" },
          { type: "element", tagName: "span", properties: { dataPageGap: "" }, children: [] },
          { type: "text", value: "뒤" },
        ],
      },
    ],
  };
  const stripped = mergeTextNodes(stripPageGaps(tree));
  assert.deepEqual(stripped.children[0].properties, { style: "color: red;" });
  assert.deepEqual(stripped.children[1].properties, {});
  assert.deepEqual(stripped.children[2].children, [{ type: "text", value: "앞뒤" }]);
});
