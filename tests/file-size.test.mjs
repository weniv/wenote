import assert from "node:assert/strict";
import test from "node:test";
import { fetchFileSize, fileSizeFromTitle, fileSizeTitle, formatFileSize } from "../editor/lib/fileSize.js";

test("크기는 바이트 정수로 보관하고 화면에는 단위와 한 자리 소수까지 표시한다", () => {
  for (const [bytes, label] of [[0, "0B"], [8, "8B"], [880640, "860KB"], [2516582, "2.4MB"], [1024 ** 3, "1GB"]]) {
    assert.equal(fileSizeFromTitle(fileSizeTitle(bytes)), bytes);
    assert.equal(formatFileSize(bytes), label);
  }
  for (const bad of [null, undefined, -1, 1.2, Infinity, NaN, "1024", Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(fileSizeTitle(bad), null);
    assert.equal(formatFileSize(bad), "");
  }
  for (const title of [null, "860KB", "1024", "wenote:file-size=-1", "wenote:file-size=1.2", "wenote:file-size=9007199254740992", "설명 wenote:file-size=1024"]) {
    assert.equal(fileSizeFromTitle(title), null);
  }
});

test("HEAD는 CORS fetch로 Referer를 유지하고, 동시에 보이는 같은 주소도 한 번만 조회한다", async (t) => {
  const calls = [];
  t.mock.method(globalThis, "fetch", async (href, options) => {
    calls.push({ href, options });
    return new Response(null, { headers: { "Content-Length": "880640" } });
  });
  const href = "https://bucket.test/head.pdf?signature=keep";
  assert.deepEqual(await Promise.all([fetchFileSize(href), fetchFileSize(href)]), [880640, 880640]);
  assert.equal(await fetchFileSize(href), 880640);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].href, href);
  assert.equal(calls[0].options.method, "HEAD");
  assert.equal(calls[0].options.mode, "cors");
  assert.equal(calls[0].options.credentials, "omit");
  assert.equal(calls[0].options.referrerPolicy, undefined);
  assert.equal(calls[0].options.referrer, undefined);
});

test("HEAD 거절·CORS 오류·길이 누락 때 Range GET의 전체 크기를 읽는다", async (t) => {
  for (const failure of ["status", "cors", "missing", "invalid"]) {
    const calls = [];
    t.mock.method(globalThis, "fetch", async (_, options) => {
      calls.push(options);
      if (options.method === "HEAD") {
        if (failure === "cors") throw new TypeError("Failed to fetch");
        return new Response(null, { status: failure === "status" ? 405 : 200, headers: failure === "invalid" ? { "Content-Length": "unknown" } : {} });
      }
      return new Response("x", { status: 206, headers: { "Content-Length": "1", "Content-Range": "bytes 0-0/2516582" } });
    });
    assert.equal(await fetchFileSize(`https://bucket.test/range-${failure}.pdf`), 2516582);
    assert.deepEqual(calls.map((options) => options.method), ["HEAD", "GET"]);
    assert.equal(calls[1].headers.Range, "bytes=0-0");
  }
});

test("Range 무시 시 본체 수신을 취소하고, 부분 길이만 노출되거나 조회가 실패하면 빈 칸으로 남긴다", async (t) => {
  let cancelled = false;
  t.mock.method(globalThis, "fetch", async (_, options) => options.method === "HEAD"
    ? new Response(null, { status: 405 })
    : { ok: true, status: 200, headers: new Headers({ "Content-Length": "4096" }), body: { cancel: async () => { cancelled = true; } } });
  assert.equal(await fetchFileSize("https://bucket.test/range-ignored.pdf"), 4096);
  assert.equal(cancelled, true);
  t.mock.method(globalThis, "fetch", async (_, options) => new Response(null, options.method === "HEAD"
    ? { status: 405 }
    : { status: 206, headers: { "Content-Length": "1" } }));
  assert.equal(await fetchFileSize("https://bucket.test/hidden-range.pdf"), null);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls += 1; throw new TypeError("Failed to fetch"); });
  const href = "https://bucket.test/failed.pdf";
  assert.equal(await fetchFileSize(href), null);
  assert.equal(await fetchFileSize(href), null);
  assert.equal(calls, 2);
  assert.equal(formatFileSize(null), "");
});
