// 저장·내보내기 실패 안내 (F11): 영어 시스템 오류 문장이 그대로 나오지 않는다
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { errorReason } = require("../desktop/main/errorText.cjs");

test("오류 코드는 해요체 이유로 바뀐다", () => {
  assert.match(errorReason({ code: "ENOSPC", message: "ENOSPC: no space left on device" }), /공간이 부족해요\.$/);
  assert.match(errorReason({ code: "ENAMETOOLONG" }), /너무 길어요\.$/);
  assert.match(errorReason({ code: "EBUSY" }), /쓰고 있어요\.$/);
  assert.match(errorReason({ code: "EISDIR" }), /폴더가 있어요\.$/);
  assert.match(errorReason({ code: "EROFS" }), /읽기 전용/);
  assert.match(errorReason({ code: "ENOENT", message: "ENOENT: no such file or directory, open 'x'" }), /찾지 못했어요\.$/);
  assert.equal(errorReason({ code: "EACCES" }), "이 위치에 쓸 권한이 없어요.");
  assert.equal(errorReason({ code: "EPERM" }, { place: "이 폴더" }), "이 폴더에 쓸 권한이 없어요.");
  assert.match(errorReason({ name: "QuotaExceededError" }), /공간이 부족해요/);
});

test("모르는 오류의 영어 원문은 보여 주지 않고, 우리가 만든 한국어 메시지는 그대로 쓴다", () => {
  const generic = errorReason(new Error("Some low-level failure at 0xDEADBEEF"));
  assert.ok(!/[A-Za-z]{4}/.test(generic), generic);
  assert.equal(errorReason(new Error("파일이 아니에요.")), "파일이 아니에요.");
  assert.ok(errorReason(null));
});

test("저장·내보내기 실패 안내는 error.message를 그대로 붙이지 않는다", () => {
  for (const file of ["../desktop/main/main.cjs", "../web/src/shell/main.js"]) {
    const source = fs.readFileSync(new URL(file, import.meta.url), "utf8");
    assert.ok(!/(저장하지 못했어요|내보내지 못했어요|인쇄하지 못했어요|PDF를 만들지 못했어요|만들지 못했어요)\. \$\{error\??\.message/.test(source), file);
  }
});

test("웹판 내려받기 저장은 내려받았다고 알린다 (F12)", () => {
  const source = fs.readFileSync(new URL("../web/src/shell/main.js", import.meta.url), "utf8");
  const start = source.indexOf("if (!supported) {");
  const body = source.slice(start, source.indexOf("return { filePath: null, copiedImages: 0 };", start));
  assert.match(body, /download\(/);
  assert.match(body, /내려받았어요/);
});

test("EIO·EINVAL에 구체적인 한국어 메시지가 있으면 그 문장을 쓴다", () => {
  assert.equal(errorReason({ code: "EINVAL", message: "폴더를 자기 안으로 복사할 수 없어요: /a" }), "폴더를 자기 안으로 복사할 수 없어요: /a");
  assert.equal(errorReason({ code: "EIO", message: "폴더를 다 복사하지 못했어요 (3/5)" }), "폴더를 다 복사하지 못했어요 (3/5)");
  assert.match(errorReason({ code: "EIO", message: "EIO: i/o error, write" }), /저장 장치/);
  assert.match(errorReason({ code: "EINVAL", message: "EINVAL: invalid argument" }), /저장할 수 없어요/);
});
