// 문서 이름 바꾸기(desktop/main/renameDocument.cjs): 링크 고치기와 하위 문서 폴더
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { applyRename, createPathMap, planRename, rewriteLinks } = require("../desktop/main/renameDocument.cjs");

const created = [];
test.after(() => created.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));
const makeTree = (files) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "wenote-rename-"));
  created.push(root);
  for (const [file, text] of Object.entries(files)) {
    const full = path.join(root, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
  return root;
};
const read = (root, file) => fs.readFileSync(path.join(root, file), "utf8");

test("링크만 고치고 코드·인터넷 주소·#제목·다른 문서 링크는 그대로 둔다", () => {
  const dir = path.resolve("/노트");
  const map = createPathMap(path.join(dir, "회의록.md"), path.join(dir, "10월 회의.md"), null, null);
  const source = [
    "[회의록](회의록.md) 과 [제목](회의록.md#결정 \"설명\") 과 ![그림](images/a.png)",
    "[다른](다른.md) [웹](https://x.kr/회의록.md) [위로](#회의록)",
    "`[코드](회의록.md)` 그대로",
    "```",
    "[블록 안](회의록.md)",
    "```",
    "[참조]: ./회의록.md",
    "[각괄호](<회의록.md>)",
  ].join("\n");
  const { text, count } = rewriteLinks(source, dir, dir, map);
  assert.equal(count, 4);
  assert.equal(
    text,
    [
      "[회의록](10월%20회의.md) 과 [제목](10월%20회의.md#결정 \"설명\") 과 ![그림](images/a.png)",
      "[다른](다른.md) [웹](https://x.kr/회의록.md) [위로](#회의록)",
      "`[코드](회의록.md)` 그대로",
      "```",
      "[블록 안](회의록.md)",
      "```",
      "[참조]: ./10월%20회의.md",
      "[각괄호](<10월 회의.md>)",
    ].join("\n")
  );
});

test("하위 문서 폴더까지 이름을 바꾸고, 안팎의 링크를 모두 고친다 (줄바꿈 CRLF는 그대로)", async () => {
  const root = makeTree({
    "노트.md": "# 노트\r\n\r\n[회의록](노트/회의록.md)\r\n",
    "노트/회의록.md": "# 회의록\r\n\r\n[위로](../노트.md) [옆](10월.md) [밖](../다른.md)\r\n",
    "노트/10월.md": "# 10월\n",
    "다른.md": "[노트](노트.md) [깊이](노트/회의록.md) [그대로](%EB%8B%A4%EB%A5%B8.md)\n",
    "코드.md": "```\n[노트](노트.md)\n```\n",
  });
  const plan = await planRename({ filePath: path.join(root, "노트.md"), name: "공책", scopeRoot: root });
  assert.equal(path.basename(plan.to), "공책.md");
  assert.equal(path.basename(plan.folderTo), "공책");
  assert.deepEqual(
    plan.edits.map((edit) => `${path.relative(root, edit.file)}:${edit.count}`).sort(),
    [`노트${path.sep}회의록.md:1`, "노트.md:1", "다른.md:2"].sort()
  );
  const result = await applyRename(plan);
  assert.deepEqual(result.failed, []);
  assert.equal(read(root, "공책.md"), "# 노트\r\n\r\n[회의록](공책/회의록.md)\r\n");
  assert.equal(read(root, "공책/회의록.md"), "# 회의록\r\n\r\n[위로](../공책.md) [옆](10월.md) [밖](../다른.md)\r\n");
  assert.equal(read(root, "다른.md"), "[노트](공책.md) [깊이](공책/회의록.md) [그대로](%EB%8B%A4%EB%A5%B8.md)\n");
  assert.equal(read(root, "코드.md"), "```\n[노트](노트.md)\n```\n");
  assert.ok(!fs.existsSync(path.join(root, "노트")));
});

test("같은 이름의 문서가 있거나 이름이 같으면 바꾸지 않는다", async () => {
  const root = makeTree({ "가.md": "# 가\n", "나.md": "# 나\n" });
  assert.ok((await planRename({ filePath: path.join(root, "가.md"), name: "나", scopeRoot: root })).error);
  assert.ok((await planRename({ filePath: path.join(root, "가.md"), name: "가", scopeRoot: root })).error);
  assert.ok((await planRename({ filePath: path.join(root, "없음.md"), name: "다", scopeRoot: root })).error);
});

test("파일 이름에 쓸 수 없는 글자는 -로 바꾸고 확장자는 지킨다", async () => {
  const root = makeTree({ "보고서.html": "<h1>보고서</h1>" });
  const plan = await planRename({ filePath: path.join(root, "보고서.html"), name: "최종/보고서?", scopeRoot: root });
  assert.equal(path.basename(plan.to), "최종-보고서-.html");
  assert.equal(plan.folderTo, null);
});

test("코드는 어떤 모양이든 건드리지 않는다 (겹 백틱, 목록·인용 안 펜스, 한 줄 ```, <pre>, 이스케이프)", () => {
  const dir = path.resolve("/노트");
  const map = createPathMap(path.join(dir, "note.md"), path.join(dir, "new.md"), null, null);
  const source = [
    "``[x](note.md)`` 와 [진짜](note.md)",
    "- 목록",
    "    ```",
    "    [목록 안 코드](note.md)",
    "    ```",
    "> ```",
    "> [인용 안 코드](note.md)",
    "> ```",
    "```한 줄``` 뒤 [진짜2](note.md)",
    "<pre>",
    "[pre 안](note.md)",
    "</pre>",
    "\\[x](note.md) 는 링크가 아니다",
    "[참고]: note.md 를 보세요",
  ].join("\n");
  const { text, count } = rewriteLinks(source, dir, dir, map);
  assert.equal(count, 2);
  assert.equal(text, source.replace("[진짜](note.md)", "[진짜](new.md)").replace("[진짜2](note.md)", "[진짜2](new.md)"));
});

test("겹친 그림 링크·코드가 든 링크 글·괄호 있는 주소·폴더 링크도 고친다", () => {
  const dir = path.resolve("/노트");
  const map = createPathMap(path.join(dir, "note(1).md"), path.join(dir, "new.md"), path.join(dir, "note(1)"), path.join(dir, "new"));
  const source = "[![배지](a.png)](note(1).md) [`코드`](note(1).md) [폴더](note(1)/) [안](note(1)/a.md#b)";
  const { text, count } = rewriteLinks(source, dir, dir, map);
  assert.equal(count, 4);
  assert.equal(text, "[![배지](a.png)](new.md) [`코드`](new.md) [폴더](new/) [안](new/a.md#b)");
});

test("가리키는 곳이 그대로면 인코딩된 주소 모양을 바꾸지 않는다", () => {
  const dir = path.resolve("/노트");
  const map = createPathMap(path.join(dir, "note.md"), path.join(dir, "new.md"), path.join(dir, "note"), path.join(dir, "new"));
  const inner = path.join(dir, "note");
  const { count } = rewriteLinks("[옆](%EC%98%86.md) [밖](../%EB%B0%96.md)", inner, path.join(dir, "new"), map);
  assert.equal(count, 0);
});

test("다시 저장하면 글자가 바뀌는 파일(예전 인코딩·줄바꿈 섞임)은 고치지 않고 알린다", async () => {
  const root = makeTree({ "note.md": "# 노트\n", "섞임.md": "[노트](note.md)\r\n둘째\n" });
  fs.writeFileSync(path.join(root, "깨짐.md"), Buffer.concat([Buffer.from("[노트](note.md) "), Buffer.from([0xff, 0xfe, 0x41]), Buffer.from("\n")]));
  const plan = await planRename({ filePath: path.join(root, "note.md"), name: "new", scopeRoot: root });
  assert.deepEqual(plan.edits, []);
  assert.deepEqual(plan.skipped.map((item) => `${path.basename(item.file)}:${item.reason}`).sort(), ["깨짐.md:인코딩", "섞임.md:줄바꿈"].sort());
  const before = fs.readFileSync(path.join(root, "깨짐.md"));
  await applyRename(plan);
  assert.ok(fs.readFileSync(path.join(root, "깨짐.md")).equals(before));
  assert.equal(read(root, "섞임.md"), "[노트](note.md)\r\n둘째\n");
});

test("계획한 뒤에 같은 이름의 파일이 생기면 덮어쓰지 않고 그만둔다", async () => {
  const root = makeTree({ "note.md": "# 노트\n" });
  const plan = await planRename({ filePath: path.join(root, "note.md"), name: "new", scopeRoot: root });
  fs.writeFileSync(path.join(root, "new.md"), "다른 탭에서 만든 글\n");
  await assert.rejects(applyRename(plan));
  assert.equal(read(root, "new.md"), "다른 탭에서 만든 글\n");
  assert.equal(read(root, "note.md"), "# 노트\n");
});

test("하위 문서 폴더 이름이 build 같아도 그 안 문서의 링크를 고친다", async () => {
  const root = makeTree({ "build.md": "# 빌드\n", "build/child.md": "[위로](../build.md)\n" });
  const plan = await planRename({ filePath: path.join(root, "build.md"), name: "배포", scopeRoot: root });
  await applyRename(plan);
  assert.equal(read(root, "배포/child.md"), "[위로](../배포.md)\n");
});
