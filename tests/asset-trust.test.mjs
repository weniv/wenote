// 저절로 불러오는 바깥 주소 거르기 (lib/assetTrust.js): 제품이 lib/host.js에 isTrustedAssetUrl을 둔 때만 걸러진다.
// 2026-11-21 요청 "바깥 주소를 저절로 부르는 문제 … 권고하는 대로 수정": 함께 쓰는 문서(위룸)에서 남이 써 둔 주소로
// 읽는 사람의 접속 정보가 저절로 나가지 않게. wenote 앱(규칙 없음)의 동작은 그대로다.
// 여기는 글자를 바꾸는 규칙만 본다. "바깥으로 요청이 정말 나가지 않는가"는 실제 브라우저로 본다: npm run test:remote-assets
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { canAutoLoad, hasAssetRule, overrideAssetRule } from "../editor/lib/assetTrust.js";
import { loadCsvRows } from "../editor/lib/chartBlock.js";
import { fetchFileSize } from "../editor/lib/fileSize.js";
import { HTML_PREVIEW_CSP, HTML_PREVIEW_LOCAL_CSP, htmlPreviewHostPolicy, htmlPreviewPolicies } from "../editor/lib/htmlPreviewPolicy.js";
import { guardMermaidSource } from "../editor/lib/mermaid.js";
import * as host from "../editor/lib/host.js";

const OURS = "https://files.example.test";
const onlyOurs = (value) => {
  const url = new URL(value);
  return url.protocol === "https:" && url.hostname === "files.example.test";
};
const withRule = (t, rule = onlyOurs) => {
  overrideAssetRule(rule);
  t.after(() => overrideAssetRule(undefined));
};
const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const BLANK = /"data:image\/gif;base64,[A-Za-z0-9+/=]+"/;
const SAFE = "@{ shape: rect }";

test("wenote 기본값: 규칙이 없어 https 주소를 모두 받는다 (지금까지의 동작)", async (t) => {
  assert.equal(host.isTrustedAssetUrl, null);
  assert.equal(hasAssetRule(), false);
  assert.equal(canAutoLoad("https://anywhere.example/a.png"), true);
  const source = 'sequenceDiagram\n  properties A: {"icon": "https://anywhere.example/i.png"}\nflowchart TD\n  A@{ "\\x69mg": "https://anywhere.example/a.png" }\n  style A fill:url(https://anywhere.example/b.svg#p)';
  assert.equal(guardMermaidSource(source), source);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (href) => {
    calls.push(String(href));
    return new Response("월,값\n1월,3\n", { headers: { "Content-Length": "12" } });
  });
  assert.equal(await fetchFileSize("https://anywhere.example/default-rule.pdf"), 12);
  assert.deepEqual(await loadCsvRows("https://anywhere.example/default-rule.csv"), [["월", "값"], ["1월", "3"]]);
  assert.equal(calls.length, 2);
});

test("규칙을 둔 제품: 규칙에 맞는 주소만 받고, 규칙이 던지면 받지 않는다", (t) => {
  withRule(t);
  assert.equal(hasAssetRule(), true);
  assert.equal(canAutoLoad(`${OURS}/a.png`), true);
  for (const bad of ["https://evil.example/a.png", "http://files.example.test/a.png", "//files.example.test/a.png", "javascript:alert(1)", "", null, undefined, "*alias"]) {
    assert.equal(canAutoLoad(bad), false, String(bad));
  }
  overrideAssetRule(() => "yes");
  assert.equal(canAutoLoad(`${OURS}/a.png`), false, "true가 아닌 답은 받지 않는다");
});

test("첨부 파일 크기: 규칙 밖 주소는 요청을 보내지 않고 크기를 비워 둔다", async (t) => {
  withRule(t);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (href) => {
    calls.push(String(href));
    return new Response(null, { headers: { "Content-Length": "2048" } });
  });
  assert.equal(await fetchFileSize("https://evil.example/track.pdf?who=reader"), null);
  assert.equal(calls.length, 0);
  assert.equal(await fetchFileSize(`${OURS}/ours.pdf`), 2048);
  assert.deepEqual(calls, [`${OURS}/ours.pdf`]);
});

test("그래프 자료: 규칙 밖 주소는 받지 않고 올려서 쓰라고 알린다", async (t) => {
  withRule(t);
  const calls = [];
  t.mock.method(globalThis, "fetch", async (href) => {
    calls.push(String(href));
    return new Response("월,값\n1월,3\n");
  });
  await assert.rejects(loadCsvRows("https://evil.example/data.csv?who=reader"), /불러오지 않아요.*올려서/);
  assert.equal(calls.length, 0);
  assert.deepEqual(await loadCsvRows(`${OURS}/ours.csv`), [["월", "값"], ["1월", "3"]]);
  assert.deepEqual(calls, [`${OURS}/ours.csv`]);
});

test("Mermaid 속성 묶음: 읽을 수 있는 묶음은 img 값만 바꾸고, 읽을 수 없는 묶음은 통째로 버린다", (t) => {
  withRule(t);
  // 읽히는 꼴('키: 값'이 한 줄씩): 규칙 밖 그림 주소만 투명 그림으로, 나머지 글자는 그대로
  for (const [source, kept] of [
    ['A@{ img: "https://evil.example/c?d=1", label: "x", pos: "t" }', ', label: "x", pos: "t" }'],
    ["A@{ img: 'https://evil.example/c', label: 'x' }", ", label: 'x' }"],
    ["A@{ img: https://evil.example/c, label: x }", ", label: x }"],
    ['A@{ "img": "https://evil.example/c" }', " }"],
    ['A@{ label: "x",img:"//evil.example/c" }', " }"],
    ['A@{ IMG: "https://evil.example/c" }', " }"],
    ["A@{\n  img: \"http://files.example.test/plain-http.png\"\n  label: \"여러 줄 묶음\"\n}", '\n  label: "여러 줄 묶음"\n}'],
    ['A@{ label: "닫는 } 괄호", img: "https://evil.example/c" }', " }"],
  ]) {
    const out = guardMermaidSource(`flowchart TD\n  ${source}`);
    assert.match(out, BLANK, source);
    assert.ok(out.endsWith(kept), `${source} → ${out}`);
    assert.equal(out.includes("evil.example"), false, out);
  }
  // 읽히지 않는 꼴: 키를 이스케이프·별칭으로 만들거나, 값을 다음 줄에 쓰거나, 따옴표를 어긋나게 쓴 것 → 묶음째 버린다
  for (const source of [
    'A@{ "\\x69mg": "https://evil.example/c", label: "x" }',
    'A@{ a: &k img, *k : "https://evil.example/c", label: x }',
    "A@{ a: &u \"https://evil.example/c\", img: *u }",
    "A@{\n    img:\n      https://evil.example/c\n    label: x\n  }",
    'A@{\n    img:\n      "https://evil.example/c"\n  }',
    'A@{\n    label: "x\\"" # } "\n    img: https://evil.example/c\n  }',
    'A@{ img: "https://evil.example/a\n  .png", label: "x" }',
    "A@{ label: it's, img: https://evil.example/c }",
    "A@{ img: !!str https://evil.example/c }",
    // 다음 줄로 이어 쓴 값(YAML은 앞 줄 값에 붙인다): 들여쓰기가 다른 줄, 쉼표 없이 이어진 쌍
    `A@{\n    img: ${OURS}/logo.png\n      x:y@evil.example/a.png\n  }`,
    `A@{ img: ${OURS}/logo.png x: y@evil.example/a.png }`,
    `A@{ label: x\n    img: https://evil.example/c\n  }`,
    "A@{ label: x\rimg: https://evil.example/c }",
    // 역슬래시가 하나라도 있으면 읽어 보지 않는다: YAML은 \" 를 이스케이프로 읽어 따옴표 짝이 여기와 달라진다
    'A@{ img: "\\x68ttps://evil.example/c" }',
    'A@{ label: "a\\", k: ", img: https://evil.example/a.png" }',
    'A@{ label: "a\\", k: ", img: https://evil.example/a.png #" }',
    'A@{ shape: rect, label: "a\\b c" }',
    "A@{ img: >-\n  https://evil.example/c\n}",
  ]) {
    assert.equal(guardMermaidSource(`flowchart TD\n  ${source}\n  A --> B`), `flowchart TD\n  A${SAFE}\n  A --> B`, source);
  }
  // 그림이 없는 보통 묶음, 규칙에 맞는 그림, 글 속의 'img'는 한 글자도 바꾸지 않는다
  for (const plain of [
    'A@{ shape: rect, label: "보통 노드" }',
    'A@{ shape: rect, label: "img: photo" }',
    `A@{ img: "${OURS}/logo.png", label: "우리 그림", pos: "t", w: 60, h: 60, constraint: "off" }`,
    'A@{ img: "data:image/png;base64,AAAA" }',
    "A[시작] --> B{img: 설명}",
    'C["img: https://evil.example/c 라고 쓴 글"]',
  ]) {
    assert.equal(guardMermaidSource(`flowchart TD\n  ${plain}`), `flowchart TD\n  ${plain}`, plain);
  }
});

test("Mermaid 서식·참여자 속성: 서식 줄의 바깥 url(…)·image-set(…)·이스케이프, 시퀀스 그림의 properties를 지운다", (t) => {
  withRule(t);
  assert.equal(
    guardMermaidSource("style A fill:url(https://evil.example/p.svg#a),stroke:url('//evil.example/s');\nstyle B fill:url(#grad)"),
    "style A fill:none,stroke:none;\nstyle B fill:url(#grad)"
  );
  // 서식 줄에서는 규칙에 맞는 주소도 불러오지 않는다(Mermaid가 #이름; 을 바꿔 호스트가 달라질 수 있다). 문서 안 조각·data 그림은 남긴다
  assert.equal(guardMermaidSource(`classDef k fill:url("${OURS}/p.svg#a")`), "classDef k fill:none");
  assert.equal(guardMermaidSource('style A fill:url("data:image/png;base64,AAAA")'), 'style A fill:url("data:image/png;base64,AAAA")');
  // 같은 줄에서 ; 뒤에 온 서식 줄, CSS 이스케이프(\75rl( = url(), image-set
  assert.equal(guardMermaidSource("A[hi] --> B; style A fill:url(https://evil.example/p.svg#a)"), "A[hi] --> B; style A fill:none");
  assert.equal(guardMermaidSource("classDef c color:red,background:\\75rl(https://evil.example/a.png)").includes("evil.example"), true, "이스케이프를 지워 url( 꼴이 아니게 된다");
  assert.equal(/\\|url\(/.test(guardMermaidSource("classDef c color:red,background:\\75rl(https://evil.example/a.png)")), false);
  assert.equal(guardMermaidSource("style A background-image:image-set('https://evil.example/a.png' 1x)"), "style A background-image:none");
  // 지시문은 본문에서 빼 맨 뒤로 옮긴다(Mermaid는 어디에 있든 같은 지시문으로 읽는다)
  assert.equal(guardMermaidSource('%%{init: {"themeCSS": ".node{background:url(https://evil.example/x)}"}}%%'), '\n%%{init: {"themeCSS": ".node{background:none}"}}%%');
  assert.equal(guardMermaidSource("%%{init: {'theme': 'forest'}}%%\nflowchart TD\n  A --> B"), "flowchart TD\n  A --> B\n%%{init: {'theme': 'forest'}}%%");
  assert.equal(
    guardMermaidSource("---\nconfig:\n  themeCSS: '.node{background:url(https://evil.example/f)}'\n---\nflowchart TD\n  A --> B\n  linkStyle 0 stroke:url(https://evil.example/l)").includes("evil.example"),
    false
  );
  // 노드 글자 속의 url(…)·링크 주소는 서식이 아니다: 그대로 둔다
  for (const plain of ['flowchart TD\n  A["background: url(https://evil.example/bg.png)"] --> B', 'flowchart TD\n  A["https://evil.example 를 보세요"]\n  click A href "https://evil.example/page"']) {
    assert.equal(guardMermaidSource(plain), plain);
  }
  // 시퀀스 그림의 참여자 속성 줄은 뺀다. 다른 그림에서 'properties'로 시작하는 줄은 그대로다
  assert.equal(
    guardMermaidSource('sequenceDiagram\n  participant A\n  properties A: {"icon": "https://evil.example/i.png"}\n  details A: {"x": "y"}\n  A->>A: hi'),
    "sequenceDiagram\n  participant A\n\n\n  A->>A: hi"
  );
  assert.equal(guardMermaidSource("flowchart TD\n  properties --> details"), "flowchart TD\n  properties --> details");
});

test("Mermaid 원고는 Mermaid가 읽는 차례대로 다듬은 뒤에 본다 (주석·지시문·따옴표 바꿈으로 비켜 가지 못한다)", (t) => {
  withRule(t);
  const NBSP = String.fromCharCode(0xa0);
  const BOM = String.fromCharCode(0xfeff);
  // 주석 줄은 Mermaid처럼 지운다: 주석에 숨긴 } 로 묶음의 끝을 속이지 못한다
  assert.equal(guardMermaidSource("flowchart TD\n  %% img: https://evil.example/c\n  A --> B"), "flowchart TD\n  A --> B");
  assert.equal(guardMermaidSource("flowchart TD\n  A@{\n  %% }\n    img: https://evil.example/a.png\n  }").includes("evil.example"), false);
  assert.equal(guardMermaidSource('flowchart TD\n  A@{ img: https://evil.example/a.png\n  %% "\n  }'), `flowchart TD\n  A${SAFE}`);
  // 줄바꿈은 \n 하나로, <태그 …> 안의 ="…"는 ='…'로 (Mermaid가 하는 그대로)
  assert.equal(guardMermaidSource('flowchart TD\r\n  A["<b class="k">x</b>"] --> B\r\n'), "flowchart TD\n  A[\"<b class='k'>x</b>\"] --> B\n");
  // 지시문을 지운 자리에서 붙는 낱말: 서식 줄 이름, url(, properties
  for (const source of [
    "classDiagram\n  class A\n  sty%%{x}%%le A background:url(https://evil.example/a.png)",
    "classDiagram\n  class A\n  style A background:ur%%{x}%%l(https://evil.example/a.png)",
    "classDiagram\n  class A\n  %%{x}%%style A background:url(https://evil.example/a.png)",
    "classDiagram\n  class A\n  style A background:ur%\\%{x}%\\%l(https://evil.example/a.png)",
    "classDiagram\n  class A\n  style A background:ur%%%{y}%%{x}%%l(https://evil.example/a.png)",
    `classDiagram\n  class A\n${NBSP}style A background:url(https://evil.example/a.png)`,
    "classDiagram\n  class A\n\fstyle A background:url(https://evil.example/a.png)",
    'classDiagram\n  class A\n  style A background:url("https://evil.example/a).png")',
    "classDiagram\n  class A\n  style A background:url(https://evil.example/a.png",
    'classDiagram\n  class A\n  style A background:url("https://evil.example/a.png"',
    `classDiagram\n  class A\n  style A background:url(${OURS}#a;.evil.example/a.png)`,
    "classDiagram\r  class A\r  style A background:url(https://evil.example/a.png)\r",
  ]) {
    const out = guardMermaidSource(source);
    assert.equal(/(?:url|image-set)\(/i.test(out.replace(/%%\{[\s\S]*$/, "")), false, `${JSON.stringify(source)} → ${JSON.stringify(out)}`);
    // 한 번 더 다듬어도(= Mermaid가 다시 읽어도) 달라지지 않는다
    assert.equal(guardMermaidSource(out.replace(/\n%%\{[\s\S]*$/, "")), out.replace(/\n%%\{[\s\S]*$/, ""), JSON.stringify(source));
  }
  for (const source of [
    `%%{init: {}}%%sequenceDiagram\n  participant A\n  properties A: {"icon": "https://evil.example/i.png"}\n  A->>A: hi`,
    `${BOM}sequenceDiagram\n  participant A\n  properties A: {"icon": "https://evil.example/i.png"}\n  A->>A: hi`,
    'sequenceDiagram\n  participant A; properties A: {"icon": "https://evil.example/i.png"}\n  A->>A: hi',
    `sequenceDiagram\n  participant A\n${NBSP}properties A: {"icon": "https://evil.example/i.png"}\n  A->>A: hi`,
    'sequenceDiagram\n  participant A\n  %%{x}%%properties A: {"icon": "https://evil.example/i.png"}\n  A->>A: hi',
    'sequenceDiagram\n  participant A\n  prop%%{x}%%erties A: {"icon": "https://evil.example/i.png"}\n  A->>A: hi',
  ]) {
    assert.equal(guardMermaidSource(source).includes("evil.example"), false, JSON.stringify(source));
  }
  // 주석·지시문 뒤에 있던 --- 묶음은 다듬은 뒤에도 설정(frontmatter)으로 읽히지 않는다: 앞에 줄을 하나 둔다
  for (const source of [
    "%% 주석\n---\nconfig:\n  sankey:\n    linkColor: url(https://evil.example/p.svg#a)\n---\nsankey-beta\n\nA,B,10",
    "%%{init: {}}%%\n---\nconfig:\n  sankey:\n    linkColor: url(https://evil.example/p.svg#a)\n---\nsankey-beta\n\nA,B,10",
    "%%{x}%%---\nconfig:\n  sankey:\n    linkColor: url(https://evil.example/p.svg#a)\n---\nsankey-beta\n\nA,B,10",
  ]) {
    assert.equal(guardMermaidSource(source).startsWith("\n---\n"), true, JSON.stringify(guardMermaidSource(source)));
  }
  // 설정 글(frontmatter·지시문)에 역슬래시가 있거나, 거른 뒤에도 주소를 부르는 CSS가 남으면 그리지 않는다
  const BS = String.fromCharCode(92);
  for (const source of [
    `%%{init: {"sankey": {"linkColor": "${BS}${BS}75rl(https://evil.example/p.svg#a)"}}}%%\nsankey-beta\n\nA,B,10`,
    `%%{init: {"sankey": {"linkColor": "${BS}u0075rl(https://evil.example/p.svg#a)"}}}%%\nsankey-beta\n\nA,B,10`,
    `%%{init: {"sankey": {"linkColor": "url(${BS}"https://evil.example/p).svg#a${BS}")"}}}%%\nsankey-beta\n\nA,B,10`,
    "%%{init: {'sankey': {'linkColor': 'url(https://evil.example/p.svg#a'}}}%%\nsankey-beta\n\nA,B,10",
    `---\nconfig:\n  sankey:\n    linkColor: '${BS}75rl(https://evil.example/p.svg#a)'\n---\nsankey-beta\n\nA,B,10`,
    "---\nconfig:\n  sankey:\n    linkColor: url(https://evil.example/p.svg\n---\nsankey-beta\n\nA,B,10",
    `---\nconfig:\n  sankey:\n    linkColor: url("${OURS}/p.svg#a")\n---\nsankey-beta\n\nA,B,10`,
  ]) {
    assert.equal(guardMermaidSource(source), "", JSON.stringify(source));
  }
  assert.equal(guardMermaidSource("---\ntitle: 제목\n---\n%%{init: {'theme': 'forest'}}%%\nflowchart LR\n  A --> B"), "---\ntitle: 제목\n---\nflowchart LR\n  A --> B\n%%{init: {'theme': 'forest'}}%%");
  // 너무 긴 글, 다듬어도 끝나지 않는 글은 빈 글을 돌려준다(그리지 않는다)
  assert.equal(guardMermaidSource(`flowchart TD\n  A --> B\n${"%% x\n".repeat(12000)}`), "");
});

test("Mermaid 그리기: 규칙이 있으면 막는 설정으로 그리고, 믿는 원고(trusted)·규칙 없는 제품은 지금까지처럼 그린다", () => {
  const source = read("editor/lib/mermaid.js");
  assert.match(source, /export const renderMermaidSvg = \(source, theme = "default", \{ trusted = false \} = \{\}\) =>/);
  assert.match(source, /const guard = hasAssetRule\(\) && !trusted;/);
  assert.match(source, /mermaid\.initialize\(guard \? guardedConfig\(createMermaidConfig\(theme\)\) : createMermaidConfig\(theme\)\);/);
  assert.match(source, /const text = guard \? guardMermaidSource\(source\) : source;/);
  // 그리기 전에 Mermaid가 읽은 결과(노드 img·참여자 icon·서식 값)를 보고, 바깥 주소가 있으면 그리지 않는다
  assert.match(source, /if \(guard\) \{\s+if \(!text\.trim\(\) && String\(source \?\? ""\)\.trim\(\)\) throw new Error\(REFUSED\);[\s\S]+?const diagram = await mermaid\.mermaidAPI\.getDiagramFromText\(text\);\s+if \(loadsOutside\(diagram\.db\)\) throw new Error\(REFUSED\);\s+\}/);
  assert.match(source, /mermaid\.render\(`weniv-mermaid-\$\{mermaidCount\}`, text\)/);

  assert.match(source, /return useNaturalSize\(svg, guard\);/);
  // 라벨의 그림·서식 태그를 지우고, 원고가 themeCSS와 이 설정을 되돌리지 못하게 잠근다
  assert.match(source, /FORBID_TAGS: \["img", "image", "picture", "source", "video", "audio", "track", "style",/);
  assert.match(source, /FORBID_ATTR: \["style", "background", "poster", "src", "srcset",/);
  assert.match(source, /secure: \[\.\.\.DEFAULT_SECURE, "themeCSS", "dompurifyConfig", "fontFamily", "altFontFamily", "themeVariables"\]/);
  // 다 그린 SVG의 색·서식 값에 남은 주소 부르는 함수는 인수를 읽지 않고 이름째 끊는다(닫지 않은 url(, 따옴표 안의 ")")
  assert.match(source, /if \(value && fetchesByCss\(value\)\) node\.setAttribute\(name, unescapeCss\(value\)\.replace\(CSS_IMAGE_SET, "none"\)\.replace\(CSS_FETCH, "\$1 \("\)\);/);
  assert.match(source, /const named = key !== "links" && key !== "properties";/);

  // 빈 주소는 넣지 않는다: Mermaid가 그림이 뜨기를 끝없이 기다려 뒤의 그림까지 멈춘다
  assert.match(source, /BLANK_IMAGE = "data:image\/gif;base64,/);
});

test("HTML 미리보기 정책: 허락한 호스트만 여는 정책은 구문을 끼워 넣을 수 없고, hosts를 주지 않으면 지금까지와 같다", () => {
  assert.deepEqual(htmlPreviewPolicies({ allowRemote: true }), [HTML_PREVIEW_CSP]);
  assert.deepEqual(htmlPreviewPolicies({ allowRemote: false, hosts: ["a.example"] }), [HTML_PREVIEW_CSP, HTML_PREVIEW_LOCAL_CSP]);
  assert.deepEqual(htmlPreviewPolicies({ allowRemote: true, hosts: [] }), [HTML_PREVIEW_CSP, HTML_PREVIEW_LOCAL_CSP]);
  assert.equal(
    htmlPreviewHostPolicy(["A.example", "a.example", "cdn.example:8443"]),
    "style-src 'unsafe-inline' https://a.example https://cdn.example:8443; img-src https://a.example https://cdn.example:8443 data: blob:; font-src https://a.example https://cdn.example:8443 data:; media-src https://a.example https://cdn.example:8443"
  );
  for (const bad of ["*", "*.example", "a.example; script-src *", "a.example 'unsafe-eval'", "https://a.example", "a.example/path", "", "-a.example", "a_b.example"]) {
    assert.equal(htmlPreviewHostPolicy([bad]), HTML_PREVIEW_LOCAL_CSP, bad);
  }
});

test("HTML 미리보기: remote \"ask\"는 누르기 전에는 닫고 누른 뒤에는 허락한 호스트만 연다. 기본값 \"auto\"는 그대로다", () => {
  const preview = read("editor/components/htmlPreview.js");
  assert.match(preview, /remote = "auto", onRemoteChange = null \} = \{\}\) =>/);
  // 세어 본 결과가 아니라 허락 여부로 연다: 세는 것이 놓쳐도 누르기 전에는 닫혀 있고, 누른 뒤에도 허락 목록 밖은 닫혀 있다
  assert.match(preview, /const allowRemote = supported && \(!asks \|\| remoteAllowed\);/);
  assert.match(preview, /previewDocument\(doc, renderNonce, \{ allowRemote, hosts: asks \? \[\.\.\.allowedHosts\] : null, css, defaultStyle \}\)/);
  assert.match(preview, /htmlPreviewPolicies\(\{ allowRemote, nonce, hosts \}\)/);
  assert.match(preview, /allowRemote\(\) \{\n\s+if \(remote !== "ask" \|\| renderedSource === null\) return;\n\s+remoteAllowed = true;/);
  // noscript는 읽는 쪽(스크립트 꺼짐)과 틀 안(켜짐)에서 다르게 읽혀 지운 요소가 되살아난다: 통째로 지운다
  assert.match(preview, /const DISALLOWED = new Set\(\["script", "noscript", /);
  assert.match(preview, /"mglyph", "malignmark"\]\);/);
  // 지운 글을 다시 읽어도 지울 것이 없을 때까지 되풀이하고(MathML·table이 요소를 옮겨 되살리는 것), 다 만든 글도 한 번 더 읽어 본다
  assert.match(preview, /const doc = settle\(source\) \|\| parse\(/);
  assert.match(preview, /if \(isSafe\(html, contents, nonce\)\) return html;/);
  const view = read("editor/components/codeBlockView.js");
  assert.match(view, /htmlPreviewRemote = "auto"/);
  assert.match(view, /remoteButton\.addEventListener\("click", \(\) => html\.allowRemote\(\)\);/);
  const editor = read("editor/components/ContentEditor.jsx");
  assert.match(editor, /htmlPreviewRemote = "auto",/);
  assert.match(editor, /createCodeBlockView\(\{ mermaidPreview: true, htmlPreview, htmlPreviewRemote, codeRunner, chartTools: /);
});
