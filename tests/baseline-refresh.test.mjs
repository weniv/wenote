// 함께 쓰는 문서의 대응표를 입력이 잠잠할 때 만든다 (editor/lib/baselineRefresh.js, 2026-11-10)
// 전에는 협업 서버가 저장할 때마다 저장본을 통째로 다시 읽어, 긴 문서에서 치던 글자가 늦게 찍혔다.
import assert from "node:assert/strict";
import test from "node:test";
import { createBaselineRefresher } from "../editor/lib/baselineRefresh.js";

// 손으로 돌리는 시계와 타이머
const harness = ({ buildCost = 0, ...options } = {}) => {
  let time = 1_000_000;
  let lastInput = 0;
  let composing = false;
  let nextId = 1;
  const timers = new Map();
  const built = [];
  const refresher = createBaselineRefresher({
    build: (markdown) => {
      built.push({ markdown, at: time });
      time += buildCost;
    },
    state: () => ({ composing, idleMs: time - lastInput }),
    now: () => time,
    setTimer: (fn, ms) => {
      const id = nextId++;
      timers.set(id, { fn, at: time + ms });
      return id;
    },
    clearTimer: (id) => timers.delete(id),
    ...options,
  });
  const advance = (ms) => {
    const end = time + ms;
    for (;;) {
      const due = [...timers].filter(([, timer]) => timer.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!due) break;
      timers.delete(due[0]);
      time = Math.max(time, due[1].at);
      due[1].fn();
    }
    time = Math.max(time, end);
  };
  return {
    refresher,
    built,
    advance,
    type: () => (lastInput = time),
    compose: (value) => (composing = value),
    get timers() {
      return timers.size;
    },
  };
};

test("첫 저장본은 바로 대응표로 만든다 (문서를 열 때)", () => {
  const h = harness();
  assert.equal(h.refresher.push("첫 저장본"), true);
  assert.deepEqual(h.built.map((item) => item.markdown), ["첫 저장본"]);
  assert.equal(h.refresher.waiting, false);
});

test("치는 동안 온 저장본은 읽지 않고, 입력이 잠잠해지면 마지막 것 하나만 읽는다", () => {
  const h = harness();
  h.refresher.push("1");
  // 0.3초마다 치면서 저장본이 세 번 온다
  for (const markdown of ["2", "3", "4"]) {
    for (let i = 0; i < 6; i += 1) {
      h.type();
      h.advance(300);
    }
    assert.equal(h.refresher.push(markdown), false);
  }
  h.type();
  assert.deepEqual(h.built.map((item) => item.markdown), ["1"]);
  h.advance(1100);
  assert.deepEqual(h.built.map((item) => item.markdown), ["1"], "마지막 입력 뒤 1.2초가 안 됐다");
  h.advance(200);
  assert.deepEqual(h.built.map((item) => item.markdown), ["1", "4"], "가운데 저장본(2·3)은 건너뛴다");
  assert.equal(h.timers, 0);
});

test("읽기만 하는 사람은 저장본이 온 뒤 곧 읽는다", () => {
  const h = harness();
  h.refresher.push("1");
  h.advance(5000);
  h.refresher.push("2");
  h.advance(1200);
  assert.deepEqual(h.built.map((item) => item.markdown), ["1", "2"]);
});

test("쉬지 않고 쳐도 15초가 지나면 한 번 읽는다", () => {
  const h = harness();
  h.refresher.push("1");
  h.refresher.push("2");
  for (let i = 0; i < 49; i += 1) {
    h.type();
    h.advance(300);
  }
  assert.deepEqual(h.built.map((item) => item.markdown), ["1"], "14.7초");
  for (let i = 0; i < 6; i += 1) {
    h.type();
    h.advance(300);
  }
  assert.deepEqual(h.built.map((item) => item.markdown), ["1", "2"]);
});

test("한글 조합 중에는 읽지 않는다", () => {
  const h = harness();
  h.refresher.push("1");
  h.compose(true);
  h.refresher.push("2");
  h.advance(5000);
  assert.deepEqual(h.built.map((item) => item.markdown), ["1"]);
  h.compose(false);
  h.advance(1200);
  assert.deepEqual(h.built.map((item) => item.markdown), ["1", "2"]);
});

test("읽는 데 오래 걸리는 긴 문서는 그 시간의 20배 안에 다시 읽지 않는다", () => {
  const h = harness({ buildCost: 700 });
  h.refresher.push("1");
  // 읽기만 하는 사람에게 저장본이 2초마다 온다
  for (let i = 2; i <= 12; i += 1) {
    h.advance(2000);
    h.refresher.push(String(i));
  }
  h.advance(20000);
  const gaps = h.built.slice(1).map((item, index) => item.at - h.built[index].at);
  assert.ok(gaps.length >= 1 && gaps.every((gap) => gap >= 14000), `읽은 간격 ${gaps.join(", ")}ms`);
  assert.equal(h.built.at(-1).markdown, "12", "끝에는 마지막 저장본으로 읽는다");
});

test("편집기가 사라지면 기다리던 것을 버린다", () => {
  const h = harness();
  h.refresher.push("1");
  h.refresher.push("2");
  h.refresher.cancel();
  h.advance(60000);
  assert.deepEqual(h.built.map((item) => item.markdown), ["1"]);
  assert.equal(h.timers, 0);
});
