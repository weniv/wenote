import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_DOC_STYLE, docStyleToCss, hasDocStyle, normalizeDocStyle } from "../desktop/renderer/style/docStyle.js";

test("an untouched document style produces no CSS, so nothing changes", () => {
  assert.equal(hasDocStyle(DEFAULT_DOC_STYLE), false);
  assert.equal(docStyleToCss(DEFAULT_DOC_STYLE), "");
  assert.equal(docStyleToCss(null), "");
});

test("only listed values survive normalization (settings file is not trusted)", () => {
  const style = normalizeDocStyle({
    h1: { font: "myeongjo", size: 24, weight: "bold", color: "navy", spaceBefore: 12, spaceAfter: 999 },
    h2: { font: "comic-sans", size: 17, color: "#ff0000" },
    body: { size: 12, spaceBefore: 8 },
  });
  assert.deepEqual(style.h1, { font: "myeongjo", size: 24, weight: "bold", color: "navy", spaceBefore: 12, spaceAfter: null });
  assert.deepEqual(style.h2, { font: null, size: null, weight: null, color: null, spaceBefore: null, spaceAfter: null });
  // 본문에는 위아래 간격이 없다
  assert.equal(style.body.spaceBefore, null);
  assert.equal(style.body.size, 12);
});

test("heading rules match both editor headings (data-level) and plain headings", () => {
  const css = docStyleToCss({ h2: { size: 20, weight: "semibold", spaceAfter: 8 } });
  assert.match(css, /h2:not\(\[data-level\]\)/);
  assert.match(css, /\[data-level="2"\]/);
  assert.match(css, /font-size: 20pt/);
  assert.match(css, /font-weight: 600/);
  assert.match(css, /margin-bottom: 8pt/);
  assert.doesNotMatch(css, /h1:not|h3:not|data-level="1"|data-level="3"/);
});

test("body font applies to the whole text but code keeps a monospace font", () => {
  const css = docStyleToCss({ body: { font: "myeongjo", size: 11 } });
  assert.match(css, /font-family: "Batang"[^;]*!important/);
  assert.match(css, /:is\(p, li, blockquote, td, th, dt, dd\) \{ font-size: 11pt/);
  assert.match(css, /:is\(code, pre, kbd, samp\) \{ font-family: var\(--code\) !important/);
});

test("a custom scope is used for the dialog preview", () => {
  const css = docStyleToCss({ h1: { color: "gray" } }, ".preview");
  assert.match(css, /^\.preview :is\(h1/);
  assert.match(css, /color: #6c7074/);
});
