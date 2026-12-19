// 3차 고치기: 중첩 목록 안 코드 울타리, 서식 노드 뒤 > 표기, 읽기 전용 파일 저장, 알 수 없는 오류 문구
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { getMarkdownManager } from "../editor/lib/editorExtensions.js";

const require = createRequire(import.meta.url);
const { writeTextFile } = require("../desktop/main/textFile.cjs");
const { errorReason } = require("../desktop/main/errorText.cjs");
const manager = getMarkdownManager({});

const p = (...content) => ({ type: "doc", content: [{ type: "paragraph", content }] });

test("T1: 4칸 이상 들여쓴 울타리 안 빈 - 줄에 빈 줄이 끼지 않는다", () => {
  const source = "- a\n  - b\n    ```yaml\n    k:\n      -\n      - x\n    ```\n";
  const doc = manager.parse(source);
  const out = manager.serialize(doc);
  assert.ok(out.includes("k:\n      -\n"), JSON.stringify(out));
});

test("T2: 서식 노드 뒤 ' > '는 &gt;로 바뀌지 않는다", () => {
  const out = manager.serialize(p({ type: "text", text: "굵게", marks: [{ type: "bold" }] }, { type: "text", text: " > y" }));
  assert.ok(!out.includes("&gt;"), out);
  const head = manager.serialize(p({ type: "text", text: " > y" }));
  assert.ok(head.includes("&gt;"), head);
  const afterBreak = manager.serialize(p({ type: "text", text: "a" }, { type: "hardBreak" }, { type: "text", text: " > y" }));
  assert.ok(afterBreak.includes("&gt;"), afterBreak);
});

test("T3: swap 저장에서도 읽기 전용 파일은 덮어쓰지 않는다", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wenote-ro-"));
  const before = process.env.WENOTE_REPLACE_MODE;
  process.env.WENOTE_REPLACE_MODE = "swap";
  try {
    const file = path.join(dir, "a.md");
    fs.writeFileSync(file, "처음\n");
    fs.chmodSync(file, 0o444);
    await assert.rejects(writeTextFile(file, "둘째\n", { eol: "\n", bom: false, encoding: "utf8" }), (error) => error.code === "EPERM" || error.code === "EACCES"); // Windows는 EPERM, macOS·Linux는 EACCES
    assert.equal(fs.readFileSync(file, "utf8"), "처음\n");
  } finally {
    if (before === undefined) delete process.env.WENOTE_REPLACE_MODE;
    else process.env.WENOTE_REPLACE_MODE = before;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("T4: 알 수 없는 오류는 코드를 함께 보여 주고, 흔한 코드는 쉬운 말이다", () => {
  assert.match(errorReason({ code: "UNKNOWN" }), /\(UNKNOWN\)/);
  for (const code of ["EIO", "EINVAL", "ETIMEDOUT", "ENETUNREACH"]) {
    const text = errorReason({ code });
    assert.ok(!text.includes("알 수 없는"), text);
    assert.ok(!/[A-Z]{3}/.test(text), text);
  }
  assert.equal(errorReason(new Error("x")), "알 수 없는 문제가 생겼어요. 다시 해 보세요.");
});
