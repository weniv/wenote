// R4: 저장 중이거나 바꿔 넣는 틈에는 파일 지켜보기가 거짓 알림을 내지 않는다
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";

const require = createRequire(import.meta.url);
const { beginSave, endSave, shouldDefer, clearMissing } = require("../desktop/main/saveGuard.cjs");

test("저장 중에는 확인을 미루고, 끝나면 미루지 않는다 (겹친 저장도 센다)", () => {
  const state = {};
  assert.equal(shouldDefer(state), false);
  beginSave(state);
  beginSave(state);
  assert.equal(shouldDefer(state), true);
  assert.equal(shouldDefer(state, { missing: true }), true);
  endSave(state);
  assert.equal(shouldDefer(state), true);
  endSave(state);
  assert.equal(shouldDefer(state), false);
});

test("없다고 나오면 처음 한 번은 미루고, 이어서도 없으면 알린다. 다시 나타나면 처음부터", () => {
  const state = {};
  assert.equal(shouldDefer(state, { missing: true }), true);
  assert.equal(shouldDefer(state, { missing: true }), false);
  assert.equal(shouldDefer(state), false);
  clearMissing(state);
  assert.equal(shouldDefer(state, { missing: true }), true);
});

test("실제 확인 순서(시작 때 shouldDefer, 없음이면 missing 호출)를 반복하면 두 번째에 알린다", () => {
  const state = {};
  const tick = () => {
    if (shouldDefer(state)) return "defer";
    return shouldDefer(state, { missing: true }) ? "defer" : "notify";
  };
  assert.deepEqual([tick(), tick(), tick(), tick()], ["defer", "notify", "notify", "notify"]);
});

test("R9: 드라이브 종류를 판별하지 못한 결과는 기억하지 않고 다음 저장 때 다시 묻는다", { skip: process.platform !== "win32" && "Windows 전용" }, async () => {
  const cp = require("node:child_process");
  const original = cp.execFile;
  let calls = 0;
  cp.execFile = (_file, _args, _options, callback) => {
    calls += 1;
    const n = calls;
    setImmediate(() => callback(n === 1 ? new Error("timeout") : null, "Fixed|NTFS\n"));
    return { kill() {} };
  };
  try {
    delete process.env.WENOTE_REPLACE_MODE;
    const { replaceModeOf } = require("../desktop/main/textFile.cjs");
    assert.equal(await replaceModeOf("C:\\x\\a.md"), "swap");
    assert.equal(await replaceModeOf("C:\\x\\a.md"), "rename");
    assert.equal(await replaceModeOf("C:\\x\\b.md"), "rename");
    assert.equal(calls, 2);
  } finally {
    cp.execFile = original;
  }
});
