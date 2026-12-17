// 그래프 블록 '자료 보고 수정하기': 칸 고치기·줄/칸 넣고 지우기·머리글 이름(x·y 따라가기)·붙여넣기 계산
import assert from "node:assert/strict";
import test from "node:test";
import { chartData, formatChartSource, parseChartSource, parseCsvText, parseDelimited, SAMPLE_CHART } from "../editor/lib/chartBlock.js";
import {
  addColumn,
  addRow,
  columnCount,
  csvCell,
  formatCsv,
  parseClipboardGrid,
  pasteGrid,
  removeColumn,
  removeRow,
  renameColumn,
  setCell,
  spliceRange,
  startTable,
  TABLE_LIMITS,
  uniqueColumnName,
} from "../editor/lib/chartTable.js";

const sample = () => {
  const { config, csv } = parseChartSource(SAMPLE_CHART);
  return { config, rows: parseCsvText(csv) };
};
// 표를 블록 글로 썼다가 다시 읽어도 같은 표인지 (CSV 글이 되돌려 읽히는지)
const roundTrip = (state) => {
  const text = formatChartSource({ config: state.config, csv: formatCsv(state.rows) });
  const parsed = parseChartSource(text);
  return { config: parsed.config, rows: parseCsvText(parsed.csv) };
};

test("CSV 글로 쓰기: 쉼표·따옴표·줄바꿈이 든 칸은 따옴표로 감싸고, 읽으면 같은 칸", () => {
  assert.equal(csvCell("가, 나"), '"가, 나"');
  assert.equal(csvCell('그는 "안녕"'), '"그는 ""안녕"""');
  assert.equal(csvCell("줄\n바꿈"), '"줄\n바꿈"');
  assert.equal(csvCell("평범"), "평범");
  const rows = [["이름", "비고"], ["가, 나", '"따옴표"'], ["다", ""]];
  assert.deepEqual(parseCsvText(formatCsv(rows)), rows);
  // 한 칸짜리 표에 탭이 든 칸이 있어도 TSV로 오해하지 않는다
  assert.deepEqual(parseCsvText(formatCsv([["a\tb"], ["c"]])), [["a\tb"], ["c"]]);
});

test("칸 고치기: 그 칸만 바뀌고 받은 표는 그대로, 줄이 모자라면 채운다", () => {
  const state = sample();
  const next = setCell(state, 2, 1, "999");
  assert.equal(next.rows[2][1], "999");
  assert.equal(state.rows[2][1], "150");
  assert.deepEqual(next.rows[1], state.rows[1]);
  // 줄바꿈·탭은 빈칸으로
  assert.equal(setCell(state, 1, 0, "가\n나\t다").rows[1][0], "가 나 다");
  // 짧은 줄은 그 칸까지 채운다
  const ragged = setCell({ config: state.config, rows: [["a", "b", "c"], ["1"]] }, 1, 2, "x");
  assert.deepEqual(ragged.rows[1], ["1", "", "x"]);
  // 한도 밖은 그대로
  assert.equal(setCell(state, 0, TABLE_LIMITS.columns, "x"), state);
  assert.equal(setCell(state, TABLE_LIMITS.rows + 1, 0, "x"), state);
  assert.deepEqual(roundTrip(next).rows, next.rows);
});

test("줄 넣기: 새 줄은 첫 칸에 '항목 N'이 적혀 글에 남고, 한도에서 멈춘다", () => {
  const state = sample();
  const added = addRow(state);
  assert.equal(added.rows.length, state.rows.length + 1);
  assert.deepEqual(added.rows.at(-1), ["항목 5", "", ""]);
  assert.deepEqual(added.focus, { row: 5, column: 0, select: true });
  // 빈 줄은 CSV 글에서 사라지지만 '항목 N'이 있어 되돌려 읽어도 줄이 남는다
  assert.equal(roundTrip(added).rows.length, added.rows.length);
  // 가운데에 넣기 (머리글 앞에는 넣지 않는다)
  assert.deepEqual(addRow(state, 2).rows[2], ["항목 5", "", ""]);
  assert.deepEqual(addRow(state, 0).rows[1], ["항목 5", "", ""]);
  // 자료가 아예 없으면 시작 표
  assert.deepEqual(addRow({ config: state.config, rows: [] }).rows, [["항목", "값"], ["항목 1", "0"]]);
  assert.deepEqual(startTable({ config: state.config, rows: [] }).rows[0], ["항목", "값"]);
  // 500줄에서 멈춘다
  const full = { config: state.config, rows: [["항목", "값"], ...Array.from({ length: TABLE_LIMITS.rows }, (_, i) => [`행${i}`, String(i)])] };
  assert.equal(addRow(full), full);
});

test("줄 지우기: 머리글 줄은 지우지 않고, 자료 줄을 다 지워도 머리글은 남는다", () => {
  const state = sample();
  const next = removeRow(state, 2);
  assert.equal(next.rows.length, 4);
  assert.deepEqual(next.rows.map((row) => row[0]), ["월", "1월", "3월", "4월"]);
  assert.equal(removeRow(state, 0), state);
  assert.equal(removeRow(state, 99), state);
  let rest = state;
  for (let i = 0; i < 4; i += 1) rest = removeRow(rest, 1);
  assert.deepEqual(rest.rows, [["월", "매출", "비용"]]);
  assert.deepEqual(roundTrip(rest).rows, rest.rows);
});

test("칸(열) 넣기: 머리글은 '열 N', 줄마다 빈 칸. 한도에서 멈춘다", () => {
  const state = sample();
  const added = addColumn(state);
  assert.deepEqual(added.rows[0], ["월", "매출", "비용", "열 4"]);
  assert.deepEqual(added.rows[1], ["1월", "120", "80", ""]);
  assert.deepEqual(added.focus, { row: 0, column: 3, select: true });
  assert.deepEqual(addColumn(state, 1).rows[0], ["월", "열 4", "매출", "비용"]);
  assert.deepEqual(roundTrip(added).rows, added.rows);
  // 이미 '열 4'가 있으면 겹치지 않는 이름
  assert.deepEqual(addColumn({ config: state.config, rows: [["열 3", "열 2"], ["1", "2"]] }).rows[0], ["열 3", "열 2", "열 4"]);
  const wide = { config: state.config, rows: [Array.from({ length: TABLE_LIMITS.columns }, (_, i) => `c${i}`)] };
  assert.equal(addColumn(wide), wide);
});

test("칸(열) 지우기: 값 칸이면 설정 y에서도 빠지고, 가로축이면 x가 비어 첫 칸으로", () => {
  const state = sample();
  const noCost = removeColumn(state, 2);
  assert.deepEqual(noCost.rows[0], ["월", "매출"]);
  assert.deepEqual(noCost.rows[1], ["1월", "120"]);
  assert.deepEqual(noCost.config.y, ["매출"]);
  assert.equal(noCost.config.x, "월");
  const noAxis = removeColumn(state, 0);
  assert.equal(noAxis.config.x, "");
  assert.deepEqual(noAxis.rows[0], ["매출", "비용"]);
  // 지운 뒤에도 그래프가 그릴 수 있는 자료 (첫 칸이 가로축)
  assert.equal(chartData(noAxis.rows, noAxis.config).x, "매출");
  assert.deepEqual(chartData(noAxis.rows, noAxis.config).y, ["비용"]);
  // 마지막 한 칸은 지우지 않는다
  const single = { config: state.config, rows: [["a"], ["1"]] };
  assert.equal(removeColumn(single, 0), single);
});

test("머리글 이름 바꾸기: 설정의 x·y가 따라가서 그래프가 풀리지 않는다", () => {
  const state = sample();
  const renamed = renameColumn(state, 1, "판매액");
  assert.deepEqual(renamed.rows[0], ["월", "판매액", "비용"]);
  assert.deepEqual(renamed.config.y, ["판매액", "비용"]);
  assert.deepEqual(chartData(renamed.rows, renamed.config).y, ["판매액", "비용"]);
  const axis = renameColumn(state, 0, "달");
  assert.equal(axis.config.x, "달");
  assert.equal(chartData(axis.rows, axis.config).x, "달");
  // 설정에 없던 칸은 설정을 건드리지 않는다
  const free = renameColumn({ config: { ...state.config, y: [] }, rows: state.rows }, 1, "판매액");
  assert.deepEqual(free.config.y, []);
  // 빈 이름·같은 이름·밖의 칸은 그대로
  assert.equal(renameColumn(state, 1, "  "), state);
  assert.equal(renameColumn(state, 1, "매출"), state);
  assert.equal(renameColumn(state, 9, "x"), state);
  // 같은 이름이 앞에 또 있으면 뒤의 칸 이름을 바꿔도 설정은 첫 칸을 가리킨 채로
  const twin = renameColumn({ config: { ...state.config, y: ["값"] }, rows: [["월", "값", "값"], ["1", "2", "3"]] }, 2, "다른 값");
  assert.deepEqual(twin.config.y, ["값"]);
  // 글로 쓰고 읽어도 같은 설정
  assert.deepEqual(roundTrip(renamed).config, renamed.config);
});

test("머리글 이름이 겹치면 번호를 붙인다", () => {
  assert.equal(uniqueColumnName(["월", "매출", "비용"], 2, "매출"), "매출 (2)");
  assert.equal(uniqueColumnName(["월", "매출", "매출 (2)"], 0, "매출"), "매출 (3)");
  assert.equal(uniqueColumnName(["월", "매출"], 1, "매출"), "매출");
  assert.equal(uniqueColumnName(["월", "매출"], 1, " 새 이름 "), "새 이름");
});

test("붙여넣기: 탭·줄바꿈 칸들을 그 칸부터 펼쳐 넣고, 모자란 줄·칸은 만든다", () => {
  const state = sample();
  // 엑셀 복사 (끝 줄바꿈 한 개)
  const grid = parseClipboardGrid("1000\t900\r\n2000\t1900\r\n");
  assert.deepEqual(grid, [["1000", "900"], ["2000", "1900"]]);
  const pasted = pasteGrid(state, 1, 1, grid);
  assert.deepEqual(pasted.rows[1], ["1월", "1000", "900"]);
  assert.deepEqual(pasted.rows[2], ["2월", "2000", "1900"]);
  assert.deepEqual(pasted.rows[3], state.rows[3]);
  // 아래로 넘치면 줄을 만든다
  const longer = pasteGrid(state, 4, 0, [["5월", "1", "2"], ["6월", "3", "4"]]);
  assert.equal(longer.rows.length, 6);
  assert.deepEqual(longer.rows[5], ["6월", "3", "4"]);
  // 옆으로 넘치면 칸을 만든다 (머리글 '열 4')
  const wider = pasteGrid(state, 1, 2, [["1", "2"], ["3", "4"]]);
  assert.deepEqual(wider.rows[0], ["월", "매출", "비용", "열 4"]);
  assert.deepEqual(wider.rows[1], ["1월", "120", "1", "2"]);
  assert.deepEqual(wider.rows[4], ["4월", "140", "90", ""]);
  assert.deepEqual(roundTrip(wider).rows, wider.rows);
  // 줄 사이 빈 줄은 줄 자리를 지킨다
  assert.deepEqual(parseClipboardGrid("a\tb\n\nc\td"), [["a", "b"], [""], ["c", "d"]]);
  assert.deepEqual(pasteGrid(state, 1, 1, [["1", "2"], [""], ["3", "4"]]).rows.map((row) => row[1]), ["매출", "1", "", "3", "140"]);
  // 따옴표로 감싼 칸 안의 줄바꿈·탭은 한 칸
  assert.deepEqual(parseClipboardGrid('"가\n나"\t"다\t라"\n마\t바'), [["가\n나", "다\t라"], ["마", "바"]]);
  assert.equal(pasteGrid(state, 1, 0, [["가\n나", "x"]]).rows[1][0], "가 나");
});

test("붙여넣기: 한 칸짜리 글은 null, 탭 없이 줄바꿈이면 CSV 글, 한도를 넘기면 자른다", () => {
  assert.equal(parseClipboardGrid("1,200"), null);
  assert.equal(parseClipboardGrid("1,200\r\n"), null);
  assert.equal(parseClipboardGrid(""), null);
  assert.deepEqual(parseClipboardGrid("a,b\n1,2"), [["a", "b"], ["1", "2"]]);
  assert.deepEqual(parseClipboardGrid("가\n나\n다"), [["가"], ["나"], ["다"]]);
  const state = sample();
  const big = Array.from({ length: 700 }, (_, i) => [`행${i}`, String(i)]);
  const cut = pasteGrid(state, 1, 0, big);
  assert.equal(cut.rows.length, TABLE_LIMITS.rows + 1);
  assert.deepEqual(cut.rows.at(-1), ["행499", "499", ""]);
  const manyColumns = pasteGrid(state, 1, 0, [Array.from({ length: 50 }, (_, i) => String(i))]);
  assert.equal(columnCount(manyColumns.rows), TABLE_LIMITS.columns);
  assert.equal(pasteGrid(state, TABLE_LIMITS.rows, 0, [["x"]]).rows.at(-1)[0], "x");
  assert.equal(pasteGrid(state, TABLE_LIMITS.rows + 1, 0, [["x"]]), state);
});

test("머리글에 붙여 넣으면 이름 바꾸기로: x·y가 따라가고, 겹치는 이름은 번호, 빈 머리글 칸은 그대로", () => {
  const state = sample();
  const pasted = pasteGrid(state, 0, 0, [["달", "판매", "비용"], ["1월", "1", "2"]]);
  assert.deepEqual(pasted.rows[0], ["달", "판매", "비용"]);
  assert.equal(pasted.config.x, "달");
  assert.deepEqual(pasted.config.y, ["판매", "비용"]);
  const dup = pasteGrid(state, 0, 1, [["월", ""]]);
  assert.deepEqual(dup.rows[0], ["월", "월 (2)", "비용"]);
  assert.equal(dup.config.x, "월");
  assert.deepEqual(dup.config.y, ["월 (2)", "비용"]);
  // 이름을 맞바꿔 붙여 넣어도 설정이 한 번만 따라간다
  const swapped = pasteGrid(state, 0, 1, [["비용", "매출"]]);
  assert.deepEqual(swapped.rows[0], ["월", "비용", "매출"]);
  assert.deepEqual(swapped.config.y, ["비용", "매출"]);
});

test("자료 없는 블록에 붙여 넣으면 표가 생긴다", () => {
  const empty = { config: { type: "bar", title: "", x: "", y: [], data: "" }, rows: [] };
  const pasted = pasteGrid(empty, 0, 0, [["월", "매출"], ["1월", "10"]]);
  assert.deepEqual(pasted.rows, [["월", "매출"], ["1월", "10"]]);
});

test("parseDelimited: 빈 줄을 지키는 옵션, 기본은 지금 CSV 읽기와 같다", () => {
  assert.deepEqual(parseDelimited("a,b\n\nc,d", ","), [["a", "b"], ["c", "d"]]);
  assert.deepEqual(parseDelimited("a,b\n\nc,d", ",", { keepEmptyRows: true }), [["a", "b"], [""], ["c", "d"]]);
  assert.deepEqual(parseCsvText("a\tb\n1\t2"), [["a", "b"], ["1", "2"]]);
});

test("모든 계산은 받은 표를 바꾸지 않는다", () => {
  const state = sample();
  const snapshot = JSON.stringify(state);
  setCell(state, 1, 1, "x");
  addRow(state);
  addRow(state, 2);
  removeRow(state, 1);
  addColumn(state, 1);
  removeColumn(state, 1);
  renameColumn(state, 1, "새");
  pasteGrid(state, 1, 1, [["1", "2"], ["3", "4"]]);
  assert.equal(JSON.stringify(state), snapshot);
});

test("설정 줄(type·title)은 표를 고쳐도 그대로 지켜진다", () => {
  const state = sample();
  let next = setCell(state, 1, 1, "7");
  next = renameColumn(next, 2, "지출");
  next = addRow(next);
  const text = formatChartSource({ config: next.config, csv: formatCsv(next.rows) });
  assert.match(text, /^type: bar\ntitle: 월별 매출\nx: 월\ny: 매출, 지출\n\n월,매출,지출\n1월,7,80\n/);
  // data 설정이 있으면 formatChartSource는 CSV를 적지 않는다 (올린 파일은 표에서 못 고친다)
  const linked = formatChartSource({ config: { ...next.config, data: "https://s3.test/a.csv" }, csv: formatCsv(next.rows) });
  assert.equal(parseChartSource(linked).csv, "");
});

test("글 바꾸기는 달라진 가운데만: 같으면 null, 앞뒤는 그대로, 이모지는 쪼개지 않는다", () => {
  assert.equal(spliceRange("abc", "abc"), null);
  assert.deepEqual(spliceRange("월,매출\n1월,120", "월,매출\n1월,1200"), { from: 11, to: 11, insert: "0" });
  assert.deepEqual(spliceRange("월,매출\n1월,120\n2월,150", "월,매출\n1월,999\n2월,150"), { from: 8, to: 11, insert: "999" });
  assert.deepEqual(spliceRange("abc", ""), { from: 0, to: 3, insert: "" });
  assert.deepEqual(spliceRange("", "abc"), { from: 0, to: 0, insert: "abc" });
  assert.deepEqual(spliceRange("aXc", "aYYc"), { from: 1, to: 2, insert: "YY" });
  // 바꿔 끼운 결과가 새 글과 같다
  const cases = [["aaa", "aaaa"], ["abcabc", "abc"], ["가나다", "가다"], ["x", "y"], ["a,b\n1,2", "a,b\n1,2\n3,4"]];
  for (const [before, after] of cases) {
    const change = spliceRange(before, after);
    assert.equal(before.slice(0, change.from) + change.insert + before.slice(change.to), after, `${before} -> ${after}`);
  }
  // 😀(D83D DE00)과 😁(D83D DE01)은 앞 반쪽이 같아도 한 글자씩 통째로 바꾼다
  const change = spliceRange("a😀b", "a😁b");
  assert.deepEqual(change, { from: 1, to: 3, insert: "😁" });
  assert.equal("a😀b".slice(0, change.from) + change.insert + "a😀b".slice(change.to), "a😁b");
  // 앞 칸만 고치면 다른 칸의 글은 건드리지 않는다 (동시에 다른 칸을 고친 사람의 글과 겹쳐 쌓이지 않는다)
  const base = "월,매출\n1월,120\n2월,150";
  const mine = spliceRange(base, "월,매출\n1월,121\n2월,150");
  const theirs = spliceRange(base, "월,매출\n1월,120\n2월,155");
  assert.ok(mine.to <= theirs.from, "두 고침이 서로 다른 자리");
});
