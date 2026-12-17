// 콘텐츠 카드 '유료' 배지가 어둡게 화면에서도 읽힌다 (11/11 화면 확인: 어두운 갈색 글자가 어두운 바탕에서 대비 2.35)
// 위니버시티 어둡게(<html data-color-theme="dark">)는 html·body에 color-scheme: dark를 달고 색 토큰을 바꾼다.
// 카드 믹스인(_roomBlocks.scss)의 토큰을 쓰지 않는 색은 light-dark()로 두 화면 값을 함께 준다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import * as sass from "sass";

const components = fileURLToPath(new URL("../editor/components/", import.meta.url));
const css = sass.compileString('@use "roomBlocks" as rb;\n.card { @include rb.room-content-card; }', { loadPaths: [components] }).css;

// 위니버시티 바탕색 (FE src/styles/_theme.scss $W-background · $D-background)
const PAGE = { light: "#ffffff", dark: "#1f2123" };

const hex = (value) => {
  const m = value.trim().match(/^#([0-9a-f]{6})$/i);
  assert.ok(m, `색 값: ${value}`);
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
};
// var(--토큰, 대신 쓸 색) → 대신 쓸 색 (위니버시티는 토큰에 같은 값을 둔다)
const plain = (value) => value.trim().replace(/^var\(--[\w-]+,\s*(#[0-9a-f]{6})\)$/i, "$1");
const mix = (top, bottom, amount) => top.map((c, i) => c * amount + bottom[i] * (1 - amount));
const luminance = (rgb) =>
  rgb
    .map((c) => c / 255)
    .map((s) => (s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4))
    .reduce((sum, c, i) => sum + c * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};

const ruleOf = (selector) => css.match(new RegExp(`${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`))?.[1] || "";
const lastDeclaration = (body, property) => [...body.matchAll(new RegExp(`(?:^|;)\\s*${property}:\\s*([^;]+)`, "g"))].map((m) => m[1].trim()).pop() || "";

test("'유료' 배지 글자는 밝게·어둡게 화면 모두 바탕과 대비 4.5 이상", () => {
  const body = ruleOf(".card .room-content-card-badge.is-paid");
  assert.ok(body, "유료 배지 규칙이 있다");
  // 바탕: 카드 위에 갈색 12%
  const tint = lastDeclaration(body, "background").match(/color-mix\(in srgb, (#[0-9a-f]{6}) (\d+)%, transparent\)/i);
  assert.ok(tint, `배지 바탕: ${lastDeclaration(body, "background")}`);
  const color = lastDeclaration(body, "color");
  const pair = color.match(/^light-dark\((.+),\s*(var\([^)]*\)|#[0-9a-f]{6})\)$/i);
  const [lightText, darkText] = pair ? [pair[1], pair[2]].map(plain) : [color, color];
  for (const [theme, text] of [["light", lightText], ["dark", darkText]]) {
    const background = mix(hex(tint[1]), hex(PAGE[theme]), Number(tint[2]) / 100);
    const ratio = contrast(hex(text), background);
    assert.ok(ratio >= 4.5, `${theme} 화면 '유료' 글자 ${text}의 대비 ${ratio.toFixed(2)}`);
  }
});

test("light-dark()를 모르는 브라우저는 앞의 밝은 화면 색을 그대로 쓴다 (선언이 두 줄)", () => {
  const body = ruleOf(".card .room-content-card-badge.is-paid");
  const colors = [...body.matchAll(/(?:^|;)\s*color:\s*([^;]+)/g)].map((m) => m[1].trim());
  assert.equal(colors.length, 2, colors.join(" | "));
  assert.match(colors[0], /^#[0-9a-f]{6}$/i);
  assert.ok(colors[1].startsWith("light-dark("), colors[1]);
  assert.equal(plain(colors[1].match(/^light-dark\(([^,]+),/)[1]), colors[0]);
});
