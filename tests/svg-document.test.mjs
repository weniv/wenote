// 파일 → 새 HTML 문서·새 SVG 그림, SVG 그림 문서(.svg) 열기·저장·미리보기
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { htmlToBlocks } from "../desktop/renderer/html/htmlBlocks.js";
import { svgDataUrl, svgExportHtml, svgProblem } from "../desktop/renderer/svg/svgDocument.js";

const require = createRequire(import.meta.url);

/**
 * 브라우저 DOMParser 흉내: 맨 바깥 요소 이름만 읽고, 태그가 닫히지 않았으면 크로미움처럼 parsererror를 넣는다.
 * 여기서는 parsererror를 알림 문구로 바꾸는 것만 본다.
 */
class DOMParser {
  parseFromString(source) {
    const unclosed = /<[^>]*$/.test(source);
    const root = /<\s*([a-zA-Z][\w:-]*)/.exec(source)?.[1] || "";
    const errors = unclosed ? [{ textContent: "This page contains the following errors:error on line 3 at column 5: Couldn't find end of Start Tag" }] : [];
    return { getElementsByTagName: (name) => (name === "parsererror" ? errors : []), documentElement: { localName: root } };
  }
}

const {
  decodeBytes,
  documentKind,
  encodeBytes,
  isDocumentPath,
  isSvgPath,
  kindExtension,
  newDocumentContent,
  untitledIdFor,
  untitledKind,
} = require("../desktop/main/textFile.cjs");

test("SVG 파일은 문서로 열고 종류는 svg다", () => {
  assert.equal(isSvgPath("C:/그림/로고.SVG"), true);
  assert.equal(isDocumentPath("/home/a/logo.svg"), true);
  assert.equal(documentKind("/home/a/logo.svg"), "svg");
  assert.equal(documentKind("/home/a/page.html"), "html");
  assert.equal(documentKind("/home/a/note.md"), "markdown");
  assert.equal(documentKind(null), "markdown");
  assert.equal(isDocumentPath("/home/a/photo.png"), false);
});

test("저장할 때 붙이는 확장자는 문서 종류를 따른다", () => {
  assert.equal(kindExtension("markdown"), "md");
  assert.equal(kindExtension("html"), "html");
  assert.equal(kindExtension("svg"), "svg");
  assert.equal(kindExtension(undefined), "md");
});

test("새 문서 보관 이름에 종류를 담아, 다시 켤 때 같은 종류로 되살린다", () => {
  const id = "0b7c6a1e-2f0d-4d55-9a0c-2a5d3d1f8e11";
  assert.equal(untitledIdFor("markdown", id), id);
  assert.equal(untitledIdFor(undefined, id), id);
  assert.equal(untitledKind(untitledIdFor("html", id)), "html");
  assert.equal(untitledKind(untitledIdFor("svg", id)), "svg");
  // 예전 새 문서(이름만)와 이름이 없는 탭은 마크다운
  assert.equal(untitledKind(id), "markdown");
  assert.equal(untitledKind(undefined), "markdown");
});

test("새 HTML 문서는 블록 편집으로 열리고, 새 마크다운은 빈 문서다", () => {
  assert.equal(newDocumentContent("markdown"), "");
  const html = newDocumentContent("html");
  assert.match(html, /^<!DOCTYPE html>/);
  assert.match(html, /<meta charset="utf-8">/);
  const blocks = htmlToBlocks(html);
  assert.equal(blocks.mode, "blocks");
  assert.match(blocks.markdown, /^# 제목 없음/);
});

test("새 SVG 그림은 바로 그릴 수 있는 SVG다", () => {
  const svg = newDocumentContent("svg");
  assert.equal(svgProblem(svg, DOMParser), null);
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
});

test("SVG 파일은 고치지 않으면 바이트 그대로 저장한다 (CRLF·BOM)", () => {
  const raw = "\uFEFF<svg xmlns=\"http://www.w3.org/2000/svg\">\r\n  <text>한글</text>\r\n</svg>\r\n";
  const bytes = Buffer.from(raw, "utf8");
  const { content, format } = decodeBytes(bytes);
  assert.equal(content.includes("\r"), false);
  assert.deepEqual(encodeBytes(content, format), bytes);
});

test("미리보기 주소는 원문을 그대로 담은 data: 주소다", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><text># 50% & "한글"</text></svg>';
  const url = svgDataUrl(svg);
  assert.match(url, /^data:image\/svg\+xml;charset=utf-8,/);
  assert.equal(decodeURIComponent(url.slice(url.indexOf(",") + 1)), svg);
});

test("내보내기 HTML은 그림을 <img>로 넣어 SVG 속 스크립트가 돌지 않는다", () => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script><circle r="4"/></svg>';
  const html = svgExportHtml(svg, '로고 <"초안">.svg');
  assert.equal(/<script/i.test(html), false);
  assert.match(html, /<img src="data:image\/svg\+xml;charset=utf-8,/);
  assert.match(html, /<title>로고 &lt;&quot;초안&quot;&gt;\.svg<\/title>/);
});

test("원문에 잘못 쓴 곳을 알린다", () => {
  assert.equal(svgProblem('<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>', DOMParser), null);
  assert.equal(svgProblem("   ", DOMParser), "내용이 비어 있어요.");
  assert.equal(svgProblem("<html><body/></html>", DOMParser), "맨 바깥 요소가 <svg>가 아니에요.");
  assert.equal(svgProblem('<svg xmlns="http://www.w3.org/2000/svg">\n<g>\n  <rect', DOMParser), "3번째 줄 5번째 글자 근처에 잘못 쓴 곳이 있어요.");
  // DOMParser가 없는 곳에서는 묻지 않는다
  assert.equal(svgProblem("<svg", null), null);
});
