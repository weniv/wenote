// 그래프 블록 (```chart): 설정 줄·CSV 읽기, 자료 고르기, SVG 그리기, 슬래시 메뉴 조건
import assert from "node:assert/strict";
import test from "node:test";
import {
  chartData,
  dataTableHtml,
  decodeCsvBytes,
  formatChartSource,
  niceTicks,
  parseChartSource,
  parseCsvText,
  renderChartHtml,
  SAMPLE_CHART,
  toNumber,
} from "../editor/lib/chartBlock.js";
import { blockItemsFor } from "../editor/lib/blockCatalog.js";
import { findCodeLanguage } from "../editor/lib/codeLanguages.js";

test("설정 줄과 CSV를 나누고, 다시 쓰면 같은 글이다", () => {
  const { config, csv } = parseChartSource(SAMPLE_CHART);
  assert.deepEqual(config, { type: "bar", title: "월별 매출", x: "월", y: ["매출", "비용"], data: "" });
  assert.match(csv, /^월,매출,비용\n1월,120,80/);
  assert.equal(formatChartSource({ config, csv }), SAMPLE_CHART);
  // 올린 CSV를 쓰면 블록 안 자료는 적지 않는다
  const linked = formatChartSource({ config: { ...config, data: "https://s3.test/weroom/a.csv" }, csv });
  assert.equal(parseChartSource(linked).config.data, "https://s3.test/weroom/a.csv");
  assert.equal(parseChartSource(linked).csv, "");
  // 모르는 종류는 막대
  assert.equal(parseChartSource("type: radar\n\na,b\n1,2").config.type, "bar");
});

test("CSV·TSV 읽기, 숫자 읽기, 엑셀 한글 CSV(EUC-KR)", () => {
  assert.deepEqual(parseCsvText('이름,값\n"가, 나",1\n'), [["이름", "값"], ["가, 나", "1"]]);
  assert.deepEqual(parseCsvText("a\tb\n1\t2"), [["a", "b"], ["1", "2"]]);
  assert.equal(toNumber("1,200"), 1200);
  assert.equal(toNumber("12.5%"), 12.5);
  assert.equal(toNumber("₩3,000"), 3000);
  assert.equal(toNumber("1월"), null);
  // "월" (EUC-KR b1 b8)
  assert.equal(decodeCsvBytes(new Uint8Array([0xbf, 0xf9])), "월");
  assert.equal(decodeCsvBytes(new TextEncoder().encode("월,값")), "월,값");
});

test("가로축·값 칸: 없으면 첫 칸과 숫자인 칸 모두", () => {
  const rows = parseCsvText("월,매출,담당,비용\n1월,10,가,5\n2월,20,나,7");
  const auto = chartData(rows, { x: "", y: [] });
  assert.equal(auto.x, "월");
  assert.deepEqual(auto.y, ["매출", "비용"]);
  assert.deepEqual(auto.series[0].values, [10, 20]);
  const picked = chartData(rows, { x: "월", y: ["비용"] });
  assert.deepEqual(picked.y, ["비용"]);
});

test("눈금은 0을 넣어 보기 좋게", () => {
  assert.deepEqual(niceTicks(0, 170), [0, 50, 100, 150, 200]);
  assert.deepEqual(niceTicks(-5, 12), [-5, 0, 5, 10, 15]);
});

test("종류마다 SVG를 그린다: 막대는 계열마다 색·범례, 원은 조각, 산점도는 숫자 가로축이 필요", () => {
  const rows = parseCsvText(parseChartSource(SAMPLE_CHART).csv);
  const bar = renderChartHtml({ config: { type: "bar", title: "월별 매출", y: [] }, rows });
  assert.ok(bar.ok);
  assert.match(bar.html, /<p class="chart-title">월별 매출<\/p>/);
  assert.equal((bar.html.match(/var\(--chart-1/g) || []).length >= 4, true);
  assert.match(bar.html, /chart-legend/);
  assert.match(bar.html, /<title>1월 · 매출: 120<\/title>/);
  for (const type of ["hbar", "stack", "line", "area", "pie", "donut"]) {
    assert.ok(renderChartHtml({ config: { type, y: [] }, rows }).ok, type);
  }
  const pie = renderChartHtml({ config: { type: "pie", y: ["매출"] }, rows });
  assert.equal((pie.html.match(/<path /g) || []).length, 4);
  const scatter = renderChartHtml({ config: { type: "scatter", y: [] }, rows });
  assert.equal(scatter.ok, false);
  const points = parseCsvText("키,몸무게\n160,50\n170,65\n180,72");
  assert.equal((renderChartHtml({ config: { type: "scatter", y: [] }, rows: points }).html.match(/<circle /g) || []).length, 3);
  // 자료가 없거나 숫자가 없으면 안내
  assert.equal(renderChartHtml({ config: { type: "bar" }, rows: [] }).ok, false);
  assert.equal(renderChartHtml({ config: { type: "bar" }, rows: parseCsvText("a,b\nx,y") }).ok, false);
});

test("글자는 이스케이프한다 (CSV에 든 태그가 그대로 들어가지 않게)", () => {
  const rows = parseCsvText('이름,값\n"<img src=x onerror=alert(1)>",3');
  const { html } = renderChartHtml({ config: { type: "bar", title: "<b>제목</b>" }, rows });
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes("<b>"));
  assert.ok(!dataTableHtml(rows).includes("<img"));
});

test("슬래시 '그래프'는 그래프 도구를 줄 때만, 언어 목록에 '그래프'", () => {
  assert.ok(!blockItemsFor({ isBook: false, site: true }).some((item) => item.key === "chart"));
  assert.ok(blockItemsFor({ isBook: false, site: true, chart: true }).some((item) => item.key === "chart"));
  assert.equal(findCodeLanguage("chart")?.label, "그래프");
});
