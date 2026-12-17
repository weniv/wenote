// 저절로 불러오는 바깥 주소 거르기를 실제 브라우저(Chromium)로 확인한다: "바깥으로 나간 요청이 0건인가".
// 소스 글자만 보는 시험(tests/asset-trust.test.mjs)은 빠져나가는 표기를 잡지 못한다(2026-11-22 독립 검토).
// 그래서 편집기 본체를 묶어 브라우저에 싣고, 원고를 실제로 그리게 한 뒤 나가는 요청을 모두 가로채 센다.
//
//   npm run test:remote-assets            전체
//   npm run test:remote-assets -- M1_     이름이 맞는 원고만 (정규식)
//   REMOTE_ASSETS_MERMAID=경로            다른 판의 mermaid로 (복사해 쓰는 제품의 node_modules/mermaid)
//
// 확인하는 것
//  - Mermaid(규칙 있음): scripts/remote-assets-cases.mjs의 원고를 그려도 바깥 요청 0건, 보통 원고는 오류 없이 그려짐,
//    규칙에 맞는 주소의 그림은 불러옴, 규칙이 없으면(wenote 앱)·trusted면(교재) 지금까지처럼 그려짐
//  - HTML 미리보기 remote "ask": 누르기 전 0건, 누른 뒤에도 허락한(세어서 보여 준) 호스트 밖으로는 0건,
//    틀이 바깥으로 이동하지 않음(noscript 안에 숨긴 meta refresh). 기본값 "auto"는 지금까지처럼 바깥 그림을 연다
import http from "node:http";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { chromium } from "playwright";
import { htmlCases, mermaidCases, mermaidPlain } from "./remote-assets-cases.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const only = process.argv[2] ? new RegExp(process.argv[2]) : null;
const TRUSTED = "files.trusted.test";

const bundle = await build({
  stdin: {
    resolveDir: root,
    loader: "js",
    contents: `
      import { overrideAssetRule } from "./editor/lib/assetTrust.js";
      import { guardMermaidSource, renderMermaidSvg } from "./editor/lib/mermaid.js";
      import { createHtmlPreview } from "./editor/components/htmlPreview.js";
      const rule = (value) => { const url = new URL(value); return url.protocol === "https:" && url.hostname === ${JSON.stringify(TRUSTED)}; };
      window.T = { guardMermaidSource, renderMermaidSvg, createHtmlPreview, useRule: (on) => overrideAssetRule(on ? rule : null) };
      window.T.useRule(true);
    `,
  },
  bundle: true,
  ...(process.env.REMOTE_ASSETS_MERMAID ? { alias: { mermaid: process.env.REMOTE_ASSETS_MERMAID } } : {}),
  format: "iife",
  write: false,
  logLevel: "silent",
});
const script = bundle.outputFiles[0].text;

const server = http.createServer((request, response) => {
  if (request.url === "/bundle.js") {
    response.setHeader("content-type", "text/javascript; charset=utf-8");
    response.end(script);
    return;
  }
  response.setHeader("content-type", "text/html; charset=utf-8");
  response.end('<!doctype html><meta charset="utf-8"><body><script src="/bundle.js"></script>');
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
const context = await browser.newContext();
// 바깥으로 나가는 요청을 모두 가로챈다(실제로 나가지는 않는다). 틀 안 요청·틀의 주소 이동도 여기로 온다
const hits = [];
const GIF = Buffer.from("R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==", "base64");
await context.route("**/*", (route) => {
  const url = new URL(route.request().url());
  if (url.hostname === "127.0.0.1") return route.continue();
  hits.push(url.hostname);
  if (url.pathname.endsWith(".css")) return route.fulfill({ status: 200, body: "", contentType: "text/css" });
  if (url.pathname.endsWith("/")) return route.fulfill({ status: 200, body: "<p>moved</p>", contentType: "text/html" });
  return route.fulfill({ status: 200, body: GIF, contentType: "image/gif" });
});
const page = await context.newPage();
await page.goto(origin);
await page.waitForFunction(() => window.T);

const failures = [];
let checked = 0;
const check = (ok, name, detail = "") => {
  checked += 1;
  if (!ok) failures.push(`${name}${detail ? ` — ${detail}` : ""}`);
  console.log(`${ok ? "통과" : "실패"}  ${name}${ok ? "" : ` — ${detail}`}`);
};

const draw = async (source, options = {}) => {
  hits.length = 0;
  const result = await page.evaluate(
    async ({ source, options }) => {
      let error = null;
      try {
        const svg = await Promise.race([
          window.T.renderMermaidSvg(source, "default", options),
          new Promise((resolve, reject) => setTimeout(() => reject(new Error("그리다 멈춤(시간 초과)")), 8000)),
        ]);
        // 화면에 붙였을 때 불려 오는 것까지 본다
        const box = document.createElement("div");
        box.innerHTML = svg;
        document.body.append(box);
        await new Promise((resolve) => setTimeout(resolve, 400));
        box.remove();
      } catch (failure) {
        error = String(failure?.message || failure).slice(0, 120);
      }
      return { error };
    },
    { source, options }
  );
  await page.waitForTimeout(200);
  return { ...result, hosts: [...new Set(hits)] };
};

// ── Mermaid ─────────────────────────────────────────────────────────────────
const pick = (cases) => Object.entries(cases).filter(([name]) => !only || only.test(name));
for (const [name, source] of pick(mermaidCases)) {
  const { hosts, error } = await draw(source);
  check(hosts.length === 0 && error !== "그리다 멈춤(시간 초과)", `Mermaid ${name}: 바깥 요청 0건`, `요청 ${JSON.stringify(hosts)} 오류 ${error}`);
}
for (const [name, source] of pick(mermaidPlain)) {
  const { hosts, error } = await draw(source);
  check(hosts.length === 0 && error === null, `Mermaid ${name}: 보통 원고는 그대로 그려진다`, `요청 ${JSON.stringify(hosts)} 오류 ${error}`);
}
if (!only) {
  // 같은 주소는 브라우저가 기억해 두고 다시 묻지 않으므로 확인마다 호스트를 달리한다
  const label = (host) => `flowchart TD\n  A["<img src='https://${host}/a.png' width='20' />"] --> B`;
  const ours = await draw(`flowchart TD\n  A@{ img: "https://${TRUSTED}/logo.png", label: "x", pos: "t", w: 40, h: 40, constraint: "off" }`);
  check(ours.hosts.join() === TRUSTED && ours.error === null, "Mermaid: 규칙에 맞는 주소의 그림은 불러온다", JSON.stringify(ours));
  const trusted = await draw(label("trusted-doc.evil.example"), { trusted: true });
  check(trusted.hosts.includes("trusted-doc.evil.example"), "Mermaid: trusted(믿는 원고·교재)는 지금까지처럼 그린다", JSON.stringify(trusted));
  const afterTrusted = await draw(label("after-trusted.evil.example"));
  check(afterTrusted.hosts.length === 0 && afterTrusted.error === null, "Mermaid: 믿는 원고를 그린 다음 그림에도 막는 설정이 다시 걸린다", JSON.stringify(afterTrusted));
  await page.evaluate(() => window.T.useRule(false));
  const noRule = await draw(label("no-rule.evil.example"));
  check(noRule.hosts.includes("no-rule.evil.example"), "Mermaid: 규칙이 없는 제품(wenote 앱)은 지금까지처럼 그린다", JSON.stringify(noRule));
  await page.evaluate(() => window.T.useRule(true));
  const afterNoRule = await draw(label("after-no-rule.evil.example"));
  check(afterNoRule.hosts.length === 0, "Mermaid: 규칙을 다시 켜면 다음 그림부터 막는다", JSON.stringify(afterNoRule));
}

// ── HTML 미리보기 ───────────────────────────────────────────────────────────
const preview = async (remote, steps) => {
  hits.length = 0;
  const marks = [];
  const result = await page.evaluate(
    async ({ remote, steps }) => {
      const notices = [];
      const instance = window.T.createHtmlPreview({ remote, onRemoteChange: (state) => notices.push(state) });
      document.body.append(instance.dom);
      const counts = [];
      for (const step of steps) {
        if (step === "ALLOW") instance.allowRemote();
        else instance.render(step);
        await new Promise((resolve) => setTimeout(resolve, 1300));
        counts.push(notices.length);
      }
      const supported = instance.dom.querySelector("iframe")?.credentialless === true;
      instance.destroy();
      instance.dom.remove();
      return { notices, supported };
    },
    { remote, steps }
  );
  await page.waitForTimeout(200);
  return { ...result, hosts: [...new Set(hits)], marks };
};

for (const [name, source] of pick(htmlCases)) {
  const before = await preview("ask", [source]);
  check(before.supported && before.hosts.length === 0, `HTML ${name}: 누르기 전 바깥 요청 0건`, `요청 ${JSON.stringify(before.hosts)} 지원 ${before.supported}`);
  const after = await preview("ask", [source, "ALLOW"]);
  // 누른 뒤에는 '세어서 보여 준 호스트'로만 나간다 (세지 못한 표기는 허락 목록에 없어 계속 막힌다)
  const shown = new Set(after.notices.flatMap((notice) => notice.hosts));
  const stray = after.hosts.filter((host) => !shown.has(host));
  check(stray.length === 0, `HTML ${name}: 누른 뒤에도 보여 준 호스트 밖으로는 0건`, `밖으로 ${JSON.stringify(stray)} 보여 준 ${JSON.stringify([...shown])}`);
}
if (!only) {
  const first = '<img src="https://first.evil.example/a.png">';
  const later = `${first}<table background="https:\\\\later.evil.example/a.png"><tr><td>x</td></tr></table><img src="https://second.evil.example/a.png">`;
  const afterAllow = await preview("ask", [first, "ALLOW", later]);
  check(
    afterAllow.hosts.join() === "first.evil.example",
    "HTML: 허락한 뒤 남이 넣은 새 호스트(센 것·세지 못한 것 모두)는 열리지 않는다",
    JSON.stringify(afterAllow.hosts)
  );
  check(afterAllow.notices.at(-1)?.blocked === true && afterAllow.notices.at(-1)?.hosts.join() === "second.evil.example", "HTML: 새로 센 호스트는 다시 묻는다", JSON.stringify(afterAllow.notices.at(-1)));
  const plain = await preview("ask", ['<p style="color:red">바깥 주소가 없는 글 <a href="https://link.evil.example/">링크</a></p>']);
  check(plain.hosts.length === 0 && plain.notices.at(-1)?.blocked === false, "HTML: 바깥 자산이 없으면 묻지 않는다(누르는 링크는 세지 않는다)", JSON.stringify(plain.notices.at(-1)));
  const refresh = '<noscript><style></noscript><meta http-equiv="refresh" content="0;url=https://refresh.evil.example/"></style></noscript><p>x</p>';
  for (const remote of ["ask", "auto"]) {
    const moved = await preview(remote, [refresh, ...(remote === "ask" ? ["ALLOW"] : [])]);
    check(!moved.hosts.includes("refresh.evil.example"), `HTML(${remote}): noscript에 숨긴 meta refresh로 틀이 바깥으로 이동하지 않는다`, JSON.stringify(moved.hosts));
  }
  // 다시 읽어 확인하는 과정이 글을 바꾸지 않는다: 빈 줄로 시작하는 pre·textarea가 그대로 그려진다
  await page.evaluate(() => {
    window.kept = window.T.createHtmlPreview({ remote: "ask" });
    document.body.append(window.kept.dom);
    window.kept.render(`<pre id="a">\n\n\nline</pre><textarea id="b">\n\nx</textarea><pre id="c">${"\n".repeat(9)}end</pre><p>끝</p>`);
  });
  await page.waitForTimeout(1300);
  const inner = page.frames().find((frame) => frame !== page.mainFrame());
  const texts = inner
    ? await inner.evaluate(() => [document.querySelector("#a")?.textContent, document.querySelector("#b")?.value, document.querySelector("#c")?.textContent, document.body.textContent.includes("그릴 수 없어요")])
    : null;
  await page.evaluate(() => {
    window.kept.destroy();
    window.kept.dom.remove();
  });
  check(
    JSON.stringify(texts) === JSON.stringify(["\n\nline", "\nx", `${"\n".repeat(8)}end`, false]),
    "HTML: 빈 줄로 시작하는 pre·textarea가 원고대로 그려진다 (다시 읽으며 줄이 사라지지 않는다)",
    JSON.stringify(texts)
  );
  // svg·math 안의 textarea는 HTML 요소가 아니라 맨 앞 줄바꿈을 버리지 않는다: 줄을 덧붙이면 끝내 같아지지 않아 그리지 못했다
  await page.evaluate(() => {
    window.kept = window.T.createHtmlPreview({ remote: "ask" });
    document.body.append(window.kept.dom);
    window.kept.render('<svg width="200" height="40"><textarea>\n둘째 줄</textarea></svg><math><textarea>\nx</textarea></math><p id="after">뒤</p>');
  });
  await page.waitForTimeout(1300);
  const foreign = page.frames().find((frame) => frame !== page.mainFrame());
  const drawn = foreign ? await foreign.evaluate(() => [document.querySelector("#after")?.textContent, document.body.textContent.includes("그릴 수 없어요")]) : null;
  await page.evaluate(() => {
    window.kept.destroy();
    window.kept.dom.remove();
  });
  check(JSON.stringify(drawn) === JSON.stringify(["뒤", false]), "HTML: svg·math 안의 빈 줄로 시작하는 textarea가 있어도 그려진다", JSON.stringify(drawn));
  const auto = await preview("auto", [first]);
  check(auto.hosts.join() === "first.evil.example", 'HTML: 기본값 "auto"는 지금까지처럼 바깥 그림을 연다', JSON.stringify(auto.hosts));
}

await browser.close();
server.close();
console.log(`\n${checked - failures.length}/${checked}개 통과`);
if (failures.length) {
  console.log(`실패:\n${failures.map((line) => `  - ${line}`).join("\n")}`);
  process.exit(1);
}
