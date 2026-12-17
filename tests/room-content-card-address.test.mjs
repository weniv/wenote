// 위룸 콘텐츠 카드: 교재·절을 주소로 가리키기 (링크 공개 교안, 11/10)
//   ::content[제목]{kind="book" id="lec-python"}, ::content[제목]{kind="section" id="lec-python/chapter01/01-1"}
// 번호 카드와 같은 노드로 읽고 원문 그대로 저장한다. 모양이 틀린 것은 전처럼 카드가 아니고 원문으로 지킨다.
import assert from "node:assert/strict";
import test from "node:test";
import { getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { contentCardMarkdown, contentCardRef, isCardNumber, isContentCard } from "../editor/lib/contentCards.js";

const site = getMarkdownManager({ book: false, directives: true });
const plain = getMarkdownManager({ book: false });
const book = getMarkdownManager({ book: true });
const docOf = (source, manager = site) => markdownToEditorDoc(source, manager).doc;
const typesOf = (source, manager = site) => docOf(source, manager).content.map((node) => node.type);
const roundTrip = (source, manager = site) => editorDocToMarkdown(docOf(source, manager), manager).trim();

test("주소로 가리킨 교재·절 카드를 노드로 읽고 그대로 저장한다", () => {
  const source = [
    '::content[AI 코딩 수업 교안]{kind="book" id="lec-aicode"}',
    "",
    '::content[1.1 준비]{kind="section" id="lec-aicode/chapter01/01-1"}',
    "",
    '::content[밑줄 있는 주소]{kind="section" id="lec_ai-2/CH_01/01_1"}',
  ].join("\n");
  const doc = docOf(source);
  assert.deepEqual(doc.content.map((node) => node.type), Array(3).fill("contentCardBlock"));
  assert.deepEqual(doc.content.map((node) => ({ ...node.attrs })), [
    { kind: "book", id: "lec-aicode", title: "AI 코딩 수업 교안" },
    { kind: "section", id: "lec-aicode/chapter01/01-1", title: "1.1 준비" },
    { kind: "section", id: "lec_ai-2/CH_01/01_1", title: "밑줄 있는 주소" },
  ]);
  assert.equal(roundTrip(source), source);
  assert.equal(contentCardMarkdown({ kind: "section", id: "lec-aicode/chapter01/01-1", title: "1.1 준비" }), source.split("\n")[2]);
  assert.equal(contentCardRef({ kind: "section", id: "lec-aicode/chapter01/01-1" }), "section:lec-aicode/chapter01/01-1");
});

test("번호와 주소의 모양 규칙 (BE CONTENT_CARD_REF_PATTERNS와 같다)", () => {
  const ok = [
    ["book", "12"],
    ["book", "lec-aicode"],
    ["book", "a"],
    ["book", "2026-python"],
    ["book", "x".repeat(100)],
    ["section", "345"],
    ["section", "lec-aicode/chapter01/01-1"],
    ["section", "1/2/3"],
    ["vod", "1100"],
  ];
  for (const [kind, id] of ok) assert.equal(isContentCard(kind, id), true, `${kind}:${id}`);
  const bad = [
    // 숫자만 있는 것은 번호다: 0으로 시작하거나 너무 길면 번호도 주소도 아니다
    ["book", "012"],
    ["book", "0"],
    ["book", "1234567890"],
    ["book", "x".repeat(101)],
    ["book", "lec aicode"],
    ["book", "lec/aicode"],
    ["book", "한글"],
    ["book", "a.b"],
    ["book", ""],
    ["section", "lec-aicode"],
    ["section", "lec-aicode/chapter01"],
    ["section", "lec-aicode/chapter01/01-1/extra"],
    ["section", "lec-aicode//01-1"],
    ["section", "/chapter01/01-1"],
    ["section", "../chapter01/01-1"],
    // 강의·문제는 주소로 가리키지 않는다
    ["vod", "python-basic"],
    ["algo", "a/b"],
  ];
  for (const [kind, id] of bad) assert.equal(isContentCard(kind, id), false, `${kind}:${id}`);
  assert.equal(isCardNumber("12"), true);
  assert.equal(isCardNumber(12), true);
  assert.equal(isCardNumber("lec-aicode"), false);
  assert.equal(isCardNumber("012"), false);
  assert.equal(isCardNumber(null), false);
});

test("모양이 틀린 주소 카드 줄은 카드로 읽지 않고 원문 그대로 지킨다", () => {
  const broken = [
    '::content[빈칸]{kind="book" id="lec aicode"}',
    '::content[두 조각]{kind="section" id="lec-aicode/chapter01"}',
    '::content[강의 주소]{kind="vod" id="python-basic"}',
    '::content[다른 속성]{kind="book" id="lec-aicode" href="https://evil.test"}',
  ];
  for (const line of broken) {
    assert.ok(!typesOf(line).includes("contentCardBlock"), line);
    assert.equal(roundTrip(line), line);
  }
});

test("카드를 모르는 편집기(블로그·교재)는 주소 카드 줄도 원문 그대로 지킨다", () => {
  const line = '::content[1.1 준비]{kind="section" id="lec-aicode/chapter01/01-1"}';
  for (const manager of [plain, book]) {
    assert.ok(!typesOf(line, manager).includes("contentCardBlock"));
    assert.equal(roundTrip(`앞\n\n${line}\n\n뒤`, manager), `앞\n\n${line}\n\n뒤`);
  }
});
