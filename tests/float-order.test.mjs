// 떠 있는 그림의 겹침 차례(z-index): 순수 계산, 편집기 거래, 마크다운 왕복, MCP(add_image·set_image), HTML 내보내기
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import { getSchema } from "@tiptap/core";
import { EditorState, NodeSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { formatFloatingImage, normalizeFloatAttrs, parseFloatingImage, reorderFloatingImage } from "../editor/lib/floatingImages.js";
import { reorderLayer } from "../editor/lib/floatOrder.js";
import { markdownToStandaloneHtml } from "../desktop/renderer/html/exportHtml.js";

const require = createRequire(import.meta.url);
const { createNotes } = require("../desktop/mcp/notes.cjs");
const { TOOLS } = require("../desktop/mcp/server.cjs");

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const schema = getSchema(createEditorExtensions({}));
const stamp = (name, extra = {}) => formatFloatingImage({ src: `images/${name}.png`, alt: name, x: 10, y: 5, width: 20, ...extra });

const zs = (items) => items.map((item) => item.z);
const apply = (items, changes) => items.map((item, at) => ({ ...item, z: changes.get(at) ?? item.z }));

test("reorderLayer: 맨 앞으로·맨 뒤로·한 칸씩, 같은 층 안에서만", () => {
  const base = [
    { layer: "front", z: 2 },
    { layer: "front", z: 2 },
    { layer: "behind", z: -1 },
    { layer: "front", z: 2 },
  ];
  // 값이 같으면 문서에서 뒤인 것이 위다: 차례(아래→위) 0, 1, 3
  const toFront = apply(base, reorderLayer(base, 0, "front"));
  assert.deepEqual(zs(toFront), [4, 2, -1, 3]);
  assert.deepEqual(zs(apply(base, reorderLayer(base, 3, "back"))), [3, 4, -1, 2]);
  assert.equal(reorderLayer(base, 3, "front").size, 0, "이미 맨 앞이면 바뀌는 것이 없다");
  assert.equal(reorderLayer(base, 2, "front").size, 0, "글 뒤 그림은 혼자라 바꿀 차례가 없다");
  assert.deepEqual(zs(apply(base, reorderLayer(base, 1, "forward"))), [2, 4, -1, 3]);
  assert.deepEqual(zs(apply(base, reorderLayer(base, 1, "backward"))), [3, 2, -1, 4]);
  const behind = [
    { layer: "behind", z: -1 },
    { layer: "behind", z: -1 },
  ];
  assert.deepEqual(zs(apply(behind, reorderLayer(behind, 0, "front"))), [-1, -2], "글 뒤에서는 0에 가까울수록 위");
});

test("z-index는 저장되고 다시 열어도 그대로, 고치지 않으면 한 글자도 바뀌지 않는다", () => {
  const line = stamp("a", { z: 7 });
  assert.match(line, /z-index: 7;/);
  assert.equal(parseFloatingImage(line).z, 7);
  assert.equal(formatFloatingImage(parseFloatingImage(line)), line);
  assert.match(stamp("b", { layer: "behind", z: -4 }), /z-index: -4;/);
  assert.match(stamp("b", { layer: "behind", z: 3 }), /z-index: -1;/, "층과 맞지 않는 값은 층 기본값");
  assert.equal(normalizeFloatAttrs({ src: "a" }).z, 2);
});

const load = (source) => {
  const manager = getMarkdownManager({ book: false });
  const result = markdownToEditorDoc(source, manager);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  return { ...result, doc, manager, baseline: rekeyBaseline(result.baseline, doc) };
};

test("편집기 reorderFloatingImage: 겹친 두 그림의 차례를 바꾸고 그 줄만 다시 쓴다", () => {
  const source = `서명 (인)\n\n${stamp("a")}\n\n${stamp("b")}\n\n끝\n`;
  const { doc, manager, baseline } = load(source);
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
  let state = EditorState.create({ doc: schema.nodeFromJSON(doc) });
  const editor = {
    get state() {
      return state;
    },
    view: {
      dispatch(tr) {
        state = state.apply(tr);
      },
      focus() {},
    },
  };
  const posOf = (alt) => {
    let found = -1;
    state.doc.forEach((node, pos) => {
      if (node.type.name === "floatingImage" && node.attrs.alt === alt) found = pos;
    });
    return found;
  };
  assert.ok(reorderFloatingImage(editor, posOf("a"), "front"));
  assert.ok(state.selection instanceof NodeSelection);
  const next = editorDocToMarkdown(state.doc.toJSON(), manager, baseline);
  assert.equal(next, `서명 (인)\n\n${stamp("a", { z: 3 })}\n\n${stamp("b", { z: 2 })}\n\n끝\n`);
  assert.equal(reorderFloatingImage(editor, posOf("a"), "front"), false, "이미 맨 앞");
  assert.ok(reorderFloatingImage(editor, posOf("a"), "back"));
  // 다시 열면 같은 차례
  const reopened = load(editorDocToMarkdown(state.doc.toJSON(), manager, baseline));
  const attrs = reopened.doc.content.filter((node) => node.type === "floatingImage").map((node) => [node.attrs.alt, node.attrs.z]);
  assert.deepEqual(attrs, [["a", 2], ["b", 3]]);
});

test("내보내기(HTML·PDF)에 차례(z-index)와 자리(mm)가 그대로 실린다", async () => {
  const a = stamp("a", { z: 4, x: 30.5 });
  const b = stamp("b", { z: 3, x: 31, layer: "front" });
  const html = await markdownToStandaloneHtml(`서명\n\n${a}\n\n${b}\n`, { fallbackTitle: "x" });
  assert.ok(html.includes(a) && html.includes(b));
  assert.ok(html.indexOf("z-index: 4") < html.indexOf("z-index: 3"), "문서 순서는 그대로, 위·아래는 z-index가 정한다");
});

const setup = () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "wenote-float-")));
  const notesDir = path.join(root, "노트");
  const userDataDir = path.join(root, "userData");
  fs.mkdirSync(notesDir);
  fs.mkdirSync(userDataDir);
  fs.writeFileSync(path.join(userDataDir, "settings.json"), JSON.stringify({ aiFolders: [notesDir] }));
  return { notesDir, notes: createNotes({ userDataDir }) };
};

test("MCP: add_image(layer·x_mm·y_mm·width_mm)는 편집기와 같은 떠 있는 그림 줄을 쓴다", async () => {
  const { notesDir, notes } = setup();
  const file = path.join(notesDir, "a.md");
  fs.writeFileSync(file, "대표 (인)\r\n\r\n끝\r\n");
  await notes.tools.add_image({ path: file, image_base64: PNG.toString("base64"), alt: "도장", after_text: "대표", layer: "front", x_mm: 120, y_mm: -15, width_mm: 25 });
  const text = fs.readFileSync(file, "utf8");
  const src = /src="(images\/[^"]+)"/.exec(text)[1];
  assert.equal(text, `대표 (인)\r\n\r\n${formatFloatingImage({ src, alt: "도장", layer: "front", x: 120, y: -15, width: 25 }).replace(/\n/g, "\r\n")}\r\n\r\n끝\r\n`);
  assert.ok(parseFloatingImage(text.split("\r\n")[2]), "편집기가 읽는 줄");
  await assert.rejects(notes.tools.add_image({ path: file, image_base64: PNG.toString("base64"), x_mm: 3 }), /layer/);
  await assert.rejects(notes.tools.add_image({ path: file, image_base64: PNG.toString("base64"), layer: "front", width: 50 }), /width_mm/);
});

test("MCP: set_image는 띄우기·옮기기·차례·풀기를 하고 편집기와 같은 차례를 매긴다", async () => {
  const { notesDir, notes } = setup();
  const file = path.join(notesDir, "b.md");
  fs.writeFileSync(file, "가\n\n![첫째](images/a.png)\n\n나\n\n![둘째](images/b.png)\n\n다\n");
  await notes.tools.set_image({ path: file, image: "a.png", layer: "front", x_mm: 10, y_mm: 5, width_mm: 20 });
  await notes.tools.set_image({ path: file, index: 2, layer: "front", x_mm: 11, y_mm: 5, width_mm: 20 });
  let text = fs.readFileSync(file, "utf8");
  assert.equal(text, `가\n\n${stamp("a", { alt: "첫째", x: 10 }).replace('alt="a"', 'alt="첫째"')}\n\n나\n\n${formatFloatingImage({ src: "images/b.png", alt: "둘째", x: 11, y: 5, width: 20 })}\n\n다\n`);
  // 첫째를 맨 앞으로: 편집기의 reorderLayer와 같은 값
  await notes.tools.set_image({ path: file, image: "a.png", order: "front" });
  text = fs.readFileSync(file, "utf8");
  const parsed = text.split("\n").map(parseFloatingImage).filter(Boolean);
  assert.deepEqual(parsed.map((item) => [item.alt, item.z]), [["첫째", 3], ["둘째", 2]]);
  assert.deepEqual([...reorderLayer([{ layer: "front", z: 2 }, { layer: "front", z: 2 }], 0, "front")], [[0, 3]]);
  await assert.rejects(notes.tools.set_image({ path: file, image: "a.png", order: "front" }), /맨 앞/);
  // 다른 블록 뒤로 옮기기와 자리 바꾸기
  await notes.tools.set_image({ path: file, image: "a.png", move_after_text: "다", x_mm: 50 });
  text = fs.readFileSync(file, "utf8");
  assert.ok(text.indexOf("다\n\n<img src=\"images/a.png\"") > 0 && parseFloatingImage(text.split("\n").find((l) => l.includes("a.png"))).x === 50);
  // 띄우기 풀기
  await notes.tools.set_image({ path: file, image: "images/b.png", layer: "inline" });
  assert.match(fs.readFileSync(file, "utf8"), /\n!\[둘째\]\(images\/b\.png\)\n/);
  await assert.rejects(notes.tools.set_image({ path: file, image: "b.png", order: "front" }), /보통 그림/);
  await assert.rejects(notes.tools.set_image({ path: file, image: "없는" }), /찾지 못/);
  assert.ok(TOOLS.some((tool) => tool.name === "set_image"));
});

test("MCP: set_image는 글 뒤 그림을 따로 차례 매긴다 (옛 문서 z-index: -1도 읽는다)", async () => {
  const { notesDir, notes } = setup();
  const file = path.join(notesDir, "c.md");
  fs.writeFileSync(file, `${stamp("x", { layer: "behind" })}\n\n${stamp("y", { layer: "behind" })}\n`);
  await notes.tools.set_image({ path: file, image: "x.png", order: "front" });
  const parsed = fs.readFileSync(file, "utf8").split("\n").map(parseFloatingImage).filter(Boolean);
  assert.deepEqual(parsed.map((item) => [item.alt, item.z]), [["x", -1], ["y", -2]]);
});
