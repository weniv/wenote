// 떠 있는 그림(도장·서명, floatingImages.js): 마크다운 한 줄 ↔ 편집기 노드, 내보내기
import assert from "node:assert/strict";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { EditorState } from "@tiptap/pm/state";
import * as sass from "sass";
import {
  dropFloatingImage,
  floatImage,
  formatFloatingImage,
  normalizeFloatAttrs,
  pageFitShift,
  parseFloatingImage,
} from "../editor/lib/floatingImages.js";
import { blockItemsFor, filterBlockItems } from "../editor/lib/blockCatalog.js";
import { markdownToStandaloneHtml } from "../desktop/renderer/html/exportHtml.js";
import { unified } from "unified";
import rehypeParse from "rehype-parse";

const STAMP =
  '<img src="images/도장.png" alt="직인" data-wenote-float="front" style="position: absolute; z-index: 2; width: 25mm; margin-left: 120mm; margin-top: -15mm;">';

const load = (source) => {
  const manager = getMarkdownManager({ book: false });
  const schema = getSchema(createEditorExtensions({}));
  const result = markdownToEditorDoc(source, manager);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  return { ...result, doc, manager, baseline: rekeyBaseline(result.baseline, doc) };
};

test("떠 있는 그림 한 줄을 읽고 같은 모양으로 쓴다", () => {
  const attrs = parseFloatingImage(STAMP);
  assert.deepEqual(attrs, { src: "images/도장.png", alt: "직인", layer: "front", z: 2, x: 120, y: -15, width: 25 });
  assert.equal(formatFloatingImage(attrs), STAMP);
  const behind = formatFloatingImage({ ...attrs, layer: "behind", x: 1.234, y: 0, width: 2 });
  assert.match(behind, /data-wenote-float="behind" style="position: absolute; z-index: -1; width: 3mm; margin-left: 1.2mm; margin-top: 0mm;"/);
  // 따옴표 같은 글자는 속성 안에서 깨지지 않게 바꿔 쓰고, 다시 읽으면 되돌린다
  const quoted = formatFloatingImage({ ...attrs, alt: 'A "B" <C>' });
  assert.equal(parseFloatingImage(quoted).alt, 'A "B" <C>');
});

test("손으로 고친 그림 HTML은 떠 있는 그림으로 읽지 않는다 (원문 블록으로 지킨다)", () => {
  assert.equal(parseFloatingImage(STAMP.replace("z-index: 2", "z-index: 0")), null);
  assert.equal(parseFloatingImage(STAMP.replace("z-index: 2", "z-index: -3")), null, "글 앞 그림의 z-index는 1 이상");
  assert.equal(parseFloatingImage(STAMP.replace("z-index: 2", "z-index: 5"))?.z, 5, "겹침 차례로 매긴 z-index는 읽는다");
  assert.equal(parseFloatingImage(STAMP.replace("width: 25mm", "width: 25px")), null);
  assert.equal(parseFloatingImage('<img src="a.png" alt="a">'), null);
  const { doc, rawCount } = load('앞\n\n<img src="a.png" data-wenote-float="front" style="position:absolute">\n');
  assert.equal(rawCount, 1);
  assert.ok(!doc.content.some((node) => node.type === "floatingImage"));
});

test("문서 안의 떠 있는 그림은 편집기 노드가 되고, 고치지 않으면 한 글자도 바뀌지 않는다", () => {
  const source = `대표 홍길동 (인)\r\n\r\n${STAMP}\r\n\r\n## 붙임\r\n`;
  const { doc, manager, baseline, rawCount } = load(source.replace(/\r\n/g, "\n"));
  assert.equal(rawCount, 0);
  const node = doc.content.find((item) => item.type === "floatingImage");
  assert.equal(node.attrs.layer, "front");
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source.replace(/\r\n/g, "\n"));

  // 자리를 옮기면 그 줄만 바뀐다
  node.attrs = normalizeFloatAttrs({ ...node.attrs, x: 100, layer: "behind" });
  const moved = editorDocToMarkdown(doc, manager, baseline);
  assert.equal(moved, source.replace(/\r\n/g, "\n").replace(STAMP, formatFloatingImage(node.attrs)));
  assert.match(moved, /data-wenote-float="behind"[^\n]*margin-left: 100mm/);
});

test("슬래시 메뉴 '/도장'은 '이미지'를 찾는다 (띄우기는 그림 메뉴)", () => {
  assert.equal(filterBlockItems(blockItemsFor({ isBook: false }), "도장")[0]?.key, "image");
});

test("내보내기(HTML·PDF)에는 그림 한 줄이 서식 그대로 들어간다", async () => {
  const html = await markdownToStandaloneHtml(`대표 홍길동 (인)\n\n${STAMP}\n`, { fallbackTitle: "x" });
  assert.ok(html.includes(STAMP), "position·z-index·margin을 그대로 둔다");
});

// 좌표 보존/HTML 구조 검사다. 실제 화면에서 (인)과 겹치는지 또는 PDF 위치를 측정하는 검사는 아니다.
test("서명 뒤의 도장을 내보낼 때 좌표 원점을 바꿀 문단으로 감싸지 않는다", async () => {
  const html = await markdownToStandaloneHtml(`대표 홍길동 (인)\n\n${STAMP}\n\n다음 문단`, { fallbackTitle: "도장" });
  const tree = unified().use(rehypeParse).parse(html);
  const find = (node, predicate) => predicate(node) ? node : (node.children || []).map(child => find(child, predicate)).find(Boolean);
  const content = find(tree, node => node.properties?.className?.includes("wmde-markdown"));
  const elements = content.children.filter(node => node.type === "element");
  assert.deepEqual(elements.map(node => node.tagName), ["p", "img", "p"]);
  assert.equal(elements[0].children[0].value, "대표 홍길동 (인)");
  assert.equal(elements[1].properties.style, 'position: absolute; z-index: 2; width: 25mm; margin-left: 120mm; margin-top: -15mm;');
});

test("0.1mm 단위 음수 위치와 앞·뒤 도장이 저장·재열기·내보내기에서 유지된다", async () => {
  for (const layer of ["front", "behind"]) {
    const attrs = normalizeFloatAttrs({ src: "images/stamp.png", alt: "직인", layer, x: 71.26, y: -12.34, width: 24.96 });
    assert.deepEqual([attrs.x, attrs.y, attrs.width], [71.3, -12.3, 25]);
    const stamp = formatFloatingImage(attrs);
    const source = `대표 홍길동 (인)\n\n${stamp}\n`;
    const first = load(source);
    const saved = editorDocToMarkdown(first.doc, first.manager, first.baseline);
    const reopened = load(saved);
    assert.deepEqual({ ...reopened.doc.content.find(node => node.type === "floatingImage").attrs }, attrs);
    const html = await markdownToStandaloneHtml(saved, { fallbackTitle: "도장" });
    assert.ok(html.includes(stamp));
  }
});

test("현재 수동 배치는 (인)을 추적하지 않고 서명 수정 후에도 같은 오프셋을 사용한다", () => {
  const source = `대표 홍길동 (인)\n\n${STAMP}\n`;
  const original = load(source);
  const changed = load(source.replace("홍길동", "서명이 길어져 줄바꿈이 생길 수 있는 이름"));
  const attrs = doc => doc.content.find(node => node.type === "floatingImage").attrs;
  assert.deepEqual(attrs(changed.doc), attrs(original.doc));
  assert.deepEqual(Object.keys(attrs(changed.doc)).sort(), ["alt", "layer", "src", "width", "x", "y", "z"]);
});

// ── 한글식 자유 배치: 그림 속성으로 띄우고, 끌어 놓으면 놓은 문단을 기준으로 삼는다 ──

const PX = 96 / 25.4;
const schema = getSchema(createEditorExtensions({}));
const paragraph = (text) => schema.node("paragraph", null, [schema.text(text)]);

/**
 * 가짜 화면: 블록은 높이 30px, 사이 10px로 쌓는다. 떠 있는 그림은 앞 블록 아래(흐름에서의 자리)에서 margin만큼 옮겨 그린 정사각형이다.
 * bodies: 쪽 보기의 본문 영역들 (없으면 쪽 보기가 아니다)
 */
const fakeEditor = (doc, { bodies = [] } = {}) => {
  const view = {
    state: EditorState.create({ doc }),
    dispatch(tr) {
      view.state = view.state.apply(tr);
    },
    focus() {},
    dom: { ownerDocument: { querySelectorAll: () => bodies.map((rect) => ({ getBoundingClientRect: () => rect })) } },
    nodeDOM(pos) {
      let top = 0;
      let flowBottom = 0;
      let found = null;
      view.state.doc.forEach((node, offset) => {
        if (node.type.name === "floatingImage") {
          if (offset !== pos) return;
          const { x, y, width } = node.attrs;
          const box = { left: x * PX, top: flowBottom + y * PX, width: width * PX, height: width * PX };
          Object.assign(box, { right: box.left + box.width, bottom: box.top + box.height });
          found = { querySelector: () => ({ getBoundingClientRect: () => box }), getBoundingClientRect: () => box };
          return;
        }
        const rect = { left: 0, top, width: 600, height: 30, right: 600, bottom: top + 30 };
        if (offset === pos) found = { getBoundingClientRect: () => rect };
        flowBottom = rect.bottom;
        top = rect.bottom + 10;
      });
      return found;
    },
  };
  return {
    view,
    get state() {
      return view.state;
    },
  };
};
const order = (editor) => {
  const names = [];
  editor.state.doc.forEach((node) => names.push(node.type.name === "floatingImage" ? "도장" : node.textContent));
  return names;
};
const floatPos = (editor) => {
  let pos = -1;
  editor.state.doc.forEach((node, offset) => {
    if (node.type.name === "floatingImage") pos = offset;
  });
  return pos;
};
const boxOf = (editor) => editor.view.nodeDOM(floatPos(editor)).getBoundingClientRect();

test("그림 속성에서 글 앞으로 바꾸면 보이던 자리에 그대로 뜬다 (폭은 보이던 폭, 40mm까지)", () => {
  const editor = fakeEditor(schema.node("doc", null, [paragraph("가"), schema.nodes.image.create({ src: "images/도장.png", alt: "도장" }), paragraph("나")]));
  assert.ok(floatImage(editor, 3, { layer: "front" }));
  const node = editor.state.doc.nodeAt(floatPos(editor));
  assert.deepEqual([node.attrs.layer, node.attrs.width, node.attrs.src], ["front", 40, "images/도장.png"]);
  // 보이던 그림(가운데 300px, 40~70px)의 가운데에 40mm 폭으로 뜬다
  const box = boxOf(editor);
  assert.ok(Math.abs(box.left + box.width / 2 - 300) < 0.4, `가로 가운데 ${box.left + box.width / 2}`);
  assert.ok(Math.abs(box.top - (55 - (30 * box.width) / 600 / 2)) < 0.4, `위 ${box.top}`);
});

test("끌어 놓으면 그림 가운데가 걸친 문단 뒤로 옮기고 그 문단을 기준으로 자리를 다시 잰다", () => {
  const stamp = schema.nodes.floatingImage.create(normalizeFloatAttrs({ src: "s.png", width: 10 }));
  const editor = fakeEditor(schema.node("doc", null, [paragraph("가"), stamp, paragraph("나"), paragraph("다 (인)")]));
  // '다 (인)'(80~110px) 가운데에 놓는다. 끈 값은 지금 기준('가' 아래 30px)에서 잰 오프셋이다.
  const size = 10 * PX;
  const box = { left: 200, top: 95 - size / 2, bottom: 95 + size / 2 };
  const attrs = normalizeFloatAttrs({ ...stamp.attrs, x: box.left / PX, y: (box.top - 30) / PX });
  assert.ok(dropFloatingImage(editor, floatPos(editor), attrs, box));
  assert.deepEqual(order(editor), ["가", "나", "다 (인)", "도장"]);
  const placed = boxOf(editor);
  assert.ok(Math.abs(placed.top - box.top) < 0.4 && Math.abs(placed.left - box.left) < 0.4, JSON.stringify(placed));
  assert.ok(editor.state.doc.nodeAt(floatPos(editor)).attrs.y < 0, "기준 문단 아래에서 위로 올린 자리");
  // 같은 문단 안에서 다시 끌면 순서는 그대로 두고 오프셋만 바꾼다
  const again = { left: 210, top: box.top + 3, bottom: box.bottom + 3 };
  const before = editor.state.doc.nodeAt(floatPos(editor)).attrs;
  dropFloatingImage(editor, floatPos(editor), { ...before, x: 210 / PX, y: before.y + 3 / PX }, again);
  assert.deepEqual(order(editor), ["가", "나", "다 (인)", "도장"]);
});

test("쪽 보기에서는 그림이 한 쪽의 본문 영역 안에 들도록 맞춘다 (PDF에서 앞 쪽 끝에 겹쳐 찍히지 않게)", () => {
  const view = (bodies) => ({ dom: { ownerDocument: { querySelectorAll: () => bodies.map((rect) => ({ getBoundingClientRect: () => rect })) } } });
  const pages = [
    { top: 0, bottom: 100, height: 100 },
    { top: 200, bottom: 300, height: 100 },
  ];
  assert.equal(pageFitShift(view([]), { top: -50, bottom: -10 }), 0, "쪽 보기가 아니면 그대로");
  assert.equal(pageFitShift(view(pages), { top: 20, bottom: 60 }), 0);
  assert.equal(pageFitShift(view(pages), { top: 185, bottom: 225 }), 15, "2쪽 위 여백에 걸치면 아래로");
  assert.equal(pageFitShift(view(pages), { top: 80, bottom: 120 }), -20, "1쪽 아래 여백에 걸치면 위로");
  assert.equal(pageFitShift(view(pages), { top: 140, bottom: 180 }), 60, "쪽 사이 간격이면 가까운 쪽으로");

  // 끌어 놓을 때도 맞춘다: 본문 영역이 40px부터면 30px에 놓은 그림은 40px로 내려간다
  const stamp = schema.nodes.floatingImage.create(normalizeFloatAttrs({ src: "s.png", width: 5 }));
  const editor = fakeEditor(schema.node("doc", null, [paragraph("가"), paragraph("나"), stamp]), { bodies: [{ top: 40, bottom: 400, height: 360 }] });
  const size = 5 * PX;
  dropFloatingImage(editor, floatPos(editor), { ...stamp.attrs, y: (30 - 70) / PX }, { left: 0, top: 30, bottom: 30 + size });
  assert.ok(Math.abs(boxOf(editor).top - 40) < 0.4, `${boxOf(editor).top}`);
});

test("떠 있는 그림은 바탕을 비우고(투명 PNG 아래 글자가 보이게), 블록 사이 간격은 그림을 건너뛰어 잰다", () => {
  const css = sass.compile(fileURLToPath(new URL("../editor/styles/MDRenderer.scss", import.meta.url))).css;
  const float = ":is(img[data-wenote-float], .floating-image-anchor)";
  const rule = css.match(/img\[data-wenote-float\],\s*\.mdRenderer \.wmde-markdown \.floating-image-box > img \{[^}]*\}/)?.[0] || "";
  assert.match(rule, /background: transparent/);
  assert.ok(css.includes(`p + ${float} + p`), "문단 사이 도장이 있어도 문단 간격이 같다");
  assert.ok(css.includes(`:is(h1, h2, h3, h4, h5, h6) + ${float} + *`), "제목 다음 간격도 같다");
});
