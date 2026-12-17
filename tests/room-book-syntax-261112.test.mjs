// 교재(위니북스) 문법을 위룸(siteBlocks/directives)에서도 쓰고 고친다 (2026-11-12).
// 실행 코드 ```python-exec · 형광펜 <highlight> · 그림 :::figure(::img + ::figcaption) · HTML 실습 :::div{.htmlPlay} ·
// 박스 :::div{.box} · 안내·경고 :::info/:::warning · 슬래시 메뉴의 링크 버튼 위치.
// 교재 편집기(book)와 위룸이 아닌 편집기(블로그·게시판)는 전과 같고, 읽고 다시 쓰면 글자 그대로다.
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { blockItemsFor, filterBlockItems } from "../editor/lib/blockCatalog.js";
import { containerLabel } from "../editor/lib/bookSyntax.js";
import { CODE_LANGUAGES, baseCodeLanguage, codeLanguageLabel, codeLanguageName, filterCodeLanguages, findCodeLanguage, isExecLanguage, languageAfterPick } from "../editor/lib/codeLanguages.js";
import { highlightRanges, prismLanguage } from "../editor/lib/codeHighlight.js";
import { runnableLanguage } from "../editor/lib/codeRun.js";
import { htmlPlayCss, isHtmlPlayBox } from "../editor/lib/htmlPlay.js";

const site = getMarkdownManager({ book: false, directives: true });
const plain = getMarkdownManager({ book: false });
const book = getMarkdownManager({ book: true });
const docOf = (source, manager = site) => markdownToEditorDoc(source, manager).doc;
const typesOf = (source, manager = site) => docOf(source, manager).content.map((node) => node.type);
const roundTrip = (source, manager = site) => {
  const loaded = markdownToEditorDoc(source, manager);
  return editorDocToMarkdown(loaded.doc, manager, loaded.baseline).trim();
};
// 원문에서 고친 것처럼 문서만 바꿔 저장한다 (대응표 없이)
const save = (doc, manager = site) => editorDocToMarkdown(doc, manager).trim();
const find = (node, type, found = []) => {
  if (node.type === type) found.push(node);
  (node.content || []).forEach((child) => find(child, type, found));
  return found;
};
const marksOf = (node) => (node.content || []).flatMap((child) => (child.marks || []).map((mark) => mark.type));

test("실행 코드 ```python-exec: 위룸에서 코드 블록으로 열고 -exec를 그대로 저장한다", () => {
  for (const name of ["python-exec", "javascript-exec", "typescript-exec", "sql-exec"]) {
    const source = `\`\`\`${name}\ncode()\n\`\`\``;
    const doc = docOf(source);
    assert.deepEqual(doc.content.map((node) => node.type), ["codeBlock"], name);
    assert.equal(doc.content[0].attrs.language, name);
    assert.equal(roundTrip(source), source, name);
  }
  // 교재 원고처럼 목록 안 들여 쓴 실행 블록도 그대로
  const nested = "1. 실행해 봅니다.\n\n   ```python-exec\n   print(\"안녕\")\n   ```";
  assert.equal(roundTrip(nested), nested);
});

test("실행 코드의 언어 이름·색칠·실행은 -exec를 뗀 언어 기준이다", () => {
  assert.equal(isExecLanguage("python-exec"), true);
  assert.equal(isExecLanguage("python"), false);
  assert.equal(baseCodeLanguage("TypeScript-EXEC"), "typescript");
  assert.equal(findCodeLanguage("python-exec").id, "python");
  assert.equal(findCodeLanguage("js-exec").id, "javascript");
  // 단추는 실행 블록임을 보인다('Python 실행'), 언어 이름 자체는 -exec를 뗀 이름
  assert.equal(codeLanguageLabel("python-exec"), "Python 실행");
  assert.equal(codeLanguageLabel("javascript-exec"), "JavaScript 실행");
  assert.equal(codeLanguageLabel("typescript-exec"), "TypeScript 실행");
  assert.equal(codeLanguageLabel("python"), "Python");
  assert.equal(codeLanguageLabel("sql-exec"), "SQL 실행");
  // 읽기 화면이 실행하지 않는 언어에는 '실행'을 붙이지 않는다
  assert.equal(codeLanguageLabel("ruby-exec"), "Ruby");
  assert.equal(codeLanguageName("javascript-exec"), "JavaScript");
  assert.equal(codeLanguageName("python-exec"), "Python");
  // 색칠: python-exec도 python처럼
  assert.equal(prismLanguage("python-exec"), "python");
  assert.equal(prismLanguage("typescript-exec"), "typescript");
  const colored = highlightRanges('def f():\n    return "x"', "python-exec");
  assert.deepEqual(colored, highlightRanges('def f():\n    return "x"', "python"));
  assert.ok(colored.length > 0);
  // 실행기가 다루는 언어(python·javascript)만 [실행]이 붙는다. typescript·sql은 색칠만
  const runner = { languages: ["python", "javascript"], attach: () => ({}) };
  assert.equal(runnableLanguage(runner, "python-exec"), "python");
  assert.equal(runnableLanguage(runner, "javascript-exec"), "javascript");
  assert.equal(runnableLanguage(runner, "typescript-exec"), null);
  assert.equal(runnableLanguage(runner, "sql-exec"), null);
  assert.equal(runnableLanguage(runner, "python"), "python");
});

test("언어 목록: -exec는 목록 항목이 아니므로 그대로 쓰기로 고를 수 있고, 실행 표시는 말없이 잃지 않는다", () => {
  // "python-exec"을 검색창에 쳐도 '그대로 쓰기'가 나온다 (목록에는 python·javascript만 있다)
  const items = filterCodeLanguages("python-exec");
  assert.deepEqual(items, [{ id: "python-exec", label: "python-exec", custom: true }]);
  assert.ok(CODE_LANGUAGES.every((language) => !language.id.endsWith("-exec")));
  // 같은 언어를 다시 고르면 그대로, 실행할 수 있는 다른 언어는 -exec를 이어 붙이고, 실행하지 않는 언어는 뗀다
  assert.equal(languageAfterPick("python-exec", "python"), "python-exec");
  assert.equal(languageAfterPick("python-exec", "javascript"), "javascript-exec");
  assert.equal(languageAfterPick("python-exec", "sql"), "sql-exec");
  assert.equal(languageAfterPick("python-exec", "java"), "java");
  assert.equal(languageAfterPick("python-exec", null), null);
  // 실행 표시가 없던 블록은 고른 그대로
  assert.equal(languageAfterPick("python", "javascript"), "javascript");
  assert.equal(languageAfterPick(null, "python"), "python");
});

test("형광펜 <highlight>: 위룸에서 글자 서식으로 열고 그대로 저장한다", () => {
  const source = "이 문장의 <highlight>핵심 낱말</highlight>은 **굵게**도 씁니다.";
  const doc = docOf(source);
  assert.deepEqual(doc.content.map((node) => node.type), ["paragraph"]);
  assert.ok(marksOf(doc.content[0]).includes("bookHighlight"));
  assert.equal(roundTrip(source), source);
  // 색을 정한 형광펜, 한 문단에 여러 개
  const colored = "<highlight=#ffe08a>노란 글</highlight>과 <highlight>분홍 글</highlight>";
  assert.ok(marksOf(docOf(colored).content[0]).includes("bookHighlight"));
  assert.equal(roundTrip(colored), colored);
  // 목록·표 칸 안에서도
  assert.equal(roundTrip("- 하나 <highlight>중요</highlight>\n- 둘"), "- 하나 <highlight>중요</highlight>\n- 둘");
  const table = "| 이름 | 설명 |\n| --- | --- |\n| a | <highlight>강조</highlight> |";
  assert.deepEqual(typesOf(table), ["table"]);
  assert.equal(roundTrip(table), table);
  // 고친 문서를 저장해도 같은 태그 (고르면 새로 다는 서식)
  const edited = docOf("글 하나");
  edited.content[0].content = [{ type: "text", text: "글 하나", marks: [{ type: "bookHighlight", attrs: { color: null } }] }];
  assert.equal(save(edited), "<highlight>글 하나</highlight>");
});

test("형광펜 문단(<highlight> 줄 · 문장 · </highlight> 줄)과 위룸의 <mark> 형광펜은 함께 쓴다", () => {
  const block = "<highlight>\n한 문단 전체를 강조합니다.\n</highlight>";
  assert.deepEqual(typesOf(block), ["highlightBlock"]);
  assert.equal(roundTrip(block), block);
  // 위룸이 원래 쓰던 <mark>는 그대로, 두 형광펜이 한 글에 겹쳐도 된다
  const both = "<mark>노랑</mark> 그리고 <highlight>분홍</highlight>";
  assert.deepEqual([...new Set(marksOf(docOf(both).content[0]))].sort(), ["bookHighlight", "highlight"]);
  assert.equal(roundTrip(both), both);
});

test("형광펜을 위룸에서 열어도 교재 편집기·블로그 편집기는 전과 같다", () => {
  const source = "이 문장의 <highlight>핵심 낱말</highlight>입니다.";
  // 교재 편집기: 서식으로 읽는다 (전과 같다)
  assert.ok(marksOf(docOf(source, book).content[0]).includes("bookHighlight"));
  assert.equal(roundTrip(source, book), source);
  // 위룸이 아닌 편집기: 지시문·형광펜을 읽지 않는다 → 원문 블록으로 지킨다 (전과 같다)
  assert.deepEqual(typesOf(source, plain), ["rawMarkdown"]);
  assert.equal(roundTrip(source, plain), source);
  const off = getSchema(createEditorExtensions({}));
  assert.equal(off.marks.bookHighlight, undefined);
  assert.equal(off.nodes.directiveImage, undefined);
  assert.equal(off.nodes.highlightBlock, undefined);
  const on = getSchema(createEditorExtensions({ directives: true }));
  assert.ok(on.marks.bookHighlight);
  assert.ok(on.nodes.directiveImage);
  assert.ok(on.nodes.highlightBlock);
});

test("그림 :::figure(::img + ::figcaption): 위룸에서 그림·캡션으로 열고 그대로 저장한다", () => {
  const source = ':::figure\n::img{width="600" alt="" src="https://example.com/a.png"}\n::figcaption[휠체어 사용자를 위한 경사로]\n:::';
  const doc = docOf(source);
  assert.deepEqual(doc.content.map((node) => node.type), ["directiveContainer"]);
  const figure = doc.content[0];
  assert.equal(figure.attrs.name, "figure");
  // 전에는 안의 그림 줄이 "::img{…}" 글자 문단이었다
  assert.deepEqual(figure.content.map((node) => node.type), ["directiveImage", "directiveLeaf"]);
  assert.equal(figure.content[0].attrs.attrs, '{width="600" alt="" src="https://example.com/a.png"}');
  assert.equal(figure.content[1].attrs.name, "figcaption");
  assert.equal(figure.content[1].content[0].text, "휠체어 사용자를 위한 경사로");
  assert.equal(roundTrip(source), source);
  assert.match(containerLabel("figure", ""), /^그림/);
  // 캡션을 고치면 캡션만 바뀐다
  figure.content[1].content[0].text = "경사로가 있는 입구";
  assert.equal(save(doc), ':::figure\n::img{width="600" alt="" src="https://example.com/a.png"}\n::figcaption[경사로가 있는 입구]\n:::');
  // 폭이 없는 그림·목록 안에 들여 쓴 그림도 읽는다 (교재 원고 모양)
  const nested = '- **시력 저하**: 흐리게 보입니다.\n  :::figure\n  ::img{alt="" src="/images/a/1-6.png"}\n  ::figcaption[명암비 정보]\n  :::';
  assert.deepEqual(find(docOf(nested), "directiveImage").length, 1);
  assert.equal(roundTrip(nested), nested);
  // 따로 쓴 ::img 한 줄
  assert.deepEqual(typesOf('::img{src="https://example.com/b.png" width="50%" alt="설명"}'), ["directiveImage"]);
});

test("HTML 실습 :::div{.htmlPlay}: 상자와 코드 블록으로 열고, html 미리보기에 같은 상자의 css가 따라온다", () => {
  const source = ":::div{.htmlPlay}\n```html\n<h1>안녕하세요</h1>\n```\n\n```css\nh1 { color: tomato; }\n```\n:::";
  const doc = docOf(source);
  assert.deepEqual(doc.content.map((node) => node.type), ["directiveContainer"]);
  assert.deepEqual(doc.content[0].content.map((node) => node.type), ["codeBlock", "codeBlock"]);
  assert.deepEqual(doc.content[0].content.map((node) => node.attrs.language), ["html", "css"]);
  assert.equal(roundTrip(source), source);
  // lib/htmlPlay.js: 코드 블록 위치로 상자 안 css를 읽는다
  const schema = getSchema(createEditorExtensions({ directives: true }));
  const pm = schema.nodeFromJSON(doc);
  assert.equal(isHtmlPlayBox(pm.child(0)), true);
  assert.equal(htmlPlayCss(pm, 1), "h1 { color: tomato; }");
  assert.equal(htmlPlayCss(pm, 1 + pm.child(0).child(0).nodeSize), "h1 { color: tomato; }");
  // htmlPlay가 아닌 상자·상자 밖 코드 블록은 css를 가져오지 않는다
  const other = schema.nodeFromJSON(docOf(":::div{.box}\n```html\n<p>a</p>\n```\n\n```css\np{color:red}\n```\n:::"));
  assert.equal(isHtmlPlayBox(other.child(0)), false);
  assert.equal(htmlPlayCss(other, 1), "");
  assert.equal(htmlPlayCss(schema.nodeFromJSON(docOf("```html\n<p>a</p>\n```")), 0), "");
  assert.equal(htmlPlayCss(pm, 9999), "");
  // html 코드만 있는 실습(93벌)도 그대로
  assert.equal(roundTrip(":::div{.htmlPlay}\n```html\n<b>굵게</b>\n```\n:::"), ":::div{.htmlPlay}\n```html\n<b>굵게</b>\n```\n:::");
});

test("박스 :::div{.box}·안내 :::info·경고 :::warning은 상자로 열고 원고 글자를 바꾸지 않는다", () => {
  for (const source of [":::div{.box}\n회색 상자\n:::", ":::info\n알아두세요\n:::", ":::warning\n조심하세요\n:::"]) {
    assert.deepEqual(typesOf(source), ["directiveContainer"], source);
    assert.equal(roundTrip(source), source);
  }
  // 이름표는 보이는 모양을 말한다 (info → 메모 모양, warning → 주의 모양)
  assert.match(containerLabel("info", ""), /메모/);
  assert.match(containerLabel("warning", ""), /주의/);
  assert.match(containerLabel("div", "{.box}"), /^회색 상자/);
  // 위룸 콜아웃 종류 바꾸기(calloutKind)는 :::info에 적용되지 않는다 → 원고 글자가 바뀌지 않는다
  const doc = docOf(":::info\n알아두세요\n:::");
  assert.equal(doc.content[0].attrs.name, "info");
  assert.equal(doc.content[0].attrs.attrs, "");
});

test("슬래시 메뉴: 위룸에서 박스·HTML 실습이 보통 블록으로 보이고, 링크 버튼은 '웹 공개용 블록' 칸이 아니라 위쪽에 있다", () => {
  const room = blockItemsFor({ isBook: false, site: true, pages: true, htmlPages: true });
  const keys = room.map((item) => item.key);
  for (const key of ["box", "htmlPlay", "button", "callout"]) assert.ok(keys.includes(key), key);
  for (const key of ["box", "htmlPlay", "button"]) assert.ok(!room.find((item) => item.key === key).group, `${key}는 따로 묶지 않는다`);
  // 웹 공개용 블록 칸에는 소개·하위 페이지 카드만, 링크 버튼은 그 칸보다 앞
  assert.deepEqual(room.filter((item) => item.group === "site").map((item) => item.key), ["hero", "subpages"]);
  assert.ok(keys.indexOf("button") < keys.indexOf("hero"));
  // 위룸에서는 문법 대신 쓰임새
  assert.equal(room.find((item) => item.key === "box").hint, "회색 바탕 상자");
  assert.match(room.find((item) => item.key === "htmlPlay").hint, /결과/);
  // 찾기: "링크 버튼"·"박스"·"실습"
  assert.equal(filterBlockItems(room, "링크 버튼")[0].key, "button");
  assert.equal(filterBlockItems(room, "박스")[0].key, "box");
  assert.equal(filterBlockItems(room, "실습")[0].key, "htmlPlay");
  // 형광펜 문단은 위룸 슬래시 메뉴에 넣지 않는다 (서식 메뉴의 형광펜을 쓴다)
  assert.ok(!keys.includes("highlightBlock"));
  // 교재 편집기·블로그: 박스·HTML 실습·링크 버튼은 전과 같다
  const bookKeys = blockItemsFor({ isBook: true }).map((item) => item.key);
  for (const key of ["box", "htmlPlay", "button", "highlightBlock"]) assert.ok(bookKeys.includes(key), key);
  assert.ok(blockItemsFor({ isBook: true }).every((item) => !item.group));
  const blog = blockItemsFor({ isBook: false }).map((item) => item.key);
  for (const key of ["box", "htmlPlay", "button"]) assert.ok(!blog.includes(key), key);
});

test("교재 문법이 섞인 위룸 문서를 읽고 다시 써도 글자 그대로다", () => {
  const source = [
    "## 접근성",
    "",
    "<highlight>핵심</highlight>을 먼저 읽습니다.",
    "",
    ":::figure",
    '::img{width="600" alt="" src="https://example.com/1.png"}',
    "::figcaption[보도블록]",
    ":::",
    "",
    "```python-exec",
    "print(1 + 2)",
    "```",
    "",
    ":::div{.htmlPlay}",
    "```html",
    "<p>가</p>",
    "```",
    "",
    "```css",
    "p { color: red; }",
    "```",
    ":::",
    "",
    ":::info",
    "알아두세요",
    ":::",
    "",
    ":::warning",
    "조심하세요",
    ":::",
    "",
    "::a[신청하기]{.btn-link href=\"https://example.com\" target=\"_blank\"}",
    "",
    "<highlight>",
    "형광펜 문단",
    "</highlight>",
  ].join("\n");
  assert.equal(roundTrip(source), source);
  // 고치지 않은 블록은 대응표가 원문 표기를 지킨다: 제목만 고쳐도 나머지는 그대로
  const loaded = markdownToEditorDoc(source, site);
  loaded.doc.content[0].content[0].text = "접근성 입문";
  assert.equal(editorDocToMarkdown(loaded.doc, site, loaded.baseline), source.replace("## 접근성", "## 접근성 입문"));
});
