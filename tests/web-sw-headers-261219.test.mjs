// 웹판 서비스 워커 응답에 스크립트를 막는 머리글이 붙는다 (F2): 문서 옆 .svg를 새 탭으로 열어도 wenote 출처에서 스크립트가 돌지 않게
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../web/public/sw.js", import.meta.url), "utf8");
const shellSource = fs.readFileSync(new URL("../web/src/shell/main.js", import.meta.url), "utf8");

test("서비스 워커가 돌려주는 파일 응답에 sandbox CSP와 nosniff가 붙는다", async () => {
  const listeners = {};
  const client = {
    frameType: "top-level",
    postMessage: (_message, [port]) => { port.postMessage({ ok: true, bytes: new TextEncoder().encode("<svg onload=alert(1)/>").buffer, contentType: "image/svg+xml" }); port.close(); },
  };
  const self = {
    location: new URL("https://wenote.test/"),
    addEventListener: (name, listener) => (listeners[name] = listener),
    skipWaiting() {},
    clients: { claim() {}, matchAll: async () => [client] },
  };
  vm.runInNewContext(source, { self, URL, Response, MessageChannel, setTimeout, clearTimeout, Promise, decodeURIComponent, AggregateError });
  let answered;
  listeners.fetch({ request: { url: "https://wenote.test/__wenote/1/docs/a.svg" }, respondWith: (promise) => (answered = promise) });
  const response = await answered;
  assert.equal(response.headers.get("Content-Type"), "image/svg+xml");
  assert.match(response.headers.get("Content-Security-Policy"), /^sandbox;/);
  assert.match(response.headers.get("Content-Security-Policy"), /default-src 'none'/);
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
});

test("PDF·영상·그림 응답에는 sandbox CSP를 붙이지 않는다 (새 탭 뷰어가 안 열릴 수 있다)", async () => {
  for (const contentType of ["application/pdf", "video/mp4", "audio/mpeg", "image/png"]) {
    const listeners = {};
    const client = { frameType: "top-level", postMessage: (_m, [port]) => { port.postMessage({ ok: true, bytes: new Uint8Array([1]).buffer, contentType }); port.close(); } };
    const self = { location: new URL("https://wenote.test/"), addEventListener: (n, l) => (listeners[n] = l), skipWaiting() {}, clients: { claim() {}, matchAll: async () => [client] } };
    vm.runInNewContext(source, { self, URL, Response, MessageChannel, setTimeout, clearTimeout, Promise, decodeURIComponent, AggregateError });
    let answered;
    listeners.fetch({ request: { url: "https://wenote.test/__wenote/1/docs/a.bin" }, respondWith: (promise) => (answered = promise) });
    const response = await answered;
    assert.equal(response.headers.get("Content-Security-Policy"), null, contentType);
    assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  }
});

test("바깥 틀은 .svg 링크를 새 탭의 최상위 문서로 열지 않는다", () => {
  const start = shellSource.indexOf("const openLink = ");
  const body = shellSource.slice(start, shellSource.indexOf("// ── 파일 열기", start));
  const svg = body.indexOf("svg");
  assert.ok(svg > 0 && svg < body.indexOf('window.open(parsed.href, "_blank", "noopener")'), "첫 window.open 앞에서 svg를 걸러야 한다");
});
