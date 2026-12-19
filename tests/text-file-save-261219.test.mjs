// 저장 방식 (F3·F6): 긴 파일 이름·원본 위 rename을 못 믿는 드라이브(rclone W:)
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const require = createRequire(import.meta.url);
const { readTextFile, writeTextFile } = require("../desktop/main/textFile.cjs");

const tempDir = () => fs.mkdtempSync(path.join(os.tmpdir(), "wenote-save-"));
const format = { eol: "\n", bom: false, encoding: "utf8" };
const leftovers = (dir) => fs.readdirSync(dir).filter((name) => name.startsWith(".wenote-"));

test("파일 이름이 200~240자여도 저장하고 다시 열면 같은 글이다", async () => {
  const dir = tempDir();
  try {
    for (const length of [150, 200, 215, 240]) {
      const name = `${"가".repeat(40)}${"a".repeat(length - 43)}.md`;
      // Windows는 이름을 글자(UTF-16) 255개까지, Linux·macOS는 UTF-8 255바이트까지 받는다. 운영체제가 못 만드는 이름은 건너뛴다.
      if (process.platform !== "win32" && Buffer.byteLength(name) > 255) continue;
      const file = path.join(dir, name);
      await writeTextFile(file, `내용 ${length}\n`, format);
      assert.equal((await readTextFile(file)).content, `내용 ${length}\n`);
      await writeTextFile(file, `고침 ${length}\n`, format);
      assert.equal((await readTextFile(file)).content, `고침 ${length}\n`);
    }
    assert.deepEqual(leftovers(dir), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("원본 위로 rename하지 않는 드라이브(swap)에서도 저장되고 임시·옛 파일이 남지 않는다", async () => {
  const dir = tempDir();
  const before = process.env.WENOTE_REPLACE_MODE;
  process.env.WENOTE_REPLACE_MODE = "swap";
  const realRename = fs.promises.rename;
  const calls = [];
  fs.promises.rename = async (from, to) => {
    calls.push([path.basename(from), path.basename(to)]);
    return realRename(from, to);
  };
  try {
    const file = path.join(dir, "a.md");
    fs.writeFileSync(file, "처음\n");
    await writeTextFile(file, "둘째\n", format);
    assert.equal(fs.readFileSync(file, "utf8"), "둘째\n");
    // 원본 위로 바로 덮는 rename은 없다: 원본을 비킨 뒤 빈 자리로 옮긴다
    assert.ok(calls.every(([, to]) => to !== "a.md" || calls.some(([from]) => from === "a.md")), JSON.stringify(calls));
    assert.equal(calls.filter(([, to]) => to === "a.md").length, 1);
    assert.deepEqual(leftovers(dir), []);
    // 저장했다 다시 연다
    assert.equal((await readTextFile(file)).content, "둘째\n");
    // 새 파일(원본 없음)도 된다
    const fresh = path.join(dir, "b.md");
    await writeTextFile(fresh, "새\n", format);
    assert.equal(fs.readFileSync(fresh, "utf8"), "새\n");
  } finally {
    fs.promises.rename = realRename;
    if (before === undefined) delete process.env.WENOTE_REPLACE_MODE;
    else process.env.WENOTE_REPLACE_MODE = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("swap에서 새 파일을 놓는 rename이 실패하면 원본을 되돌리고 바로 쓰기로 넘어간다", async () => {
  const dir = tempDir();
  const before = process.env.WENOTE_REPLACE_MODE;
  process.env.WENOTE_REPLACE_MODE = "swap";
  const realRename = fs.promises.rename;
  fs.promises.rename = async (from, to) => {
    if (path.basename(to) === "a.md" && path.basename(from).endsWith(".tmp")) throw Object.assign(new Error("busy"), { code: "EBUSY" });
    return realRename(from, to);
  };
  try {
    const file = path.join(dir, "a.md");
    fs.writeFileSync(file, "처음\n");
    await writeTextFile(file, "둘째\n", format);
    assert.equal(fs.readFileSync(file, "utf8"), "둘째\n");
    assert.deepEqual(leftovers(dir), []);
  } finally {
    fs.promises.rename = realRename;
    if (before === undefined) delete process.env.WENOTE_REPLACE_MODE;
    else process.env.WENOTE_REPLACE_MODE = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
