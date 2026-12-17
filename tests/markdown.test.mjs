import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, isSameMarkdown, markdownToEditorDoc, parseMdast, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { parseDirectiveAttributes, setDirectiveAttribute } from "../editor/lib/bookSyntax.js";

const load = (source, book = true) => {
  const manager = getMarkdownManager({ book });
  const schema = getSchema(createEditorExtensions({ book }));
  const result = markdownToEditorDoc(source, manager);
  const node = schema.nodeFromJSON(result.doc);
  node.check();
  const doc = node.toJSON();
  doc.content.push({ type: "paragraph" });
  return { ...result, doc, manager, baseline: rekeyBaseline(result.baseline, doc) };
};

test("unchanged manuscripts preserve CRLF, whitespace and original block formatting after schema normalization", () => {
  const sources = [
    "", " \n\n", "\t\r\n \r\n", "# Title\r\n\r\ntext\r\n",
    "\nTitle\n=====\n\n* one\n\n* two\n\n| a | b |\n| --- | --- |\n| c | d |\n",
    "```js\r\nconst x = 1;\r\n```\r\n",
    ":::div{.callout}\r\nfirst\r\n\r\nsecond\r\n:::\r\n",
    "::a[링크]{.btn-link href='https://example.com' target='_blank'}\n",
    "문장<br/>\n다음 **문장(설명)**입니다.\n",
  ];
  for (const book of [false, true]) {
    for (const source of sources) {
      const { doc, manager, baseline } = load(source, book);
      assert.equal(editorDocToMarkdown(doc, manager, baseline), source, JSON.stringify({ book, source }));
    }
  }
});

test("editing one block retains the spelling and line endings of other blocks", () => {
  const source = "Title\r\n=====\r\n\r\nold\r\n\r\n* one\r\n* two\r\n";
  const { doc, manager, baseline } = load(source);
  doc.content[1].content[0].text = "new";
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source.replace("old", "new"));
});

test("containers inside lists retain separate paragraphs and empty containers remain valid", () => {
  const source = "- intro\n\n  :::div{.callout}\n  first\n\n  second\n  :::\n";
  const { doc, manager, baseline, rawCount } = load(source);
  assert.equal(rawCount, 0);
  const container = doc.content[0].content[0].content[1];
  assert.equal(container.type, "directiveContainer");
  assert.deepEqual(container.content.map((node) => node.type), ["paragraph", "paragraph"]);
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
  container.content[0].content[0].text = "changed";
  const output = editorDocToMarkdown(doc, manager, baseline);
  assert.match(output, /changed\n[ \t]*\n[ \t]*second/);
  const empty = load(":::div{.callout}\n:::\n");
  assert.equal(editorDocToMarkdown(empty.doc, empty.manager, empty.baseline), ":::div{.callout}\n:::\n");
});

test("list items that start with a button or a code block get an empty leading paragraph (valid editor document)", () => {
  // 목록 항목은 문단으로 시작해야 한다 (Tiptap listItem: paragraph block*). 전에는 원문 블록으로 두었다.
  // 이제 앞에 빈 문단을 넣어 항목으로 열고, 쓸 때는 기호만 남긴다 (normalizeParsedDoc, SpreadListItem).
  for (const source of ["- ::a[link]{href='x'}\n", "1) \n   ```\n   a  1\n   ```\n"]) {
    const { doc, manager, baseline, rawCount } = load(source);
    assert.equal(rawCount, 0, JSON.stringify(source));
    const item = doc.content[0].content[0];
    assert.equal(item.content[0].type, "paragraph");
    assert.equal(item.content[0].content, undefined);
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
    assert.ok(isSameMarkdown(editorDocToMarkdown(doc, manager, null), source), JSON.stringify(source));
  }
});

// 스키마 검사로 원문 블록이 됐던 유형 중 같은 마크다운으로 저장되는 표현이 있는 것들
const RECOVERED = {
  "inline code with other marks": [
    "구분이 헷갈린다면 **`package.json` 파일이 있는지** 확인하세요.\n",
    "<highlight>슬래시(`/`)로 시작하는 명령어</highlight>가 있습니다.\n",
    "> _`const`로 선언하고 문제 생기면 `let`으로 변경하세요!_\n",
    "메뉴 버튼(**`···`**) → `설정`\n",
  ],
  "images beside text": [
    "text ![image](/images/a.png)\n",
    "![](/images/a.png)\n![](/images/b.png '설명')\n",
    "![Plan](/images/plan.png)\n*그림 7-10: 내용*\n",
    "설치 화면입니다.\n![](/images/install.png)\n",
    "| Before | After |\n| --- | --- |\n| ![](/images/a.png) | ![](/images/b.png) |\n",
    "1. 첫째\n\n   ![](/images/a.png)\n\n2. 둘째\n",
  ],
  "list items without a leading paragraph": [
    "1.\n2.\n3.\n",
    "- **Suno**\n    - 위니브 사용사례: \n        - [DJ](https://youtu.be/x)\n",
  ],
};

test("recovered block types load as editable nodes and save unchanged", () => {
  for (const [kind, sources] of Object.entries(RECOVERED)) {
    for (const source of sources) {
      const { doc, manager, baseline, rawCount } = load(source);
      assert.equal(rawCount, 0, `${kind}: ${JSON.stringify(source)}`);
      assert.equal(editorDocToMarkdown(doc, manager, baseline), source, `${kind}: ${JSON.stringify(source)}`);
      // 고치지 않은 원고뿐 아니라 새로 직렬화해도 같은 의미여야 다른 곳을 고쳤을 때 안전하다
      assert.ok(isSameMarkdown(editorDocToMarkdown(doc, manager, null), source), `${kind}: ${JSON.stringify(source)}`);
    }
  }
});

test("editing next to a recovered block keeps its original spelling, editing inside it keeps its meaning", () => {
  const source = "intro\n\n구분은 **`package.json` 파일이 있는지** 확인.\n\n![a](/a.png)\n*그림 1: 설명*\n\nend\n";
  const { doc, manager, baseline } = load(source);
  doc.content[0].content[0].text = "changed";
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source.replace("intro", "changed"));

  const edited = load(source);
  const paragraph = edited.doc.content[1];
  paragraph.content.at(-1).text = " 다시 확인.";
  const caption = edited.doc.content[2];
  assert.deepEqual(caption.content.map((node) => node.type), ["inlineImage", "text", "text"]);
  caption.content[2].text = "그림 1: 새 설명";
  const output = editorDocToMarkdown(edited.doc, edited.manager, edited.baseline);
  assert.ok(output.startsWith("intro\n\n"));
  assert.ok(output.endsWith("\n\nend\n"));
  assert.ok(
    isSameMarkdown(output, "intro\n\n구분은 **`package.json` 파일이 있는지** 다시 확인.\n\n![a](/a.png)\n*그림 1: 새 설명*\n\nend\n"),
    output
  );
});

test("tables made or grown in the editor save as markdown tables without touching other blocks", () => {
  const source = "Intro\n=====\n\n| a | b |\n|---|---|\n| 1 | 2 |\n";
  const { doc, manager, baseline } = load(source, false);
  const cell = (type, text) => ({ type, content: [{ type: "paragraph", content: text ? [{ type: "text", text }] : [] }] });
  const row = (type, texts) => ({ type: "tableRow", content: texts.map((text) => cell(type, text)) });
  // 기존 표에 행·열 추가 (아래 행, 오른쪽 열)
  const table = doc.content[1];
  table.content = [
    row("tableHeader", ["a", "b", ""]),
    row("tableCell", ["1", "2", ""]),
    row("tableCell", ["", "", ""]),
  ];
  // 크기 고르기로 새로 넣은 2행 × 4열 빈 표
  doc.content.splice(2, 0, { type: "table", content: [row("tableHeader", ["", "", "", ""]), row("tableCell", ["", "", "", ""])] });
  const output = editorDocToMarkdown(doc, manager, baseline);
  assert.ok(output.startsWith("Intro\n=====\n\n"), output);
  const tables = parseMdast(output).children.filter((node) => node.type === "table");
  assert.deepEqual(
    tables.map((node) => [node.children.length, node.children[0].children.length]),
    [
      [3, 3],
      [2, 4],
    ]
  );
});

test("changing a directive href does not rewrite quoted values or other attributes", () => {
  const source = `{.btn-link title="example href=old words" href='actual' target="_blank"}`;
  const changed = setDirectiveAttribute(source, "href", "https://new");
  assert.equal(changed, `{.btn-link title="example href=old words" href="https://new" target="_blank"}`);
  assert.equal(parseDirectiveAttributes(changed).href, "https://new");
  assert.equal(setDirectiveAttribute(source, "href", ""), `{.btn-link title="example href=old words" target="_blank"}`);
  assert.equal(setDirectiveAttribute(`{title='href="example"'}`, "href", "new"), `{title='href="example"' href="new"}`);
  assert.equal(parseDirectiveAttributes(setDirectiveAttribute('{href="first" href="last"}', "href", "new")).href, "new");
  // 공개 화면(remark-directive)은 따옴표 안 역슬래시를 이스케이프로 읽지 않는다
  assert.equal(setDirectiveAttribute("{.btn-link}", "href", 'a\\b"c'), '{.btn-link href="a%5Cb%22c"}');
});

test("교재 그림 대체 글: 큰따옴표가 든 글은 작은따옴표로, 비워도 alt=\"\"를 남기고, 맨 앞 속성을 지워도 앞 빈칸이 남지 않는다", () => {
  const source = `{width="600" alt="" src="/images/a.png"}`;
  const changed = setDirectiveAttribute(source, "alt", '로고 "새"', { text: true, keepEmpty: true });
  assert.equal(changed, `{width="600" alt='로고 "새"' src="/images/a.png"}`);
  assert.equal(parseDirectiveAttributes(changed).alt, '로고 "새"');
  assert.equal(setDirectiveAttribute(changed, "alt", "", { text: true, keepEmpty: true }), source);
  assert.equal(setDirectiveAttribute(source, "width", ""), `{alt="" src="/images/a.png"}`);
  // 큰따옴표·작은따옴표가 다 들었으면 전처럼 %22
  assert.equal(setDirectiveAttribute("{}", "alt", `it's "x"`, { text: true }), `{alt="it's %22x%22"}`);
});

test("an inserted raw block left empty is not saved as blank lines", () => {
  const { doc, manager, baseline } = load("앞 문단\n\n뒤 문단\n", false);
  doc.content.splice(1, 0, { type: "rawMarkdown", attrs: { source: " \n", kind: "원문" } });
  assert.equal(editorDocToMarkdown(doc, manager, baseline), "앞 문단\n\n뒤 문단\n");
});

test("editing the first of two identical blocks keeps the spacing around the second", () => {
  for (const source of ["정답\n\n본문\n\n정답\n", "\n예시\n\n중간\n\n\n예시\n", "a\n\nsame\n\n\n\nsame\n\n"]) {
    const { doc, manager, baseline } = load(source, false);
    const index = doc.content.findIndex((node) => node.content?.[0]?.text && node.content[0].text !== "a");
    const original = doc.content[index].content[0].text;
    doc.content[index].content[0].text = "수정";
    assert.equal(editorDocToMarkdown(doc, manager, baseline), source.replace(original, "수정"), JSON.stringify(source));
  }
});

test("many places that only differ when the whole document is joined do not turn the whole document raw", () => {
  // 기호가 다른 목록이 이웃하면(- 와 *) 이어 쓸 때 한 목록으로 합쳐진다. 예전에는 한 번에 한 곳씩 고쳐 30번 안에
  // 끝나지 않으면 문서 전체를 원문 블록 하나로 열었다.
  const source = Array.from({ length: 45 }, (_, i) => `${i + 1}차 회의\n\n결정 사항\n\n- 안건 ${i}\n\n* 결정 ${i}\n`).join("\n");
  const { doc, manager, baseline, isWholeRaw } = load(source, false);
  assert.equal(isWholeRaw, false);
  assert.ok(doc.content.some((node) => node.type === "paragraph"));
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
  const index = doc.content.findIndex((node) => node.type === "paragraph" && node.content?.[0]?.text === "20차 회의");
  doc.content[index].content[0].text = "20차 회의 (연기)";
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source.replace("20차 회의", "20차 회의 (연기)"));
});

test("long documents: editing checks only around the edit, and still falls back when the meaning would change", () => {
  // 20000자가 넘는 문서는 고친 블록 둘레만 다시 읽는다 (markdownBlocks.js LOCAL_CHECK_LENGTH)
  const paragraphs = Array.from({ length: 500 }, (_, i) => `${i}번째 문단 [메모] 2026.01.01~2026.12.31 _참고_ 입니다.`);
  const source = `${paragraphs.join("\n\n")}\n\n- 하나\n- 둘\n`;
  assert.ok(source.length > 20000);
  const { doc, manager, baseline } = load(source, false);
  const tail = doc.content[200].content.at(-1);
  tail.text = tail.text.replace("입니다", "였습니다");
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source.replace("200번째 문단 [메모] 2026.01.01~2026.12.31 _참고_ 입니다", "200번째 문단 [메모] 2026.01.01~2026.12.31 _참고_ 였습니다"));
  // 마지막 문단을 목록처럼 보이게 고치면 이웃 목록과 붙지 않도록 변환기 표기(\-)로 쓴다
  const last = doc.content.findIndex((node) => node.type === "bulletList") - 1;
  doc.content[last].content[0].text = "- 셋";
  const output = editorDocToMarkdown(doc, manager, baseline);
  assert.ok(isSameMarkdown(output, manager.serialize(doc)));
  assert.ok(output.includes("\\- 셋"), output.slice(-80));
});

test("a paragraph that starts like another block is escaped so it stays a paragraph", () => {
  for (const text of ["2026. 10. 6. 회의", "1. 번호", "3) 괄호", "- 하이픈", "+ 더하기", "# 해시", "---", "==="]) {
    const { doc, manager, baseline } = load("앞\n\n원래\n\n뒤\n", false);
    doc.content[1].content[0].text = text;
    const saved = editorDocToMarkdown(doc, manager, baseline);
    const reloaded = load(saved, false).doc.content;
    assert.deepEqual(reloaded.map((node) => node.type), ["paragraph", "paragraph", "paragraph", "paragraph"], saved);
    assert.equal(reloaded[1].content[0].text, text);
  }
});

test("textbook syntax does not leak into the normal converter", () => {
  load(":::div{.box}\n상자\n:::\n", true);
  for (const source of ["**bold** text\n", "**한글**에 붙은 굵게\n", "# **굵은** 제목\n"]) {
    assert.equal(load(source, false).rawCount, 0, source);
  }
});

test("underline is not an editor mark (markdown has none), so ++text++ stays as written", () => {
  const schema = getSchema(createEditorExtensions({ book: false }));
  assert.equal(schema.marks.underline, undefined);
  const source = "++밑줄 아님++ 글\n";
  const { doc, manager, baseline, rawCount } = load(source, false);
  assert.equal(rawCount, 0);
  assert.equal(editorDocToMarkdown(doc, manager, baseline), source);
});
