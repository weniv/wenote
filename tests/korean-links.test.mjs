// 주소 자동 링크와 한글(koreanLinks.js): 주소 앞뒤에 붙은 한글은 링크에 넣지 않는다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { findLinks, koreanAutolink, linksInWord } from "../editor/lib/koreanLinks.js";

const values = (links) => links.map((link) => link.value);

test("주소 뒤에 붙은 조사·어미, 앞에 붙은 한글은 떼고 주소만 링크로", () => {
  assert.deepEqual(values(linksInWord("https://weniv.co.kr에서")), ["https://weniv.co.kr"]);
  assert.deepEqual(values(linksInWord("https://weniv.co.kr/books입니다")), ["https://weniv.co.kr/books"]);
  assert.deepEqual(values(linksInWord("weniv.co.kr에")), ["weniv.co.kr"]);
  assert.deepEqual(values(linksInWord("네이버naver.com을")), ["naver.com"]);
  assert.deepEqual(values(linksInWord("링크https://weniv.co.kr")), ["https://weniv.co.kr"]);
  assert.deepEqual(values(linksInWord("이메일help@weniv.co.kr로")), ["help@weniv.co.kr"]);
  assert.deepEqual(values(linksInWord("(https://weniv.co.kr)를")), ["https://weniv.co.kr"]);
  assert.deepEqual(values(linksInWord('"https://weniv.co.kr"라고')), ["https://weniv.co.kr"]);
  assert.deepEqual(values(linksInWord("https://weniv.co.kr.에서")), ["https://weniv.co.kr"]);
  assert.deepEqual(values(linksInWord("https://weniv.co.kr。")), ["https://weniv.co.kr"]);
  assert.deepEqual(values(linksInWord("https://a.kr·https://b.kr")), ["https://a.kr", "https://b.kr"]);
  assert.equal(linksInWord("네이버naver.com을")[0].href, "http://naver.com");
  assert.equal(linksInWord("네이버naver.com을")[0].start, 3);
});

test("경로·검색어 자리의 한글은 주소의 일부로 둔다. 영문·숫자가 붙은 낱말은 링크로 만들지 않는다", () => {
  assert.deepEqual(values(linksInWord("https://ko.wikipedia.org/wiki/한글")), ["https://ko.wikipedia.org/wiki/한글"]);
  assert.deepEqual(values(linksInWord("https://weniv.co.kr/?q=한글")), ["https://weniv.co.kr/?q=한글"]);
  assert.deepEqual(values(linksInWord("https://weniv.co.kr/#시작하기")), ["https://weniv.co.kr/#시작하기"]);
  assert.deepEqual(linksInWord("example.com1"), []);
  assert.deepEqual(linksInWord("그냥글자"), []);
});

test(".md·.py·.sh는 파일 이름으로 보고 링크로 만들지 않는다. 프로토콜을 붙이면 링크", () => {
  assert.deepEqual(linksInWord("main.py를"), []);
  assert.deepEqual(linksInWord("install.sh"), []);
  assert.deepEqual(values(linksInWord("https://bun.sh")), ["https://bun.sh"]);
  assert.deepEqual(linksInWord("CLAUDE.md"), []);
  assert.deepEqual(linksInWord("README.md를"), []);
  assert.deepEqual(linksInWord("AGENTS.md,"), []);
  assert.deepEqual(linksInWord("(CLAUDE.md)"), []);
  assert.deepEqual(linksInWord("docs.example.md/guide"), []);
  assert.deepEqual(linksInWord("paul@weniv.md"), []);
  assert.deepEqual(values(linksInWord("https://obsidian.md")), ["https://obsidian.md"]);
  assert.deepEqual(values(linksInWord("https://obsidian.md에서")), ["https://obsidian.md"]);
  assert.deepEqual(values(findLinks("CLAUDE.md와 weniv.co.kr")), ["weniv.co.kr"]);
  assert.deepEqual(values(linksInWord("CLAUDE.md·weniv.co.kr")), ["weniv.co.kr"]);
  // 다른 도메인은 그대로
  assert.deepEqual(values(linksInWord("weniv.co.kr")), ["weniv.co.kr"]);
});

test("글 속 주소 찾기(붙여넣기)도 한글을 뗀다", () => {
  const links = findLinks("자세한 건 https://weniv.co.kr에서 보세요. 네이버naver.com을 참고");
  assert.deepEqual(
    links.map((link) => [link.value, link.start, link.end]),
    [
      ["https://weniv.co.kr", 6, 25],
      ["naver.com", 36, 45],
    ]
  );
});

const schema = getSchema(createEditorExtensions());
const typeInto = (text) => {
  let state = EditorState.create({
    schema,
    doc: schema.node("doc", null, [schema.node("paragraph")]),
    plugins: [koreanAutolink({ type: schema.marks.link, defaultProtocol: "http", validate: () => true })],
  });
  for (const ch of text) state = state.applyTransaction(state.tr.insertText(ch)).state;
  return state;
};
const linkedText = (state) => {
  const out = [];
  state.doc.descendants((node) => {
    const link = node.marks.find((mark) => mark.type.name === "link");
    if (node.isText && link) out.push([node.text, link.attrs.href]);
  });
  return out;
};

test("칠 때: 빈칸을 치면 앞 낱말의 주소만 링크가 된다", () => {
  assert.deepEqual(linkedText(typeInto("자세한 건 https://weniv.co.kr에서 ")), [["https://weniv.co.kr", "https://weniv.co.kr"]]);
  assert.deepEqual(linkedText(typeInto("네이버naver.com을 ")), [["naver.com", "http://naver.com"]]);
  assert.deepEqual(linkedText(typeInto("https://weniv.co.kr")), []);
  assert.deepEqual(linkedText(typeInto("CLAUDE.md 파일과 README.md를 ")), []);
  assert.deepEqual(linkedText(typeInto("https://obsidian.md ")), [["https://obsidian.md", "https://obsidian.md"]]);
});

test("링크 바로 뒤에 이어 친 한글은 링크에 들어가지 않는다 (링크 표시가 뒤로 번지지 않는다)", () => {
  let state = typeInto("https://weniv.co.kr ");
  state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1 + "https://weniv.co.kr".length)));
  for (const ch of "에서") state = state.applyTransaction(state.tr.insertText(ch)).state;
  assert.equal(state.doc.textContent, "https://weniv.co.kr에서 ");
  assert.deepEqual(linkedText(state), [["https://weniv.co.kr", "https://weniv.co.kr"]]);
});

test("친 링크는 [주소](주소)로 저장해 다시 열어도(GitHub에서도) 한글이 링크에 들어가지 않는다", () => {
  const manager = getMarkdownManager();
  const state = typeInto("자세한 건 https://weniv.co.kr에서 보세요. 네이버naver.com을 ");
  const markdown = editorDocToMarkdown(state.doc.toJSON(), manager, null);
  assert.equal(markdown.trim(), "자세한 건 [https://weniv.co.kr](https://weniv.co.kr)에서 보세요. 네이버[naver.com](http://naver.com)을");
  const reopened = markdownToEditorDoc(markdown, manager);
  assert.equal(reopened.doc.content[0].type, "paragraph");
  assert.deepEqual(linkedText(EditorState.create({ schema, doc: schema.nodeFromJSON(reopened.doc) })), [
    ["https://weniv.co.kr", "https://weniv.co.kr"],
    ["naver.com", "http://naver.com"],
  ]);
});
