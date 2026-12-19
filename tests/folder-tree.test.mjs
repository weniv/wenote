// 폴더 보기(desktop/main/folderTree.cjs): 폴더 하나의 문서·하위 폴더 목록
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { listFolder, MAX_ENTRIES } = require("../desktop/main/folderTree.cjs");

const created = [];
test.after(() => created.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));

const makeTree = (files) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "wenote-folder-"));
  created.push(root);
  for (const file of files) {
    const full = path.join(root, file);
    if (file.endsWith("/")) fs.mkdirSync(full, { recursive: true });
    else {
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, "# 문서\n");
    }
  }
  return root;
};

test("폴더 먼저, 다음에 문서. 이름은 숫자 크기 순서로 늘어놓는다", async () => {
  const root = makeTree(["10장.md", "2장.md", "1장.md", "부록/", "그림.png", "보고서.html", "메모.txt"]);
  const result = await listFolder(root);
  assert.deepEqual(
    result.entries.map((entry) => `${entry.kind}:${entry.name}`),
    ["folder:부록", "file:1장.md", "file:2장.md", "file:10장.md", "file:메모.txt", "file:보고서.html"]
  );
  assert.equal(result.entries.find((entry) => entry.name === "보고서.html").docKind, "html");
  assert.equal(result.name, path.basename(root));
  assert.equal(result.parent, path.dirname(root));
  assert.equal(result.truncated, false);
});

test("숨은 파일·폴더와 그림·node_modules 폴더는 빼고, 문서가 아닌 파일도 뺀다", async () => {
  const root = makeTree([".git/", ".숨김.md", "images/", "node_modules/", "노트/", "a.md", "data.json"]);
  assert.deepEqual(
    (await listFolder(root)).entries.map((entry) => entry.name),
    ["노트", "a.md"]
  );
});

test("바로가기(심볼릭 링크)는 따라가지 않는다", async (t) => {
  const root = makeTree(["a.md", "안/"]);
  const outside = makeTree(["밖.md"]);
  try {
    fs.symlinkSync(outside, path.join(root, "바로가기"), "junction");
  } catch {
    t.skip("이 컴퓨터에서는 바로가기를 만들 수 없다");
    return;
  }
  assert.deepEqual(
    (await listFolder(root)).entries.map((entry) => entry.name),
    ["안", "a.md"]
  );
});

test("너무 많으면 자르고 알린다", async () => {
  const root = makeTree(Array.from({ length: MAX_ENTRIES + 3 }, (_, index) => `문서${index}.md`));
  const result = await listFolder(root);
  assert.equal(result.entries.length, MAX_ENTRIES);
  assert.equal(result.truncated, true);
});

test("없는 폴더·상대 경로는 오류로 답한다", async () => {
  assert.ok((await listFolder(path.join(os.tmpdir(), "wenote-없는-폴더-12345"))).error);
  assert.ok((await listFolder("상대/경로")).error);
  assert.ok((await listFolder(null)).error);
});

test("폴더에 새 문서: 제목으로 시작하고, 같은 이름이 있으면 번호를 붙이며 덮어쓰지 않는다", async () => {
  const { createPage } = require("../desktop/main/subpages.cjs");
  const root = makeTree(["회의록.md"]);
  const first = await createPage(root, "회의록");
  assert.equal(path.basename(first.filePath), "회의록 2.md");
  assert.equal(fs.readFileSync(first.filePath, "utf8"), "# 회의록\n\n");
  assert.equal(fs.readFileSync(path.join(root, "회의록.md"), "utf8"), "# 문서\n");
  const untitled = await createPage(root, "  ");
  assert.equal(path.basename(untitled.filePath), "제목 없음.md");
  const odd = await createPage(root, "a/b:c?");
  assert.equal(path.dirname(odd.filePath), root);
  assert.equal(path.basename(odd.filePath), "a-b-c-.md");
  await assert.rejects(createPage(path.join(root, "없는 폴더"), "x"));
});

test("폴더에서 찾기: 하위 폴더까지 대소문자 없이 찾고, 찾은 말 앞뒤를 보여 준다", async () => {
  const { searchFolder } = require("../desktop/main/folderTree.cjs");
  const { readTextFile } = require("../desktop/main/textFile.cjs");
  const root = makeTree(["a.md", "장/b.md", "보고서.html", ".숨김/c.md", "node_modules/d.md"]);
  fs.writeFileSync(path.join(root, "a.md"), "# 회의\n\nWenote 데모를 준비한다.\n두 번째 wenote 언급\n");
  fs.writeFileSync(path.join(root, "장", "b.md"), "아무 내용\n");
  fs.writeFileSync(path.join(root, "보고서.html"), "<p>위니브 <b>WeNote</b> 보고서</p>\n");
  fs.writeFileSync(path.join(root, ".숨김", "c.md"), "wenote 숨김\n");
  fs.writeFileSync(path.join(root, "node_modules", "d.md"), "wenote 모듈\n");
  const { results, truncated } = await searchFolder(root, "WENOTE", readTextFile);
  assert.equal(truncated, false);
  assert.deepEqual(results.map((result) => `${result.name}:${result.count}`).sort(), ["a.md:2", "보고서.html:1"]);
  const html = results.find((result) => result.name === "보고서.html");
  const line = html.lines[0];
  assert.equal(line.text.slice(line.start, line.end), "WeNote");
  assert.ok(!line.text.includes("<b>"));
  assert.deepEqual((await searchFolder(root, "   ", readTextFile)).results, []);
  const nested = await searchFolder(root, "아무", readTextFile);
  assert.equal(nested.results[0].folder, "장");
});

test("폴더에서 찾기: HTML은 스크립트·스타일·태그 속성을 빼고 문자 참조를 풀어 찾는다", async () => {
  const { searchFolder } = require("../desktop/main/folderTree.cjs");
  const { readTextFile } = require("../desktop/main/textFile.cjs");
  const root = makeTree(["a.html"]);
  fs.writeFileSync(path.join(root, "a.html"), '<style>.데모{}</style>\n<p\n  title="데모">본문 A&amp;B 데모</p>\n<script>const 데모 = 1;</script>\n');
  const { results } = await searchFolder(root, "데모", readTextFile);
  assert.equal(results[0].count, 1);
  assert.match(results[0].lines[0].text, /A&B 데모/);
});

test("폴더에서 찾기: 새로 찾기 시작하면 앞 찾기는 멈춘다", async () => {
  const { searchFolder } = require("../desktop/main/folderTree.cjs");
  const { readTextFile } = require("../desktop/main/textFile.cjs");
  const root = makeTree(["a.md", "b.md"]);
  const result = await searchFolder(root, "문서", readTextFile, { shouldStop: () => true });
  assert.equal(result.cancelled, true);
});

test("폴더에서 찾기: HTML에 잘못된 문자 참조(&#99999999;)가 있어도 찾기 전체가 실패하지 않는다", async () => {
  const { searchFolder } = require("../desktop/main/folderTree.cjs");
  const { readTextFile } = require("../desktop/main/textFile.cjs");
  const root = makeTree(["a.html", "b.md"]);
  fs.writeFileSync(path.join(root, "a.html"), "<p>깨진 &#99999999; 참조 &#xD800; 와 &#x41; 데모</p>\n");
  fs.writeFileSync(path.join(root, "b.md"), "데모 문서\n");
  const { results } = await searchFolder(root, "데모", readTextFile);
  assert.deepEqual(results.map((result) => result.name).sort(), ["a.html", "b.md"]);
  const html = results.find((result) => result.name === "a.html");
  assert.match(html.lines[0].text, /&#99999999;/);
  assert.match(html.lines[0].text, /와 A 데모/);
});
