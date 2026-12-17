// 웹판 node:fs 대용(web/src/node/fs.js)의 폴더 옮기기를 headless Chromium의 브라우저 안 저장소(OPFS)에서 본다.
// 디렉터리 move가 없는 브라우저는 "복사하고 지우기"로 옮긴다. 원본을 잃는 길이 없어야 한다 (11/11 검토 1·3번).
// Playwright Chromium이 깔려 있지 않으면 건너뛴다 (npx playwright install chromium). 포트는 WENOTE_TEST_PORT(없으면 빈 포트).
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(fileURLToPath(new URL("../", import.meta.url)), "web/src");
let chromium = null;
try {
  ({ chromium } = await import("playwright"));
  if (!fs.existsSync(chromium.executablePath())) chromium = null;
} catch {
  chromium = null;
}

test("웹판 폴더 옮기기: 자기 안으로는 막고, 다 복사한 뒤에만 원본을 지우고, 실패하면 사본을 걷어 낸다", { skip: !chromium && "Playwright Chromium 없음" }, async () => {
  const server = http
    .createServer((req, res) => {
      const url = decodeURIComponent(req.url.split("?")[0]);
      if (url === "/") return res.writeHead(200, { "content-type": "text/html" }).end("<!doctype html><title>fs</title>");
      const file = path.join(root, url);
      if (!file.startsWith(root) || !fs.existsSync(file)) return res.writeHead(404).end();
      res.writeHead(200, { "content-type": "text/javascript" }).end(fs.readFileSync(file));
    })
    .listen(Number(process.env.WENOTE_TEST_PORT) || 0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    const result = await page.evaluate(async () => {
      const { promises } = await import("/node/fs.js");
      const vfs = await import("/shell/vfs.js");
      const opfs = await navigator.storage.getDirectory();
      const ws = await opfs.getDirectoryHandle(`ws-${Date.now()}`, { create: true });
      await vfs.registerNamedDirectory("ws", ws);
      const list = async (dir) => (await promises.readdir(dir)).sort();
      const out = {};
      await promises.writeFile("/ws/a.md", "# A\n");
      await promises.mkdir("/ws/a");
      await promises.writeFile("/ws/a/b.md", "# B\n");
      await promises.mkdir("/ws/a/c");
      await promises.writeFile("/ws/a/c/d.md", "# D\n");
      // 1) 자기 안으로: 바로 막고 아무것도 만들지 않는다 (전에는 a/a/a…로 끝없이 복사했다)
      out.selfMove = await promises.rename("/ws/a", "/ws/a/a").then(() => "ok", (error) => error.code);
      out.afterSelf = await list("/ws/a");
      // 2) 보통 옮기기: 모두 복사한 뒤 원본을 지운다
      await promises.mkdir("/ws/dest");
      await promises.rename("/ws/a", "/ws/dest/a");
      out.moved = [await list("/ws/dest/a"), await list("/ws/dest/a/c"), await promises.readFile("/ws/dest/a/c/d.md", "utf8")];
      out.sourceGone = await promises.access("/ws/a").then(() => false, () => true);
      // 3) 대소문자만 바꾸기: 임시 이름을 거쳐 옮긴다
      await promises.rename("/ws/dest/a", "/ws/dest/A");
      out.caseOnly = (await list("/ws/dest")).join(",");
      // 4) 복사 중 실패: 세 번째 파일 쓰기에서 실패하게 한다 → 만든 사본을 걷어 내고 원본은 그대로
      const original = FileSystemFileHandle.prototype.createWritable;
      let writes = 0;
      FileSystemFileHandle.prototype.createWritable = function (...args) {
        writes += 1;
        if (writes === 2) return Promise.reject(new DOMException("쓰기 실패", "NotAllowedError"));
        return original.apply(this, args);
      };
      out.failedMove = await promises.rename("/ws/dest/A", "/ws/other").then(() => "ok", (error) => error.code || error.name);
      FileSystemFileHandle.prototype.createWritable = original;
      out.copyRemoved = await promises.access("/ws/other").then(() => false, () => true);
      out.originalKept = [await list("/ws/dest/A"), await promises.readFile("/ws/dest/A/b.md", "utf8")];
      // 5) (재검토 N1) 대소문자만 바꾸는 이름에서 둘째 옮기기가 실패하면 원래 이름으로 되돌린다
      //    폴더 A에는 파일 2개: 첫 옮기기(A → 임시)가 2번 쓰고, 셋째 쓰기(임시 → a)에서 실패시킨다
      const failAt = (targets) => {
        let count = 0;
        FileSystemFileHandle.prototype.createWritable = function (...args) {
          count += 1;
          if (targets(count)) return Promise.reject(new DOMException("쓰기 실패", "NotAllowedError"));
          return original.apply(this, args);
        };
      };
      failAt((count) => count === 3);
      out.caseFail = await promises.rename("/ws/dest/A", "/ws/dest/a").then(() => "ok", (error) => error.code || error.name);
      FileSystemFileHandle.prototype.createWritable = original;
      out.caseRestored = [(await list("/ws/dest")).join(","), await promises.readFile("/ws/dest/A/c/d.md", "utf8")];
      // 6) 되돌리기도 실패하면 숨은 임시 폴더에 남았다고 그 이름을 알린다 (셋째 쓰기부터 모두 실패)
      failAt((count) => count >= 3);
      out.stranded = await promises.rename("/ws/dest/A", "/ws/dest/a").then(() => "ok", (error) => `${error.code} ${error.message}`);
      FileSystemFileHandle.prototype.createWritable = original;
      out.strandedList = (await list("/ws/dest")).join(",");
      return out;
    });
    assert.equal(result.selfMove, "EINVAL");
    assert.deepEqual(result.afterSelf, ["b.md", "c"]);
    assert.deepEqual(result.moved, [["b.md", "c"], ["d.md"], "# D\n"]);
    assert.equal(result.sourceGone, true);
    assert.equal(result.caseOnly, "A");
    assert.notEqual(result.failedMove, "ok");
    assert.equal(result.copyRemoved, true);
    assert.deepEqual(result.originalKept, [["b.md", "c"], "# B\n"]);
    assert.notEqual(result.caseFail, "ok");
    assert.deepEqual(result.caseRestored, ["A", "# D\n"]);
    assert.match(result.stranded, /^ESTRANDED .*\.wenote-moving-[0-9a-z]+-a.*'a'/);
    assert.match(result.strandedList, /^\.wenote-moving-[0-9a-z]+-a$/);
  } finally {
    await browser.close();
    server.close();
  }
});
