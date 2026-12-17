// 사이드바(desktop/main/sidebarLayout.cjs): 창 왼쪽 문서 목록과 탭 줄·문서 화면의 자리
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN, clampSidebarWidth, isNarrowWindow, sidebarLayout, sidebarMode } = require("../desktop/main/sidebarLayout.cjs");

const base = { width: 1400, height: 900, tabBarHeight: 38, sidebarWidth: 260 };

test("넓은 창에서 열면 옆에 붙이고, 좁은 창에서는 그 창에서 띄웠을 때만 문서 위에 뜬다", () => {
  assert.equal(sidebarMode({ ...base, open: true, overlayOpen: false }), "docked");
  assert.equal(sidebarMode({ ...base, open: false, overlayOpen: true }), null);
  assert.equal(sidebarMode({ ...base, width: 700, open: true, overlayOpen: false }), null);
  assert.equal(sidebarMode({ ...base, width: 700, open: false, overlayOpen: true }), "overlay");
});

test("옆에 붙이면 사이드바가 창 높이 전체를 쓰고 탭 줄·문서 화면은 그 오른쪽에 온다", () => {
  const layout = sidebarLayout({ ...base, mode: "docked" });
  assert.deepEqual(layout.sidebar, { x: 0, y: 0, width: 260, height: 900 });
  assert.deepEqual(layout.documents, { x: 260, y: 38, width: 1140, height: 862 });
  assert.equal(layout.inset, 260);
  assert.equal(layout.overlay, false);
});

test("숨기면 문서 화면이 창 폭 전체를 쓴다", () => {
  const layout = sidebarLayout({ ...base, mode: null });
  assert.equal(layout.sidebar, null);
  assert.deepEqual(layout.documents, { x: 0, y: 38, width: 1400, height: 862 });
  assert.equal(layout.inset, 0);
  assert.equal(sidebarLayout({ ...base, mode: "docked", reveal: 0 }).sidebar, null);
});

test("밀려 나오는 동안에는 보이는 몫만큼 왼쪽에서 나오고 문서 화면이 그만큼 비켜 준다", () => {
  const layout = sidebarLayout({ ...base, mode: "docked", reveal: 0.5 });
  assert.deepEqual(layout.sidebar, { x: -130, y: 0, width: 260, height: 900 });
  assert.deepEqual(layout.documents, { x: 130, y: 38, width: 1270, height: 862 });
  assert.equal(layout.inset, 130);
  const overlay = sidebarLayout({ ...base, width: 700, mode: "overlay", reveal: 0.25 });
  assert.deepEqual(overlay.sidebar, { x: -195, y: 0, width: 260, height: 900 });
  assert.deepEqual(overlay.documents, { x: 0, y: 38, width: 700, height: 862 });
});

test("문서 위에 뜨면 문서 화면은 그대로 창 폭 전체를 쓰고, 아주 좁으면 오른쪽에 틈을 남긴다", () => {
  const layout = sidebarLayout({ ...base, width: 700, mode: "overlay" });
  assert.equal(layout.overlay, true);
  assert.deepEqual(layout.sidebar, { x: 0, y: 0, width: 260, height: 900 });
  assert.deepEqual(layout.documents, { x: 0, y: 38, width: 700, height: 862 });
  assert.equal(layout.inset, 0);
  assert.equal(sidebarLayout({ ...base, width: 280, mode: "overlay" }).sidebar.width, 232);
});

test("문서 화면에 560px가 남지 않으면 좁은 창이다", () => {
  assert.equal(isNarrowWindow(820, 260), false);
  assert.equal(isNarrowWindow(819, 260), true);
});

test("사이드바 폭은 범위 안으로 맞추고, 잘못된 값이면 기본 폭이다", () => {
  assert.equal(clampSidebarWidth(10), SIDEBAR_MIN);
  assert.equal(clampSidebarWidth(9999), SIDEBAR_MAX);
  assert.equal(clampSidebarWidth(300.6), 301);
  assert.equal(clampSidebarWidth(undefined), SIDEBAR_DEFAULT);
  assert.equal(clampSidebarWidth(Number.NaN), SIDEBAR_DEFAULT);
});
