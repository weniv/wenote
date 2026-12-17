// MCP add_image(그림 넣기)와 그래프 내보내기·슬래시 메뉴 항목: Electron 없이 검사한다
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import { formatSizedImage } from "../editor/lib/imageSize.js";
import { blockItemsFor } from "../editor/lib/blockCatalog.js";
import { SAMPLE_CHART } from "../editor/lib/chartBlock.js";
import { markdownToStandaloneHtml } from "../desktop/renderer/html/exportHtml.js";

const require = createRequire(import.meta.url);
const { createNotes } = require("../desktop/mcp/notes.cjs");
const { TOOLS } = require("../desktop/mcp/server.cjs");

// 1x1 PNG
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

const setup = () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "wenote-img-")));
  const notesDir = path.join(root, "노트");
  const userDataDir = path.join(root, "userData");
  fs.mkdirSync(notesDir);
  fs.mkdirSync(userDataDir);
  fs.writeFileSync(path.join(userDataDir, "settings.json"), JSON.stringify({ aiFolders: [notesDir] }));
  return { root, notesDir, userDataDir, notes: createNotes({ userDataDir }) };
};

test("add_image는 도구 목록에 있다", () => {
  assert.ok(TOOLS.some((tool) => tool.name === "add_image"));
});

test("add_image: base64 그림을 images/에 저장하고 문서 끝에 그림 줄을 넣는다", async () => {
  const { notesDir, notes } = setup();
  const file = path.join(notesDir, "a.md");
  fs.writeFileSync(file, "# 제목\r\n\r\n본문\r\n");
  const result = await notes.tools.add_image({ path: file, image_base64: PNG.toString("base64"), alt: "점", width: 50 });
  assert.match(result, /images\//);
  const text = fs.readFileSync(file, "utf8");
  const src = /src="(images\/[^"]+)"/.exec(text)[1];
  assert.ok(fs.existsSync(path.join(notesDir, src)));
  assert.equal(text, `# 제목\r\n\r\n본문\r\n\r\n${formatSizedImage({ src, alt: "점", width: 50 })}\r\n`);
});

test("add_image: 폭이 없으면 ![]() 줄, after_text 블록 뒤에 넣는다", async () => {
  const { notesDir, notes } = setup();
  const file = path.join(notesDir, "b.md");
  fs.writeFileSync(file, "# 제목\n\n첫 문단\n이어지는 줄\n\n둘째 문단\n");
  fs.writeFileSync(path.join(notesDir, "사진 1.png"), PNG);
  await notes.tools.add_image({ path: file, image_path: path.join(notesDir, "사진 1.png"), alt: "사진", after_text: "첫 문단" });
  assert.equal(fs.readFileSync(file, "utf8"), "# 제목\n\n첫 문단\n이어지는 줄\n\n![사진](images/사진-1.png)\n\n둘째 문단\n");
  await assert.rejects(notes.tools.add_image({ path: file, image_base64: PNG.toString("base64"), after_text: "없는 글" }), /찾지 못했/);
  await assert.rejects(notes.tools.add_image({ path: file, image_base64: PNG.toString("base64"), after_text: "문단" }), /2곳/);
});

test("add_image: 코드 블록 안을 가리키면 그 블록 뒤에 넣는다", async () => {
  const { notesDir, notes } = setup();
  const file = path.join(notesDir, "c.md");
  fs.writeFileSync(file, "```js\nconst a = 1;\n\nconst b = 2;\n```\n끝\n");
  await notes.tools.add_image({ path: file, image_base64: PNG.toString("base64"), alt: "x", after_text: "const a" });
  const text = fs.readFileSync(file, "utf8");
  assert.match(text, /^```js\nconst a = 1;\n\nconst b = 2;\n```\n\n!\[x\]\(images\/image-[\d-]+\.png\)\n\n끝\n$/);
});

test("add_image: 저장 안 한 문서·폴더 밖 그림·그림 아닌 자료·두 인자는 막는다", async () => {
  const { root, notesDir, userDataDir, notes } = setup();
  const file = path.join(notesDir, "d.md");
  fs.writeFileSync(file, "본문\n");
  fs.writeFileSync(path.join(root, "밖.png"), PNG);
  fs.writeFileSync(path.join(notesDir, "메모.txt"), "x");
  await assert.rejects(notes.tools.add_image({ path: file, image_path: path.join(root, "밖.png") }), /노트 폴더 밖/);
  await assert.rejects(notes.tools.add_image({ path: file, image_path: path.join(notesDir, "메모.txt") }), /그림 파일/);
  await assert.rejects(notes.tools.add_image({ path: file, image_base64: Buffer.from("hello").toString("base64") }), /읽지 못했/);
  await assert.rejects(notes.tools.add_image({ path: file }), /하나만/);
  await assert.rejects(notes.tools.add_image({ path: file, image_path: "a.png", image_base64: "AA" }), /하나만/);
  assert.equal(fs.readFileSync(file, "utf8"), "본문\n");
  fs.writeFileSync(path.join(userDataDir, "ai-session.json"), JSON.stringify({ pid: process.pid, documents: [{ title: "d", path: file, dirty: true, active: true }] }));
  await assert.rejects(notes.tools.add_image({ path: file, image_base64: PNG.toString("base64") }), /먼저 저장/);
  assert.ok(!fs.existsSync(path.join(notesDir, "images")));
});

test("슬래시 메뉴: 다이어그램 항목은 늘 있고, 그래프는 chart 도구가 있을 때만 있다", () => {
  const without = blockItemsFor({ isBook: false }).map((item) => item.key);
  assert.ok(without.includes("mermaid"));
  assert.ok(!without.includes("chart"));
  assert.ok(blockItemsFor({ isBook: false, chart: true }).some((item) => item.key === "chart"));
});

test("내보내기: 블록 안에 자료를 적은 chart 블록은 SVG 그래프가 된다", async () => {
  const html = await markdownToStandaloneHtml(`# 보고\n\n\`\`\`chart\n${SAMPLE_CHART}\n\`\`\`\n`, { fallbackTitle: "x" });
  assert.match(html, /<div class="chart-block"><p class="chart-title">월별 매출<\/p><svg class="chart-svg"/);
  assert.doesNotMatch(html, /language-chart/);
  // 자료가 없거나 올린 CSV 주소면 코드 블록 그대로 둔다
  const empty = await markdownToStandaloneHtml("```chart\ntype: bar\n```\n", { fallbackTitle: "x" });
  assert.match(empty, /language-chart/);
  const remote = await markdownToStandaloneHtml("```chart\ntype: bar\ndata: https://x.example/a.csv\n```\n", { fallbackTitle: "x" });
  assert.match(remote, /language-chart/);
});
