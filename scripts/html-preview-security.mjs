// 실제 TLS 서버의 Cookie 헤더로 검증한다. 가로챈 브라우저 요청의 합성 헤더는 쓰지 않는다.
// HTML_PREVIEW_COPIES='{"서비스 FE":".../src/features/editor/components/htmlPreview.js"}'로 복사본도 검사한다.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import https from "node:https";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = path.join(root, ".html-preview-check");
fs.mkdirSync(out, { recursive: true });
const copies = { wenote: path.join(root, "editor/components/htmlPreview.js"), ...JSON.parse(process.env.HTML_PREVIEW_COPIES || "{}") };
const modules = Object.entries(copies);
const baseline = execFileSync("git", ["show", "a6efa21:editor/components/htmlPreview.js"], { cwd: root, encoding: "utf8", windowsHide: true });
execFileSync("python", ["-c", `
import datetime, ipaddress, sys
from pathlib import Path
from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from cryptography.x509.oid import NameOID
out = Path(sys.argv[1])
key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "localhost")])
now = datetime.datetime.now(datetime.timezone.utc)
cert = x509.CertificateBuilder().subject_name(name).issuer_name(name).public_key(key.public_key()).serial_number(x509.random_serial_number()).not_valid_before(now-datetime.timedelta(days=1)).not_valid_after(now+datetime.timedelta(days=1)).add_extension(x509.SubjectAlternativeName([x509.IPAddress(ipaddress.ip_address("127.0.0.1"))]), critical=False).sign(key, hashes.SHA256())
(out / "asset.key").write_bytes(key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()))
(out / "asset.crt").write_bytes(cert.public_bytes(serialization.Encoding.PEM))
`, out], { windowsHide: true });

const requests = [], results = [];
const server = https.createServer({ key: fs.readFileSync(path.join(out, "asset.key")), cert: fs.readFileSync(path.join(out, "asset.crt")) }, (req, res) => {
  const url = new URL(req.url, "https://localhost");
  res.setHeader("Cache-Control", "no-store");
  if (url.pathname === "/baseline.js") {
    res.setHeader("Content-Type", "text/javascript"); res.end(baseline); return;
  }
  const module = url.pathname.match(/^\/(module|policy)\/(\d+)\.js$/);
  if (module) {
    const source = modules[Number(module[2])][1];
    res.setHeader("Content-Type", "text/javascript");
    res.end(module[1] === "module"
      ? fs.readFileSync(source, "utf8").replace('"../lib/htmlPreviewPolicy"', `"/policy/${module[2]}.js"`)
      : fs.readFileSync(path.resolve(path.dirname(source), "../lib/htmlPreviewPolicy.js"), "utf8"));
    return;
  }
  if (url.pathname.startsWith("/assets/")) {
    requests.push({ url: req.url, cookie: req.headers.cookie || "", referer: req.headers.referer || "" });
    res.setHeader("Access-Control-Allow-Origin", "*");
    if (url.pathname.endsWith(".css")) {
      res.setHeader("Content-Type", "text/css");
      res.end(`.remote{color:rgb(9,90,180);background-image:url(/assets/dependency.svg${url.search})}@font-face{font-family:probe;src:url(/assets/font.woff2${url.search})}.remote{font-family:probe,serif}`);
    } else if (url.pathname.endsWith(".svg")) {
      res.setHeader("Content-Type", "image/svg+xml"); res.end('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="24"><rect width="40" height="24" fill="#bcd"/></svg>');
    } else { res.statusCode = 404; res.end(); }
    return;
  }
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.end('<!doctype html><style>body{margin:0;width:720px}iframe{display:block;width:100%;border:0}</style><body></body>');
});
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const origin = `https://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
const check = (name, value = true) => { assert.ok(value, name); results.push(name); console.log(`통과  ${name}`); };
const contextFor = async (fallback = false) => {
  const context = await browser.newContext({ ignoreHTTPSErrors: true, viewport: { width: 1000, height: 900 } });
  await context.addCookies([{ name: "sessionid", value: "preview-fixture-secret", domain: "127.0.0.1", path: "/", secure: true, sameSite: "None" }]);
  if (fallback) await context.addInitScript(() => { delete HTMLIFrameElement.prototype.credentialless; });
  return context;
};
const mount = async (page, module, source, options = {}, css = "") => {
  await page.goto(origin);
  await page.evaluate(async ({ module, source, options, css }) => {
    const { createHtmlPreview } = await import(module);
    window.preview = createHtmlPreview(options);
    window.preview.render(source, css);
    document.body.append(window.preview.dom);
  }, { module, source, options, css });
  await page.frameLocator("iframe").locator("body").waitFor();
};
const benign = '<style>h2{color:rgb(120,40,180)}.box{height:120px;background:#eef}</style><h2>미리보기 제목</h2><p>HTML 결과입니다.</p><div class="box">기존 모양</div>';
try {
  for (const [index, [label]] of modules.entries()) {
    const context = await contextFor();
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(origin);
    await page.evaluate((url) => fetch(url, { credentials: "include" }), `${origin}/assets/control.svg?copy=${index}`);
    check(`${label}: 부모 대조 요청에는 Cookie가 붙음`, requests.some((r) => r.url === `/assets/control.svg?copy=${index}` && r.cookie.includes("preview-fixture-secret")));
    const source = `<link rel="stylesheet" href="${origin}/assets/style.css?copy=${index}"><h2 id="result" class="remote">결과</h2>
<img id="external" src="${origin}/assets/image.svg?copy=${index}" referrerpolicy="unsafe-url"><img src="${origin}/assets/missing?copy=${index}" onerror="document.body.dataset.attack='event'">
<video preload="auto" src="${origin}/assets/media.mp4?copy=${index}"></video>
<script>document.body.dataset.attack='script';fetch('${origin}/assets/script?copy=${index}')</script><script nonce="fake" src="${origin}/assets/external.js?copy=${index}"></script>
<meta http-equiv="refresh" content="0;url=${origin}/assets/refresh?copy=${index}"><base href="${origin}/assets/">
<form action="${origin}/assets/form?copy=${index}" method="post"><input name="secret" value="private"><button>전송</button></form>
<a id="top" href="${origin}/assets/top?copy=${index}" target="_top">상위 이동</a><a id="popup" href="${origin}/assets/popup?copy=${index}" target="_blank">새 창</a>
<iframe src="${origin}/assets/nested?copy=${index}"></iframe><object data="${origin}/assets/object?copy=${index}"></object><template><script>bad()</script><img onerror="bad()"><iframe src="${origin}/assets/template?copy=${index}"></iframe></template>`;
    await mount(page, `/module/${index}.js`, source);
    const frame = page.frameLocator("iframe");
    await frame.locator("#external").evaluate((img) => img.decode());
    await frame.locator("#result").evaluate((el) => document.fonts.ready.then(() => getComputedStyle(el).color));
    check(`${label}: 연결된 프레임에 credentialless 적용`, await page.locator("iframe").evaluate((el) => el.credentialless && el.hasAttribute("credentialless") && el.getAttribute("sandbox") === "allow-scripts"));
    check(`${label}: 사용자 script·onerror·nonce 위조 차단`, await frame.locator("body").evaluate((body) => !body.dataset.attack && body.ownerDocument.querySelectorAll("script").length === 1));
    check(`${label}: refresh·중첩 iframe·object·template 실행 요소 제거`, await frame.locator("body").evaluate((body) => {
      const doc = body.ownerDocument;
      return !doc.querySelector("base,meta[http-equiv=refresh],iframe,object,[onerror]") && !doc.querySelector("template").content.querySelector("script,iframe,[onerror]");
    }));
    await frame.locator("form").evaluate((form) => form.requestSubmit());
    await frame.locator("#top").click();
    await frame.locator("#popup").click();
    await page.waitForTimeout(250);
    check(`${label}: form·_top·popup·외부 script 요청 차단`, page.url() === `${origin}/` && context.pages().length === 1 && !requests.some((r) => /\/assets\/(form|top|popup|refresh|nested|object|external.js|script|template)\?/.test(r.url)));
    const assetRequests = requests.filter((r) => r.url.endsWith(`copy=${index}`) && !r.url.startsWith("/assets/control"));
    check(`${label}: TLS 서버가 받은 그림·CSS·폰트·미디어 모두 Cookie 없음`, assetRequests.some((r) => r.url.startsWith("/assets/image.svg")) && assetRequests.some((r) => r.url.startsWith("/assets/dependency.svg")) && assetRequests.some((r) => r.url.startsWith("/assets/font.woff2")) && assetRequests.some((r) => r.url.startsWith("/assets/media.mp4")) && assetRequests.every((r) => !r.cookie));
    check(`${label}: 부모/프레임 쿠키·저장 공간 접근 차단`, await frame.locator("body").evaluate(() => [() => document.cookie, () => localStorage.length, () => parent.document.cookie, () => parent.localStorage.length].every((read) => { try { read(); return false; } catch (error) { return error.name === "SecurityError"; } })));
    await page.evaluate(() => window.preview.render('<div style="height:450px">큰 내용</div>'));
    await page.waitForFunction(() => document.querySelector("iframe").style.height === "482px");
    await page.evaluate(() => window.preview.render("<p>짧게</p>"));
    await page.waitForFunction(() => document.querySelector("iframe").style.height === "80px");
    await page.evaluate(() => window.preview.render('<div style="height:10000px">긴 내용</div>'));
    await page.waitForFunction(() => document.querySelector("iframe").style.height === "640px");
    check(`${label}: 높이 자동 확대·축소, 최소 80·상한 640px`);
    // 브라우저 기본 서식(body 여백 8px)에서는 첫·마지막 자식의 바깥 여백이 body 여백과 겹친다(제목·문단·목록).
    // 겹친 여백까지 맞아서 틀 안에 세로 스크롤이 생기지 않아야 한다. 최소·처음 높이를 작게 줘서 내용 측정만으로 늘어나는지 본다.
    await mount(page, `/module/${index}.js`, "<h1>큰 제목</h1><p>첫 문단</p><p>둘째 문단</p><ul><li>하나</li><li>둘</li></ul>", { defaultStyle: "", minHeight: 20, initialHeight: 20 });
    await page.waitForFunction(() => parseInt(document.querySelector("iframe").style.height) > 100);
    await page.waitForTimeout(300);
    const fit = await frame.locator("html").evaluate((html) => ({ overflow: html.scrollHeight > html.clientHeight, need: Math.ceil(html.getBoundingClientRect().height), have: innerHeight }));
    check(`${label}: 여백이 body 여백과 겹치는 내용도 틀 안 스크롤 없이 맞음 (필요 ${fit.need}px, 틀 ${fit.have}px)`, !fit.overflow && fit.have >= fit.need);
    // 절대 위치로 부모 밖(아래)에 삐져나온 자손도 틀 안 스크롤 없이 보여야 한다
    await page.evaluate(() => window.preview.render('<div style="position:relative;height:100px"><div style="position:absolute;top:60px;left:20px;width:40px;height:100px;background:#cde">삐져나옴</div></div>'));
    await page.waitForFunction(() => parseInt(document.querySelector("iframe").style.height) >= 168);
    await page.waitForTimeout(300);
    const reach = await frame.locator("html").evaluate((html) => ({ overflow: html.scrollHeight > html.clientHeight, have: innerHeight }));
    check(`${label}: 부모 밖으로 삐져나온 절대 위치 자손도 틀 안 스크롤 없이 보임 (틀 ${reach.have}px)`, !reach.overflow && reach.have >= 168);
    // 스크롤 상자(overflow:auto)에 잘린 긴 자손 때문에 틀이 그만큼 늘지는 않는다(상자 안 스크롤은 그대로 상자 안에서)
    await page.evaluate(() => window.preview.render('<div style="height:100px;overflow:auto"><div style="height:900px">상자 안에서 스크롤</div></div>'));
    await page.waitForTimeout(500);
    check(`${label}: overflow 상자에 잘린 자손은 틀 높이를 늘리지 않음`, await page.locator("iframe").evaluate((el) => parseInt(el.style.height) < 200));
    // 부모 안에 든 화면에 붙은(fixed) 요소는 틀 높이를 따라 움직이므로 높이에 넣지 않는다(넣으면 한 번 커진 틀이 줄지 않는다)
    await page.evaluate(() => window.preview.render('<div style="height:400px">큰 내용</div>'));
    await page.waitForFunction(() => parseInt(document.querySelector("iframe").style.height) >= 400);
    await page.evaluate(() => window.preview.render('<p>짧게</p><div><div style="position:fixed;bottom:0;left:0">아래 붙은 줄</div></div>'));
    await page.waitForFunction(() => parseInt(document.querySelector("iframe").style.height) < 200);
    check(`${label}: fixed 요소가 있어도 내용이 줄면 틀이 다시 줄어듦`);
    await page.evaluate(() => window.preview.render("<p>한 줄</p>"));
    await page.waitForFunction(() => parseInt(document.querySelector("iframe").style.height) < 60);
    check(`${label}: 내용이 줄면 다시 줄어듦`);
    // maxHeight 옵션: 기본(640)은 그대로이고, 준 값까지만 늘어난다(minHeight보다 작게 줘도 최소 높이는 지킨다)
    await mount(page, `/module/${index}.js`, '<div style="height:1000px">긴 내용</div>', { maxHeight: 1200 });
    await page.waitForFunction(() => document.querySelector("iframe").style.height === "1032px");
    await page.evaluate(() => window.preview.render('<div style="height:10000px">아주 긴 내용</div>'));
    await page.waitForFunction(() => document.querySelector("iframe").style.height === "1200px");
    check(`${label}: maxHeight 옵션으로 상한을 키움 (1032px까지 그대로, 그 위는 1200px)`);
    await mount(page, `/module/${index}.js`, benign);
    await page.waitForFunction(() => parseInt(document.querySelector("iframe").style.height) > 180);
    // 제목 위 여백(0.83em)이 body 여백(16px)과 겹친 만큼 예전 계산은 틀 높이를 몇 px 작게 잡아 맨 아래가 잘렸다. 지금은 그만큼 더 크다.
    // 그래서 틀 크기까지 같을 수는 없고, 예전 틀이 보여 주던 위쪽 부분의 그림이 같은지 비교한다(틀은 예전 것보다 작지 않아야 한다).
    await page.waitForTimeout(300);
    const old = await context.newPage();
    await mount(old, "/baseline.js", benign);
    await old.waitForFunction(() => parseInt(document.querySelector("iframe").style.height) > 180);
    await old.waitForTimeout(300);
    const boxNow = await page.locator("iframe").boundingBox();
    const boxOld = await old.locator("iframe").boundingBox();
    const shown = { x: 0, y: 0, width: Math.min(boxNow.width, boxOld.width), height: Math.min(boxNow.height, boxOld.height) };
    const current = await page.screenshot({ animations: "disabled", path: path.join(out, `${index}-current.png`), clip: { ...shown, x: boxNow.x, y: boxNow.y } });
    const before = await old.screenshot({ animations: "disabled", path: path.join(out, `${index}-baseline.png`), clip: { ...shown, x: boxOld.x, y: boxOld.y } });
    check(`${label}: 기존 미리보기와 화면 픽셀 동일 (틀은 예전 것보다 작지 않음: 지금 ${boxNow.height}px, 예전 ${boxOld.height}px)`, boxNow.height >= boxOld.height && boxNow.height - boxOld.height <= 8 && current.equals(before));
    await old.close();
    await page.evaluate(() => { window.preview.destroy(); });
    check(`${label}: 해제 시 iframe 제거`, await page.locator("iframe").count() === 0);
    assert.deepEqual(errors, []);
    await context.close();

    const fallback = await contextFor(true);
    const fallbackPage = await fallback.newPage();
    const start = requests.length;
    const dataImage = 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="2" height="2"/%3E';
    await mount(fallbackPage, `/module/${index}.js`, source + `<img id="local" src='${dataImage}'><style>#result{color:rgb(120,40,180)}</style>`);
    await fallbackPage.frameLocator("iframe").locator("#local").evaluate((img) => img.decode());
    await fallbackPage.waitForFunction(() => parseInt(document.querySelector("iframe").style.height) > 80);
    await fallbackPage.waitForTimeout(300);
    check(`${label}: credentialless 미지원 시 모든 외부 자산 요청 0건`, requests.length === start);
    check(`${label}: 미지원에서도 inline CSS·data 그림·높이 측정 유지`, await fallbackPage.frameLocator("iframe").locator("#result").evaluate((el) => getComputedStyle(el).color === "rgb(120, 40, 180)"));
    // CSS 코드 입력으로 HTML 요소를 끼워 넣어도 문서 이동이나 실행으로 이어지지 않는다.
    await fallbackPage.evaluate(() => window.preview.render("<p>CSS 검사</p>", '</style><meta http-equiv="refresh" content="0;url=/assets/css-escape"><script>bad()</script>'));
    await fallbackPage.waitForTimeout(200);
    check(`${label}: CSS 입력의 style 종료 태그로 refresh/script 삽입 차단`, !requests.some((r) => r.url.includes("css-escape")) && await fallbackPage.frameLocator("iframe").locator("meta[http-equiv=refresh],script:not([nonce])").count() === 0);
    await fallback.close();
  }
} finally {
  fs.writeFileSync(path.join(out, "results.json"), JSON.stringify({ browser: browser.version(), results, requests }, null, 2));
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
console.log(`${results.length}개 통과 — ${out}`);
