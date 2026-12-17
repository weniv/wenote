// 정규식 찾기: 빈 일치(x*) + 이모지(서러게이트 쌍)가 든 글에서 끝없이 돌지 않는다
import assert from "node:assert/strict";
import test from "node:test";
import { Worker } from "node:worker_threads";

// 무한 반복이면 이 스레드가 멈추므로 다른 스레드에서 돌리고 시간을 잰다
const runInWorker = (code, ms = 3000) =>
  new Promise((resolve, reject) => {
    const worker = new Worker(code, { eval: true, type: "module" });
    const timer = setTimeout(() => {
      worker.terminate();
      reject(new Error(`${ms}ms 안에 끝나지 않음 (무한 반복)`));
    }, ms);
    worker.once("message", (value) => {
      clearTimeout(timer);
      worker.terminate();
      resolve(value);
    });
    worker.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });

test("빈 일치가 되는 식(x*)을 정규식+단어 단위로 찾아도 이모지가 든 글에서 멈추지 않는다", async () => {
  const url = new URL("../editor/lib/search.js", import.meta.url).href;
  const code = `
    const { parentPort } = await import("node:worker_threads");
    const { regexMatches, searchPattern } = await import(${JSON.stringify(url)});
    const result = regexMatches("😀😀x 😀", searchPattern("x*", { regex: true, wholeWord: true }));
    parentPort.postMessage(result);
  `;
  assert.deepEqual(await runInWorker(code), [{ from: 4, to: 5 }]);
});
