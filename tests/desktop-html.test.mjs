// 데스크톱 앱의 HTML 편집: 블록 편집기 왕복, 문서 모양 그대로 편집 결과 끼워 넣기, 내보내기
import assert from "node:assert/strict";
import test from "node:test";
import { fromHtml } from "hast-util-from-html";
import { blocksToHtml, htmlToBlocks } from "../desktop/renderer/html/htmlBlocks.js";
import { findElement, parseHtmlDocument, spliceBody } from "../desktop/renderer/html/htmlSplice.js";
import { markdownToStandaloneHtml } from "../desktop/renderer/html/exportHtml.js";
import { isNetworkUrl, rehypeSafePreview } from "../desktop/renderer/html/safePreview.js";
import { toHtml } from "hast-util-to-html";

const SIMPLE = `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <title>메모</title>
</head>
<body>
  <h1>회의 메모</h1>
  <p>첫 문단에 <strong>굵게</strong>와 <a href="https://weniv.co.kr">링크</a>.</p>
  <ul>
    <li>하나</li>
    <li>둘</li>
  </ul>
  <table>
    <thead><tr><th>이름</th><th>역할</th></tr></thead>
    <tbody><tr><td>위니브</td><td>운영</td></tr></tbody>
  </table>
  <p><img src="images/a.png" alt="그림"></p>
</body>
</html>
`;

const REPORT = `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<style>
  .cover { padding: 40mm 0; text-align: center; }
  table.gov td { border: 1px solid #999; }
</style>
</head>
<body>
<section class="cover">
  <h1>『사업명』 결과보고서</h1>
  <p class="date">2026. 10.</p>
</section>
<section class="page">
  <h2>Ⅰ. 사업 개요</h2>
  <table class="gov">
    <tr><td>구분</td><td>내용&nbsp;요약</td></tr>
    <tr><td>기간</td><td>2026.&nbsp;9.&nbsp;~&nbsp;10.</td></tr>
  </table>
</section>
</body>
</html>
`;

const editBody = (html) => findElement(fromHtml(html), "body");

test("단순 HTML은 블록 편집기로, CSS가 있는 보고서는 문서 모양 그대로 연다", () => {
  assert.equal(htmlToBlocks(SIMPLE).mode, "blocks");
  assert.equal(htmlToBlocks(REPORT).mode, "page");
  assert.equal(htmlToBlocks('<p class="note">x</p>').mode, "page");
  assert.equal(htmlToBlocks("<p>x</p><!-- 메모 -->").mode, "page");
});

test("단순 HTML: 고치지 않으면 원문 그대로, 고친 블록만 다시 쓴다", () => {
  const { markdown, layout } = htmlToBlocks(SIMPLE);
  assert.match(markdown, /^# 회의 메모\n\n첫 문단에 \*\*굵게\*\*와 \[링크\]\(https:\/\/weniv\.co\.kr\)\./);
  assert.match(markdown, /!\[그림\]\(images\/a\.png\)/);
  assert.equal(blocksToHtml(markdown, layout), SIMPLE);

  const edited = blocksToHtml(markdown.replace("- 둘", "- 둘\n- 셋"), layout);
  assert.equal(edited, SIMPLE.replace(/<ul>[^]*?<\/ul>/, "<ul>\n<li>하나</li>\n<li>둘</li>\n<li>셋</li>\n</ul>"));
  // 다른 블록과 <head>는 그대로다
  assert.ok(edited.includes("  <title>메모</title>\n"));
  assert.ok(edited.includes('  <p>첫 문단에 <strong>굵게</strong>와 <a href="https://weniv.co.kr">링크</a>.</p>\n'));
});

test("단순 HTML: 블록을 새로 넣고, 지우고, 옮긴다", () => {
  const { markdown, layout } = htmlToBlocks(SIMPLE);
  const blocks = markdown.split("\n\n");
  const moved = [blocks[1], blocks[0], "새 문단", ...blocks.slice(3)].join("\n\n");
  const html = blocksToHtml(moved, layout);
  assert.ok(html.indexOf("<p>첫 문단에") < html.indexOf("<h1>회의 메모</h1>"));
  assert.ok(html.includes("<p>새 문단</p>"));
  assert.ok(!html.includes("<li>하나</li>"));
});

test("내용 없는 HTML에 블록을 쓴다", () => {
  const source = "<!doctype html>\n<html><head><title>빈 문서</title></head><body>\n</body></html>\n";
  const { markdown, layout } = htmlToBlocks(source);
  assert.equal(markdown, "");
  assert.equal(blocksToHtml("# 제목", layout), "<!doctype html>\n<html><head><title>빈 문서</title></head><body>\n<h1>제목</h1>\n</body></html>\n");
});

test("문서 모양 그대로: 고치지 않으면 원문 그대로 (엔터티·공백 포함)", () => {
  const tree = parseHtmlDocument(REPORT);
  assert.equal(spliceBody(REPORT, tree, editBody(REPORT)), REPORT);
});

test("문서 모양 그대로: 고친 칸만 바뀌고 나머지 원문 표기는 남는다", () => {
  const tree = parseHtmlDocument(REPORT);
  const edited = REPORT.replace("<td>구분</td>", "<td>구분(고침)</td>");
  const result = spliceBody(REPORT, tree, editBody(edited));
  assert.equal(result, edited);
  assert.ok(result.includes("2026.&nbsp;9.&nbsp;~&nbsp;10."));
});

test("문서 모양 그대로: 문단을 늘리면 그 부모만 다시 쓴다", () => {
  const tree = parseHtmlDocument(REPORT);
  const edited = REPORT.replace('<p class="date">2026. 10.</p>', '<p class="date">2026. 10.</p><p>위니브</p>');
  const result = spliceBody(REPORT, tree, editBody(edited));
  assert.ok(result.includes("<p>위니브</p>"));
  // 다른 section과 <head>는 원문 그대로
  assert.ok(result.includes("<td>내용&nbsp;요약</td>"));
  assert.ok(result.startsWith(REPORT.slice(0, REPORT.indexOf("<body>"))));
});

test("문서 모양 그대로: 편집 중 쪼개진 글자 노드도 같은 내용이면 원문 그대로", () => {
  const tree = parseHtmlDocument(REPORT);
  const body = editBody(REPORT);
  const h1 = findElement(body, "h1");
  const [text] = h1.children;
  h1.children = [{ type: "text", value: text.value.slice(0, 3) }, { type: "text", value: "" }, { type: "text", value: text.value.slice(3) }];
  assert.equal(spliceBody(REPORT, tree, body), REPORT);
});

test("문서 모양 그대로: 고친 글자 노드도 고친 곳 말고는 원래 표기(&nbsp;·&amp;)를 지킨다", () => {
  const source = '<!doctype html>\n<html><head><style>p{}</style></head><body>\n<h1>사업 R&amp;R 정리</h1>\n<div class="prompt">In&nbsp;[1]:</div>\n</body></html>\n';
  const tree = parseHtmlDocument(source);
  const body = editBody(source);
  const prompt = findElement(body, "div");
  prompt.children[0].value = `QZ${prompt.children[0].value}`;
  findElement(body, "h1").children[0].value = "사업 R&R 정리표";
  assert.equal(spliceBody(source, tree, body), source.replace("In&nbsp;", "QZIn&nbsp;").replace("R&amp;R 정리", "R&amp;R 정리표"));
});

test("문서 모양 그대로: <body>에 붙은 쪽 윤곽 표시와 편집 화면이 덧붙인 요소는 저장하지 않는다", () => {
  const source = '{% load static %}\n<!DOCTYPE html>\n<html>\n<head><title>문서</title></head>\n<body>\n<div class="progress">글</div>\n</body>\n</html>\n';
  const tree = parseHtmlDocument(source);
  const body = editBody(source);
  // 쪽 첫 블록을 감싼 <body>에 간격 표시가 붙는다 (Paginator)
  body.properties = { ...body.properties, dataPageGapMargin: "", style: "--page-gap-margin: 24px" };
  // <head> 앞에 글이 있는 템플릿 문서는 덧붙인 <base>·보안 정책이 <body>로 간다
  body.children.unshift(
    { type: "element", tagName: "meta", properties: { dataWenoteEditor: "", httpEquiv: ["Content-Security-Policy"], content: "default-src 'none'" }, children: [] },
    { type: "element", tagName: "base", properties: { dataWenoteEditor: "", href: "wenote-no-folder:/" }, children: [] }
  );
  assert.equal(spliceBody(source, tree, body), source);
});

test("<body> 태그 없는 HTML 조각", () => {
  const source = "<h1>제목</h1>\n<p>본문</p>\n";
  const tree = parseHtmlDocument(source);
  assert.equal(spliceBody(source, tree, editBody(source)), source);
  assert.equal(spliceBody(source, tree, editBody("<h1>제목!</h1>\n<p>본문</p>\n")), "<h1>제목!</h1>\n<p>본문</p>\n");
});

test("마크다운 → HTML 내보내기: 파일 하나, wenote로 다시 열면 블록 편집기", async () => {
  const markdown = "# 보고\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n```mermaid\nflowchart LR\n  A --> B\n```\n";
  const html = await markdownToStandaloneHtml(markdown, {
    fallbackTitle: "x",
    renderMermaid: async () => '<svg viewBox="0 0 10 10"><style>\n.a{}\n\n.b{}\n</style><rect/></svg>',
  });
  assert.match(html, /<title>보고<\/title>/);
  assert.match(html, /<meta name="generator" content="wenote">/);
  assert.match(html, /<figure class="mermaid"><svg/);
  assert.match(html, /break-inside: avoid/);
  const reopened = htmlToBlocks(html);
  assert.equal(reopened.mode, "blocks");
  assert.equal(blocksToHtml(reopened.markdown, reopened.layout), html);
  assert.match(reopened.markdown, /^# 보고\n\n\| a \| b \|/);
});

test("교재 모드 내보내기: 상자 지시문은 div로, 글 안의 :9 는 글자로", async () => {
  const html = await markdownToStandaloneHtml(":::div{.callout}\n안내\n:::\n\n화면 비율 16:9\n", { fallbackTitle: "x", book: true });
  assert.match(html, /<div class="callout">\s*<p>안내<\/p>\s*<\/div>/);
  assert.match(html, /16:9/);
});

test("문서 모양 그대로: 표에 행을 넣거나 지워도 다른 행의 원문 표기는 남는다", () => {
  const tree = parseHtmlDocument(REPORT);
  const added = REPORT.replace("<tr><td>구분</td>", "<tr><td>새 행</td><td></td></tr><tr><td>구분</td>");
  const addedResult = spliceBody(REPORT, tree, editBody(added));
  assert.ok(addedResult.includes("<tr><td>새 행</td><td></td></tr><tr><td>구분</td><td>내용&nbsp;요약</td></tr>"));
  assert.ok(addedResult.includes("2026.&nbsp;9.&nbsp;~&nbsp;10."));

  const removed = REPORT.replace("    <tr><td>구분</td><td>내용&nbsp;요약</td></tr>\n", "");
  assert.equal(spliceBody(REPORT, tree, editBody(removed)), removed);
});

test("미리보기: 원고의 HTML은 그리되, 페이지를 옮기거나 네트워크 경로를 읽는 것은 뺀다", () => {
  const tree = fromHtml(
    [
      '<div align="center"><b>가운데</b></div>',
      '<details><summary>열기</summary>내용</details>',
      '<meta http-equiv="refresh" content="0;url=https://example.com">',
      '<iframe src="https://example.com"></iframe>',
      '<img src="//server/share/a.png" alt="원격">',
      '<img src="images/a.png" onerror="alert(1)" srcset="//server/b.png 2x" alt="로컬">',
      '<p style="background: url(//server/c.png)">서식</p>',
      '<p style="color: red">빨강</p>',
    ].join(""),
    { fragment: true }
  );
  rehypeSafePreview()(tree);
  const html = toHtml(tree);
  assert.match(html, /<div align="center"><b>가운데<\/b><\/div>/);
  assert.match(html, /<details>/);
  assert.doesNotMatch(html, /<meta|<iframe|onerror|srcset|server/);
  assert.match(html, /<img src="images\/a.png" alt="로컬">/);
  assert.match(html, /<p style="color: red">빨강<\/p>/);
});

test("미리보기: 네트워크 경로는 어떤 표기로 써도 막는다", () => {
  for (const url of ["//evil/x.png", "\\\\evil\\x.png", "/\\evil/x.png", "file://evil/x.png", "file:////evil/x.png", "file:\\\\evil/x.png"]) {
    assert.ok(isNetworkUrl(url), url);
  }
  for (const url of ["images/a.png", "/Users/me/a.png", "C:/a.png", "file:///C:/a.png", "file:///Users/me/a.png", "https://weniv.co.kr", "#목차"]) {
    assert.ok(!isNetworkUrl(url), url);
  }
});

test("내보낸 HTML의 제목에 주소 이름(id)을 달고, 다시 열어도 제목 블록으로 연다", async () => {
  const { htmlToBlocks: toBlocks, blocksToHtml: toHtml } = await import("../desktop/renderer/html/htmlBlocks.js");
  const html = await markdownToStandaloneHtml("# 보고서\n\n- [개요](#개요)\n\n## 개요\n\n## 개요\n", { fallbackTitle: "x" });
  assert.deepEqual(html.match(/<h[12] id="[^"]+">/g), ['<h1 id="보고서">', '<h2 id="개요">', '<h2 id="개요-1">']);
  const blocks = toBlocks(html);
  assert.equal(blocks.mode, "blocks");
  assert.match(blocks.markdown, /^# 보고서\n/);
  // 고친 제목만 새로 쓰되 주소 이름을 달고(목차 링크가 계속 동작하게), 그대로인 제목은 id까지 원문 그대로 둔다
  const saved = toHtml(blocks.markdown.replace("## 개요\n", "## 새 제목\n"), blocks.layout);
  assert.match(saved, /<h2 id="새-제목">새 제목<\/h2>/);
  assert.equal(toBlocks(saved).mode, "blocks");
  assert.match(saved, /<h1 id="보고서">보고서<\/h1>/);
  assert.equal(toBlocks('<html><body><h2 id="custom">제목</h2><p>글</p></body></html>').mode, "page");
});

test("쪽 윤곽은 인쇄 서식으로 그린다: print 조건은 화면에도, screen 조건은 끈다", async () => {
  const { printMediaText } = await import("../desktop/renderer/html/printLayout.js");
  assert.equal(printMediaText("print"), "all");
  assert.equal(printMediaText("screen"), "not all");
  assert.equal(printMediaText("screen and (max-width: 800px)"), "not all");
  assert.equal(printMediaText("print and (orientation: landscape)"), "all and (orientation: landscape)");
  assert.equal(printMediaText("not print"), "not all");
  assert.equal(printMediaText("not screen"), "all");
  assert.equal(printMediaText("(max-width: 600px)"), "(max-width: 600px)");
  assert.equal(printMediaText("screen, print"), "not all, all");
});

test("문서 모양 그대로: Firefox가 빈 칸에 넣은 <br>은 저장하지 않는다", () => {
  const source = '<!doctype html>\n<html><head><style>td{}</style></head><body>\n<table><tr><td>소계</td><td></td><td class="num">4,644,000</td></tr></table>\n</body></html>\n';
  const tree = parseHtmlDocument(source);
  const body = editBody(source);
  const cells = [];
  const visit = (node) => (node.tagName === "td" ? cells.push(node) : (node.children || []).forEach(visit));
  visit(body);
  cells[1].children = [{ type: "element", tagName: "br", properties: {}, children: [] }];
  assert.equal(spliceBody(source, tree, body), source);
  // 사용자가 넣은 줄바꿈(글자와 함께)은 남는다
  cells[1].children = [{ type: "text", value: "메모" }, { type: "element", tagName: "br", properties: {}, children: [] }];
  assert.match(spliceBody(source, tree, body), /<td>메모<br><\/td>/);
});
