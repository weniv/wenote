// 12/3 요청: "교안 편집에서 접었다 펴는 details도 1개가 더 생긴다".
// 교재 편집기는 <details>를 여는 줄·닫는 줄 원문 블록 두 개로 갈라 보였다. 이제 위룸 토글과 같은 블록 하나로 보이고 <details>로 저장한다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { BLOCK_ITEMS, blockItemsFor } from "../editor/lib/blockCatalog.js";

const schema = getSchema(createEditorExtensions({ undoRedo: false, book: true }));
const book = getMarkdownManager({ book: true });
const parse = (source) => markdownToEditorDoc(source, book);
const docOf = (source) => schema.nodeFromJSON(parse(source).doc);
const typesOf = (source) => docOf(source).content.content.map((node) => node.type.name);
// 대응표 없이 새로 쓴 마크다운 (고친 블록이 이렇게 쓰인다)
const fresh = (source) => editorDocToMarkdown(docOf(source).toJSON(), book).trim();
// 대응표를 쓴 저장 (고치지 않은 블록은 원문 그대로)
const kept = (source) => {
  const { doc, baseline } = parse(source);
  return editorDocToMarkdown(schema.nodeFromJSON(doc).toJSON(), book, baseline);
};

const DETAILS = "<details>\n<summary>이전 판(KWCAG 2.1, 24개 항목) 표 보기</summary>\n\n안쪽 문단 **굵게**\n\n- 목록\n</details>";

test("<details>는 토글 블록 하나다 (제목 + 안쪽 블록), 새로 써도 같은 원고", () => {
  const doc = docOf(`앞\n\n${DETAILS}\n\n뒤`);
  assert.deepEqual(doc.content.content.map((node) => node.type.name), ["paragraph", "toggleBlock", "paragraph"]);
  const toggle = doc.child(1);
  assert.equal(toggle.firstChild.type.name, "toggleSummary");
  assert.equal(toggle.firstChild.textContent, "이전 판(KWCAG 2.1, 24개 항목) 표 보기");
  assert.deepEqual(toggle.content.content.slice(1).map((node) => node.type.name), ["paragraph", "bulletList"]);
  assert.equal(fresh(DETAILS), DETAILS);
  assert.equal(kept(`앞\n\n${DETAILS}\n\n뒤`), `앞\n\n${DETAILS}\n\n뒤`);
});

test("속성(open·name)과 제목의 &·<를 그대로 지킨다", () => {
  const source = '<details name="faq" open>\n<summary>A &amp; B &lt;태그&gt;</summary>\n\n안쪽\n</details>';
  assert.deepEqual(typesOf(source), ["toggleBlock"]);
  assert.equal(docOf(source).firstChild.firstChild.textContent, "A & B <태그>");
  assert.equal(kept(source), source);
  assert.equal(fresh(source), source);
});

test("제목 줄 아래 빈 줄이 없는 <details>는 원문 블록 그대로 (공개 화면이 안쪽을 HTML 글자로 읽어 뜻이 다르다)", () => {
  const source = "<details>\n<summary>제목</summary>\n바로 붙은 **안쪽**\n</details>";
  assert.ok(!typesOf(source).includes("toggleBlock"));
  assert.equal(kept(source), source);
});

test("겹친 <details>와 안쪽 코드 울타리 속 </details>를 바로 센다", () => {
  const source = [
    "<details>",
    "<summary>바깥</summary>",
    "",
    "```html",
    "</details>",
    "```",
    "",
    "<details>",
    "<summary>안쪽</summary>",
    "",
    "안쪽 글",
    "</details>",
    "</details>",
  ].join("\n");
  const doc = docOf(source);
  assert.deepEqual(doc.content.content.map((node) => node.type.name), ["toggleBlock"]);
  assert.deepEqual(doc.firstChild.content.content.map((node) => node.type.name), ["toggleSummary", "codeBlock", "toggleBlock"]);
  assert.equal(fresh(source), source);
});

test("모양이 다른 <details>는 원문 블록 그대로 (제목 줄이 없거나, 제목에 태그가 있거나, 닫는 줄이 없을 때)", () => {
  for (const source of [
    "<details>\n안쪽만\n</details>",
    "<details>\n<summary><b>굵은 제목</b></summary>\n\n안쪽\n</details>",
    "<details>\n<summary>닫지 않음</summary>\n\n안쪽",
  ]) {
    assert.ok(!typesOf(source).includes("toggleBlock"), source);
    assert.equal(kept(source), source);
  }
});

test("상자 안 <details>는 전처럼 상자째 원문 블록, 편집기에서 상자 안에 넣은 토글은 바깥 콜론을 늘리지 않는다", () => {
  const source = ":::div{.box}\n<details>\n<summary>정답</summary>\n\n안\n</details>\n:::";
  assert.deepEqual(typesOf(source), ["rawMarkdown"]);
  assert.equal(kept(source), source);
  const json = {
    type: "doc",
    content: [
      {
        type: "directiveContainer",
        attrs: { name: "div", fence: ":::", attrs: "{.box}" },
        content: [
          {
            type: "toggleBlock",
            content: [
              { type: "toggleSummary", content: [{ type: "text", text: "정답" }] },
              { type: "directiveContainer", attrs: { name: "div", fence: ":::", attrs: "{.callout}" }, content: [{ type: "paragraph", content: [{ type: "text", text: "안" }] }] },
            ],
          },
        ],
      },
    ],
  };
  assert.equal(
    editorDocToMarkdown(schema.nodeFromJSON(json).toJSON(), book).trim(),
    "::::div{.box}\n<details>\n<summary>정답</summary>\n\n:::div{.callout}\n안\n:::\n</details>\n::::"
  );
});

test("슬래시 '토글'은 위룸과 교재에서, 교재는 <details>로 쓴다. 위룸은 :::toggle 그대로", () => {
  const keysOf = (options) => blockItemsFor(options).some((item) => item.key === "toggle");
  assert.equal(keysOf({ isBook: true }), true);
  assert.equal(keysOf({ isBook: false, site: true }), true);
  assert.equal(keysOf({ isBook: false }), false);
  const toggle = BLOCK_ITEMS.find((item) => item.key === "toggle");
  assert.ok(toggle);
  const json = { type: "doc", content: [{ type: "toggleBlock", content: [{ type: "toggleSummary", content: [{ type: "text", text: "정답" }] }, { type: "paragraph", content: [{ type: "text", text: "42" }] }] }] };
  assert.equal(editorDocToMarkdown(schema.nodeFromJSON(json).toJSON(), book).trim(), "<details>\n<summary>정답</summary>\n\n42\n</details>");
  const roomSchema = getSchema(createEditorExtensions({ undoRedo: false, directives: true }));
  const room = getMarkdownManager({ book: false, directives: true });
  assert.equal(editorDocToMarkdown(roomSchema.nodeFromJSON(json).toJSON(), room).trim(), ":::toggle[정답]\n42\n:::");
});

// 12/3 보고: "답 접기 안에 코드 상자가 있으면 저장할 때 닫는 </details>가 사라진다(just-markdown 01-2~01-5)".
// 전에는 </details> 줄이 따로 떨어진 원문 블록이어서, 앞 문단 끝에서 Delete 두 번(고르기 → 지우기)이나 '남는 블록'으로 보고 지우면 닫는 줄만 빠졌다.
// 이제 <details>부터 </details>까지가 토글 하나이고, 토글로 못 바꿀 때도 원문 블록 하나로 함께 남는다
test("코드 상자가 든 답 접기는 토글 하나, CRLF 원고는 닫는 줄까지 원문 블록 하나", () => {
  const answer = "<details>\n<summary>답 보기</summary>\n\n```markdown\n# 회의 준비\n\n자료를 모았습니다.\n```\n\n빈 줄을 둔 것이 핵심입니다.\n\n</details>";
  const source = `문제\n\n${answer}\n\n다음 절`;
  assert.deepEqual(typesOf(source), ["paragraph", "toggleBlock", "paragraph"]);
  assert.equal(kept(source), source);
  // CRLF 원고(위니버시티에 그렇게 올라간 절이 있다): 여러 줄 블록은 편집기가 아직 원문 블록으로 둔다(따로 있던 한계).
  // 그래도 답 접기 전체가 원문 블록 하나라 닫는 줄만 빠지지 않는다
  const crlf = answer.replace(/\n/g, "\r\n");
  const crlfSource = `앞\r\n\r\n${crlf}\r\n\r\n뒤`;
  const doc = parse(crlfSource).doc;
  assert.deepEqual(doc.content.map((node) => node.type), ["paragraph", "rawMarkdown", "paragraph"]);
  assert.equal(doc.content[1].attrs.source, crlf);
  assert.equal(kept(crlfSource), crlfSource);
});
