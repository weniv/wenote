// 사이드바 파일 다루기: 끌어 옮기기·폴더 이름 바꾸기(renameDocument.cjs), 새 폴더·복제·지우기 살펴보기(fileOps.cjs)
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { applyRename, planMove, planRename } = require("../desktop/main/renameDocument.cjs");
const { createFolder, duplicateDocument, planDelete } = require("../desktop/main/fileOps.cjs");

const created = [];
test.after(() => created.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));
const makeTree = (files) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "wenote-fileops-"));
  created.push(root);
  for (const [file, text] of Object.entries(files)) {
    const full = path.join(root, file);
    if (file.endsWith("/")) fs.mkdirSync(full, { recursive: true });
    else {
      fs.mkdirSync(path.dirname(full), { recursive: true });
      fs.writeFileSync(full, text);
    }
  }
  return root;
};
const read = (root, file) => fs.readFileSync(path.join(root, file), "utf8");
const has = (root, file) => fs.existsSync(path.join(root, file));

test("끌어 옮기기: 문서와 하위 문서 폴더가 함께 가고, 가리키는 링크와 옮긴 문서 안의 링크를 고친다 (이름 바꾸기와 같은 범위)", async () => {
  const root = makeTree({
    "목차.md": "[회의](회의.md)와 [10월](회의/10월.md)\n",
    "회의.md": "# 회의\n\n[목차로](목차.md) [10월](회의/10월.md)\n",
    "회의/10월.md": "# 10월\n\n[위로](../회의.md)\n",
    "보관/": "",
  });
  const plan = await planMove({ filePath: path.join(root, "회의.md"), destDir: path.join(root, "보관"), scopeRoot: root });
  assert.ok(!plan.error, plan.error);
  assert.equal(plan.to, path.join(root, "보관", "회의.md"));
  assert.equal(plan.folderTo, path.join(root, "보관", "회의"));
  await applyRename(plan);
  assert.ok(has(root, "보관/회의.md") && has(root, "보관/회의/10월.md") && !has(root, "회의.md"));
  assert.equal(read(root, "목차.md"), "[회의](보관/회의.md)와 [10월](보관/회의/10월.md)\n");
  assert.equal(read(root, "보관/회의.md"), "# 회의\n\n[목차로](../목차.md) [10월](회의/10월.md)\n");
  // 함께 옮긴 하위 문서끼리의 상대 링크는 그대로
  assert.equal(read(root, "보관/회의/10월.md"), "# 10월\n\n[위로](../회의.md)\n");
});

test("폴더 옮기기·이름 바꾸기: 안의 문서를 가리키는 링크를 고친다. 자기 안으로·같은 자리·하위 문서 폴더만 따로는 막는다", async () => {
  const root = makeTree({
    "첫.md": "[자료](자료/표.md)\n",
    "자료/표.md": "[첫](../첫.md)\n",
    "자료/안/": "",
    "다른/": "",
    "노트.md": "# 노트\n",
    "노트/하위.md": "# 하위\n",
  });
  const rename = await planRename({ filePath: path.join(root, "자료"), name: "참고 자료", scopeRoot: root });
  assert.ok(!rename.error, rename.error);
  assert.equal(rename.isFolder, true);
  await applyRename(rename);
  assert.equal(read(root, "첫.md"), "[자료](참고%20자료/표.md)\n");
  assert.equal(read(root, "참고 자료/표.md"), "[첫](../첫.md)\n");
  const move = await planMove({ filePath: path.join(root, "참고 자료"), destDir: path.join(root, "다른"), scopeRoot: root });
  await applyRename(move);
  assert.equal(read(root, "첫.md"), "[자료](다른/참고%20자료/표.md)\n");
  assert.equal(read(root, "다른/참고 자료/표.md"), "[첫](../../첫.md)\n");
  assert.match((await planMove({ filePath: path.join(root, "다른"), destDir: path.join(root, "다른", "참고 자료"), scopeRoot: root })).error, /그 안으로/);
  assert.match((await planMove({ filePath: path.join(root, "첫.md"), destDir: root, scopeRoot: root })).error, /이미 이 폴더/);
  assert.match((await planRename({ filePath: path.join(root, "노트"), name: "바꿈", scopeRoot: root })).error, /하위 문서 폴더/);
  assert.match((await planMove({ filePath: path.join(root, "노트"), destDir: path.join(root, "다른"), scopeRoot: root })).error, /하위 문서 폴더/);
});

test("새 폴더(이름 정리·번호)와 복제(바이트 그대로, '복사본')", async () => {
  const bytes = "﻿# 원문\r\n\r\n- 목록\r\n";
  const root = makeTree({ "글.md": bytes });
  const first = await createFolder(root, "새 자료");
  const second = await createFolder(root, "새 자료");
  const unsafe = await createFolder(root, "a/b:c");
  const blank = await createFolder(root, "  ");
  assert.deepEqual([first, second, unsafe, blank].map((dir) => path.basename(dir)), ["새 자료", "새 자료 2", "a-b-c", "새 폴더"]);
  assert.ok(fs.statSync(second).isDirectory());
  const copy = await duplicateDocument(path.join(root, "글.md"));
  const copy2 = await duplicateDocument(path.join(root, "글.md"));
  assert.deepEqual([path.basename(copy), path.basename(copy2)], ["글 복사본.md", "글 복사본 2.md"]);
  assert.equal(fs.readFileSync(copy, "utf8"), bytes);
});

test("지우기 살펴보기: 폴더는 안의 수를, 하위 문서가 딸린 문서는 그 폴더를 알린다 (지우지는 않는다)", async () => {
  const root = makeTree({ "a/1.md": "1", "a/b/2.md": "2", "a/b/c/": "", "노트.md": "#", "노트/하위.md": "#", "혼자.md": "#" });
  const folder = await planDelete(path.join(root, "a"));
  assert.deepEqual([folder.kind, folder.files, folder.folders], ["folder", 2, 2]);
  const withSubpages = await planDelete(path.join(root, "노트.md"));
  assert.equal(withSubpages.subpageFolder, path.join(root, "노트"));
  assert.equal((await planDelete(path.join(root, "혼자.md"))).subpageFolder, null);
  assert.ok((await planDelete(path.join(root, "없음.md"))).error);
  assert.ok(has(root, "a/b/2.md") && has(root, "노트.md"));
});

test("(검토 1) 문서를 자기 하위 문서 폴더(와 그 안)로 옮기기는 계획에서 막는다", async () => {
  const root = makeTree({ "a.md": "# A\n", "a/b.md": "# B\n", "a/c/": "" });
  for (const dest of ["a", "a/c"]) {
    const plan = await planMove({ filePath: path.join(root, "a.md"), destDir: path.join(root, dest), scopeRoot: root });
    assert.match(plan.error || "", /자기 하위 문서 폴더/, dest);
  }
  assert.ok(has(root, "a.md") && has(root, "a/b.md") && !has(root, "a/a"));
});

test("(검토 10) 상관없는 폴더가 문서의 하위 문서 폴더로 묶이는 이름 바꾸기·옮기기는 막는다", async () => {
  const root = makeTree({ "x.md": "# X\n", "folder/f.md": "# F\n", "src/n.md": "# N\n", "dest/n/other.md": "# O\n" });
  assert.match((await planRename({ filePath: path.join(root, "folder"), name: "x", scopeRoot: root })).error || "", /하위 문서 폴더로 묶여요/);
  assert.match((await planMove({ filePath: path.join(root, "src/n.md"), destDir: path.join(root, "dest"), scopeRoot: root })).error || "", /하위 문서 폴더로 묶여요/);
  assert.match((await planRename({ filePath: path.join(root, "src/n.md"), name: "dest", scopeRoot: root })).error || "", /^$|/);
  // 하위 문서 폴더가 없는 문서를 같은 이름 폴더가 없는 곳으로 옮기기는 그대로 된다
  assert.ok(!(await planMove({ filePath: path.join(root, "x.md"), destDir: path.join(root, "src"), scopeRoot: root })).error);
});
