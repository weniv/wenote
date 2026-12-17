// 위룸 저장 왕복 (10/28 점검): 저장할 때마다 빈칸이 쌓이거나, 저장한 마크다운을 다시 열면(되살리기·복제·공개 화면)
// 블록이 사라지거나 바뀌던 것.
// 협업 서버(weroom server/markdown.mjs)처럼 직전 저장본으로 대응표를 만들어 저장을 거듭한다.
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, markdownToLoadedDoc } from "../editor/lib/markdownBlocks.js";

const schema = getSchema(createEditorExtensions({ undoRedo: false, directives: true }));
const manager = getMarkdownManager({ book: false, directives: true });

const T = (text, marks) => ({ type: "text", text, ...(marks ? { marks } : {}) });
const P = (...content) => ({ type: "paragraph", ...(content.length ? { content } : {}) });
const BR = { type: "hardBreak" };
const H = (level, ...content) => ({ type: "heading", attrs: { level }, content });
const LI = (...content) => ({ type: "listItem", content });
const UL = (...items) => ({ type: "bulletList", content: items });
const OL = (...items) => ({ type: "orderedList", content: items });
const TI = (checked, ...content) => ({ type: "taskItem", attrs: { checked }, content });
const TL = (...items) => ({ type: "taskList", content: items });
const doc = (...content) => schema.nodeFromJSON({ type: "doc", content: [...content, P()] }).toJSON();

/** 서버 저장: 직전 저장본(previous)의 대응표로 */
const save = (editorDoc, previous) =>
  editorDocToMarkdown(editorDoc, manager, previous == null ? null : markdownToLoadedDoc(previous, manager, schema).baseline);
/** 다시 열기 (끝의 빈 문단 뺌) */
const reopen = (markdown) => {
  const loaded = markdownToLoadedDoc(markdown, manager, schema);
  const content = [...loaded.doc.content];
  while (content.length > 1 && content.at(-1).type === "paragraph" && !content.at(-1).content) content.pop();
  return { content, rawCount: loaded.rawCount };
};
const withoutTail = (d) => d.content.slice(0, -1);

/** 처음 저장한 뒤 같은 문서로 세 번 더 저장해도 마크다운이 그대로인가 */
const assertStable = (editorDoc) => {
  const first = save(editorDoc, "");
  let current = first;
  for (let round = 0; round < 3; round += 1) {
    current = save(editorDoc, current);
    assert.equal(current, first, `저장할 때마다 바뀐다: ${JSON.stringify(first)} → ${JSON.stringify(current)}`);
  }
  return first;
};

test("A. 마크다운으로 정확히 못 쓰는 블록도 저장을 거듭할 때 빈칸이 쌓이지 않는다", () => {
  const cases = [
    doc(H(1, T("hello ")), P(T("x"))),
    doc(P(BR, T("text")), P(T("x"))),
    doc(P(T("text"), BR), P(T("x"))),
    doc(P(T("a")), P(BR), P(T("x"))),
    doc(P(T("x")), H(2, T("끝 제목  "))),
    doc(P(T("x")), P(T("끝 문단"), BR)),
    doc(P(T("   들여쓰기")), P(T("x"))),
    doc(TL(TI(false, P(T(" 빈칸으로 시작")))), P(T("x"))),
  ];
  for (const editorDoc of cases) assertStable(editorDoc);
});

test("A. 원래 표기를 지킨다: 뜻이 같은 고친 블록은 원래 블록 글 그대로 쓴다", () => {
  // 제목 끝 빈칸만 다른 문서: 직전 저장본의 표기("# 제목")를 그대로 둔다
  const previous = "# 제목\n\n본문 *기울임*\n";
  const editorDoc = doc(H(1, T("제목 ")), P(T("본문 "), T("기울임", [{ type: "italic" }])));
  assert.equal(save(editorDoc, previous), previous);
});

test("B. 빈 문단: 하나든 여럿이든 저장했다가 다시 열면 그대로 있다 (&nbsp; 문단은 빈 문단으로 읽는다)", () => {
  for (const count of [1, 2, 3]) {
    const blanks = Array.from({ length: count }, () => P());
    const editorDoc = doc(P(T("a")), ...blanks, P(T("b")));
    const markdown = assertStable(editorDoc);
    assert.equal(markdown, `a\n\n${Array(count).fill("&nbsp;").join("\n\n")}\n\nb`);
    const back = reopen(markdown);
    assert.equal(back.rawCount, 0, markdown);
    assert.deepEqual(back.content, withoutTail(editorDoc), markdown);
  }
  // 문서 맨 앞 빈 문단, 빈 문서
  assert.deepEqual(reopen(assertStable(doc(P(), P(T("a"))))).content, [P(), P(T("a"))]);
  assert.equal(save(doc(), ""), "");
  assert.equal(save(doc(P(), P()), ""), "");
});

test("B. &nbsp;·\\u00a0 문단이 든 기존 문서는 빈 문단으로 열리고, 고치지 않고 저장하면 한 글자도 바뀌지 않는다", () => {
  for (const source of ["a\n\n&nbsp;\n\nb\n", "a\n\n\n\n&nbsp;\n\n&nbsp;\n\nb", "a\n\n\u00a0\n\nb\n"]) {
    const loaded = markdownToLoadedDoc(source, manager, schema);
    assert.equal(loaded.rawCount, 0, source);
    assert.ok(loaded.doc.content.some((node) => node.type === "paragraph" && !node.content), source);
    assert.equal(editorDocToMarkdown(loaded.doc, manager, loaded.baseline), source);
  }
});

test("B. 빈 문단 앞뒤로 고친 문서도 다른 블록 표기는 그대로", () => {
  const previous = "제목\n===\n\n[서식1] 9.1~9.30 & 기타\n";
  const loaded = markdownToLoadedDoc(previous, manager, schema);
  const content = [...loaded.doc.content];
  content.splice(1, 0, P());
  const saved = editorDocToMarkdown({ type: "doc", content }, manager, loaded.baseline);
  assert.equal(saved, "제목\n===\n\n&nbsp;\n\n[서식1] 9.1~9.30 & 기타\n");
});

test("C. 제목 끝의 #은 \\#으로 써서 다시 열어도 남고, 끝 빈칸은 쓰지 않는다", () => {
  const cases = [
    ["C #", "## C \\#"],
    ["번호 ##", "## 번호 \\##"],
    ["#", "## \\#"],
    ["C#", "## C#"],
    ["끝 빈칸 ", "## 끝 빈칸"],
  ];
  for (const [text, expected] of cases) {
    const markdown = assertStable(doc(H(2, T(text)), P(T("x"))));
    assert.equal(markdown, `${expected}\n\nx`);
    assert.deepEqual(JSON.parse(JSON.stringify(reopen(markdown).content[0])), H(2, T(text.trimEnd())), markdown);
  }
});

test("D. 바로 이어진 같은 종류 목록은 기호를 바꿔 써서 다시 열어도 둘로 남는다", () => {
  const item = (text) => LI(P(T(text)));
  const cases = [
    [doc(UL(item("a")), UL(item("b"))), "- a\n\n* b"],
    [doc(UL(item("a")), UL(item("b")), UL(item("c"))), "- a\n\n* b\n\n- c"],
    [doc(OL(item("a")), OL(item("b"))), "1. a\n\n1) b"],
    [doc(TL(TI(false, P(T("t1")))), UL(item("b1"))), "- [ ] t1\n\n* b1"],
    [doc(UL(item("a")), TL(TI(true, P(T("t1"))))), "- a\n\n* [x] t1"],
  ];
  for (const [editorDoc, expected] of cases) {
    const markdown = assertStable(editorDoc);
    assert.equal(markdown, expected);
    const back = reopen(markdown);
    assert.equal(back.rawCount, 0, markdown);
    assert.deepEqual(
      back.content.map((node) => node.type),
      withoutTail(editorDoc).map((node) => node.type),
      markdown
    );
  }
});

test("D. 고친 목록이 이웃 목록과 붙을 때도 다른 블록 표기는 그대로 (사이 문단을 지운 경우)", () => {
  const previous = "- 가\n\n사이 *문단*\n\n- 나\n";
  const loaded = markdownToLoadedDoc(previous, manager, schema);
  const content = loaded.doc.content.filter((node) => node.type !== "paragraph" || !node.content?.some((child) => child.text === "사이 "));
  const saved = editorDocToMarkdown({ type: "doc", content }, manager, loaded.baseline);
  assert.equal(saved, "- 가\n\n* 나\n");
  assert.equal(reopen(saved).content.filter((node) => node.type === "bulletList").length, 2);
});

test("E. 표 칸 안의 크기 있는 그림은 다시 열어도 그림이고 표가 원문 블록이 되지 않는다", () => {
  const image = (attrs) => ({ type: "image", attrs: { src: "https://x.test/a.png", alt: "a", ...attrs } });
  const cell = (type, ...content) => ({ type, content });
  for (const attrs of [{ width: 40 }, { pixelWidth: 320 }, { width: 50, title: "제목" }]) {
    const editorDoc = doc({
      type: "table",
      content: [
        { type: "tableRow", content: [cell("tableHeader", image(attrs)), cell("tableHeader", P(T("b")))] },
        { type: "tableRow", content: [cell("tableCell", P(T("1"))), cell("tableCell", P(T("2")))] },
      ],
    });
    const markdown = assertStable(editorDoc);
    const back = reopen(markdown);
    assert.equal(back.rawCount, 0, markdown);
    const first = back.content[0].content[0].content[0].content[0];
    assert.equal(first.type, "image", markdown);
    assert.equal(first.attrs.width ?? first.attrs.pixelWidth, attrs.width ?? attrs.pixelWidth);
  }
  // 그 모양으로 쓴 기존 문서는 고치지 않으면 그대로
  const source = '| <img src="https://x.test/a.png" alt="a" width="40%"> | b |\n| --- | --- |\n| 1 | 2 |\n';
  const loaded = markdownToLoadedDoc(source, manager, schema);
  assert.equal(loaded.rawCount, 0);
  assert.equal(editorDocToMarkdown(loaded.doc, manager, loaded.baseline), source);
  // 문단 안 HTML 그림은 전처럼 원문 블록으로 지킨다 (글 안 그림은 크기를 들고 있지 않다)
  assert.equal(markdownToLoadedDoc('글 <img src="https://x.test/a.png" alt="a" width="40%"> 글\n', manager, schema).rawCount, 1);
});

test("F. 문단 맨 앞·맨 끝·혼자 있는 줄바꿈과 이어진 줄바꿈은 <br>로 써서 다시 열어도 남는다", () => {
  const cases = [
    [doc(P(BR, T("text")), P(T("x"))), "<br>text\n\nx"],
    [doc(P(T("text"), BR), P(T("x"))), "text<br>\n\nx"],
    [doc(P(T("a")), P(BR), P(T("x"))), "a\n\n<br>\n\nx"],
    [doc(P(T("a"), BR, BR, T("b"))), "a<br>  \nb"],
    [doc(P(T("a"), BR, T("b"))), "a  \nb"],
  ];
  for (const [editorDoc, expected] of cases) {
    const markdown = assertStable(editorDoc);
    assert.equal(markdown, expected);
    const back = reopen(markdown);
    assert.equal(back.rawCount, 0, markdown);
    const breaks = (nodes) => JSON.stringify(nodes).match(/hardBreak/g)?.length ?? 0;
    assert.equal(breaks(back.content), breaks(withoutTail(editorDoc)), markdown);
  }
  // <br>만 있는 줄(앞뒤 빈 줄)이 든 기존 문서는 줄바꿈 문단으로 열리고, 고치지 않으면 그대로
  for (const source of ["앞\n\n<br>\n\n뒤\n", "앞\n\n<br/>\n"]) {
    const loaded = markdownToLoadedDoc(source, manager, schema);
    assert.equal(loaded.rawCount, 0, source);
    assert.equal(editorDocToMarkdown(loaded.doc, manager, loaded.baseline), source);
  }
  // 글과 붙은 <br> 줄은 HTML 블록이라 전처럼 원문 블록
  assert.equal(markdownToLoadedDoc("<br>\n글\n", manager, schema).rawCount, 1);
});

test("한글에 붙은 굵게(**(긴급)**회의)는 다시 열어도 굵게다", () => {
  const bold = [{ type: "bold" }];
  for (const content of [[T("(긴급)", bold), T("회의")], [T("담당:", bold), T("김")], [T("가 "), T("'인용'", bold), T("은")]]) {
    const editorDoc = doc(P(...content));
    const markdown = assertStable(editorDoc);
    const back = reopen(markdown);
    assert.equal(back.rawCount, 0, markdown);
    assert.deepEqual(back.content, withoutTail(editorDoc), markdown);
  }
});

test("빈칸으로 시작하는 할 일 항목도 다시 열면 할 일 목록이다", () => {
  const markdown = assertStable(doc(TL(TI(false, P(T("첫 일"))), TI(false, P(T("  일 하나"))))));
  assert.equal(markdown, "- [ ] 첫 일\n- [ ] 일 하나");
  assert.equal(reopen(markdown).rawCount, 0);
});

test("링크를 걸지 않은 맨 주소 안의 _·~·*는 \\로 막지 않는다 (공개 화면 링크가 깨지지 않게)", () => {
  const cases = [
    ["참고 https://docs.google.com/document/d/1a_b/edit", "참고 https://docs.google.com/document/d/1a_b/edit"],
    ["https://a.com/~user/x~y 끝", "https://a.com/~user/x~y 끝"],
    ["주소 www.a.com/a_b_c.", "주소 www.a.com/a_b_c."],
    // 주소 밖은 전처럼 막는다
    ["a_b https://a.com/x_y *별*", "a\\_b https://a.com/x_y \\*별\\*"],
  ];
  for (const [text, expected] of cases) {
    const markdown = assertStable(doc(P(T(text))));
    assert.equal(markdown, expected);
    const back = reopen(markdown);
    assert.equal(back.rawCount, 0, markdown);
    assert.equal(back.content[0].content.map((node) => node.text).join(""), text, markdown);
  }
  // 코드 글자는 그대로
  assert.equal(save(doc(P(T("https://a.com/a_b", [{ type: "code" }]))), ""), "`https://a.com/a_b`");
});

test("기존 문서를 열기만 하고 저장하면 한 글자도 바뀌지 않는다 (이번에 바꾼 표기가 든 문서)", () => {
  const sources = [
    "# 제목 #\n\n- a\n\n* b\n\n1. 가\n\n1) 나\n",
    "**(긴급)**회의\n\n- [ ]  빈칸 할 일\n\nhttps://a.com/x\\_y\n",
    "a  \nb\n\n<br>\n\n&nbsp;\n\n| ![a](https://x.test/a.png) |\n| --- |\n| 1 |\n",
  ];
  for (const source of sources) {
    const loaded = markdownToLoadedDoc(source, manager, schema);
    assert.equal(editorDocToMarkdown(loaded.doc, manager, loaded.baseline), source);
    assert.equal(save(loaded.doc, source), source);
  }
});

test("&nbsp; 문단을 빈 문단으로 읽는 것은 위룸 변환기만 (교재·블로그는 오늘 전처럼 원문 블록, 10/28 검토)", () => {
  const site = markdownToEditorDoc("a\n\n&nbsp;\n\nb\n", getMarkdownManager({ directives: true }));
  assert.equal(site.rawCount, 0);
  assert.deepEqual(site.doc.content[1], { type: "paragraph" });
  for (const book of [false, true]) {
    const result = markdownToEditorDoc("a\n\n&nbsp;\n\nb\n", getMarkdownManager({ book }));
    assert.equal(result.doc.content[1].type, "rawMarkdown");
  }
});
