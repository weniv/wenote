// 마크다운 붙여넣기(markdownClipboard.js): 어떤 글을 마크다운으로 읽는지, 붙여넣은 뒤 문서와 저장되는 마크다운
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { clipboardText, looksLikeMarkdown, markdownSlice, markdownTextOf } from "../editor/lib/markdownClipboard.js";

const schema = getSchema(createEditorExtensions({}));
const manager = getMarkdownManager({ book: false });

/** 클립보드 흉내 */
const clipboard = (entries) => ({
  types: Object.keys(entries),
  getData: (type) => entries[type] ?? "",
});

/** source 문서의 marker 글자 자리에 붙여넣고 저장한 마크다운 */
const pasteInto = (source, marker, pasted) => {
  const doc = schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc);
  let at = null;
  doc.descendants((node, pos) => {
    if (at === null && node.isText && node.text.includes(marker)) at = pos + node.text.indexOf(marker);
  });
  let state = EditorState.create({ doc });
  state = state.apply(state.tr.setSelection(TextSelection.create(doc, at, at + marker.length)));
  const tr = state.tr.replaceSelection(markdownSlice(schema, pasted, manager));
  return editorDocToMarkdown(tr.doc.toJSON(), manager).trim();
};

test("마크다운 기호가 있는 글만 마크다운으로 읽는다", () => {
  assert.ok(looksLikeMarkdown("## 제목\n본문"));
  assert.ok(looksLikeMarkdown("- 하나\n- 둘"));
  assert.ok(looksLikeMarkdown("1. 첫째"));
  assert.ok(looksLikeMarkdown("- [ ] 할 일"));
  assert.ok(looksLikeMarkdown("> 인용"));
  assert.ok(looksLikeMarkdown("```js\nconst a = 1;\n```"));
  assert.ok(looksLikeMarkdown("| 가 | 나 |\n| --- | --- |\n| 1 | 2 |"));
  assert.ok(looksLikeMarkdown("이건 **중요**합니다"));
  assert.ok(looksLikeMarkdown("[위니브](https://weniv.co.kr)"));
  assert.ok(!looksLikeMarkdown("그냥 평범한 문장입니다.\n두 번째 줄."));
  assert.ok(!looksLikeMarkdown("2 * 3 * 4 = 24"));
  assert.ok(!looksLikeMarkdown("snake_case_name 과 C:\\Users\\me"));
  assert.ok(!looksLikeMarkdown("#해시태그"));
  assert.ok(!looksLikeMarkdown("-5도"));
});

test("서식 있는 HTML이 함께 오면 기본 붙여넣기에 맡긴다 (VS Code 마크다운은 예외)", () => {
  assert.equal(markdownTextOf(clipboard({ "text/plain": "## 제목" })), "## 제목");
  assert.equal(markdownTextOf(clipboard({ "text/plain": "## 제목", "text/html": "<h2>제목</h2>" })), null);
  assert.equal(markdownTextOf(clipboard({ "text/plain": "평범한 글" })), null);
  const vscode = (mode) => clipboard({ "text/plain": "## 제목", "text/html": "<div>## 제목</div>", "vscode-editor-data": JSON.stringify({ mode }) });
  assert.equal(markdownTextOf(vscode("markdown")), "## 제목");
  assert.equal(markdownTextOf(vscode("javascript")), null);
});

test("여러 블록을 붙여넣으면 제목·목록·코드·인용 블록이 된다", () => {
  const pasted = "## 붙인 제목\n\n- 첫 항목 **굵게**\n- 둘째 항목\n\n```js\nconst a = 1;\n```\n\n> 인용";
  assert.equal(pasteInto("앞 문단\n\n여기\n\n뒤 문단\n", "여기", pasted), `앞 문단\n\n${pasted}\n\n뒤 문단`);
});

test("한 줄짜리 서식은 지금 문단 안에 글자로 들어간다", () => {
  assert.equal(pasteInto("앞 여기 뒤\n", "여기", "**굵게**와 `코드`"), "앞 **굵게**와 `코드` 뒤");
});

test("윈도 줄바꿈(CRLF)으로 복사한 마크다운도 읽는다", () => {
  assert.equal(pasteInto("여기\n", "여기", "- 가\r\n- 나\r\n"), "- 가\n- 나");
});

test("문단 가운데에 표를 붙여도 뒤 글자가 표 칸 안으로 들어가지 않는다", () => {
  const out = pasteInto("앞 여기 뒤\n", "여기", "| 가 | 나 |\n| --- | --- |\n| 1 | 2 |");
  assert.ok(!/2 뒤/.test(out), out);
  assert.match(out, /^앞/);
  assert.match(out, /뒤$/);
});

test("표를 붙여넣으면 표가 된다", () => {
  const out = pasteInto("여기\n", "여기", "| 가 | 나 |\n| --- | --- |\n| 1 | 2 |");
  const doc = markdownToEditorDoc(out, manager).doc;
  assert.equal(doc.content[0].type, "table");
});

/** source 문서에서 from 글자부터 to 글자까지 복사한 글자 판 내용 */
const copyFrom = (source, from, to) => {
  const doc = schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc);
  const find = (marker, end) => {
    let at = null;
    doc.descendants((node, pos) => {
      if (at === null && node.isText && node.text.includes(marker)) at = pos + node.text.indexOf(marker) + (end ? marker.length : 0);
    });
    return at;
  };
  const start = find(from, false);
  const end = find(to, true);
  // 편집기가 복사할 때 넘기는 조각과 같게 (selection.content(): 문서 맨 위부터 상위 블록을 담는다)
  return clipboardText(schema, TextSelection.create(doc, start, end).content(), manager);
};

test("꾸밈 있는 부분을 복사하면 글자 판에 마크다운을 담는다", () => {
  assert.equal(copyFrom("## 제목\n\n- 가\n- **나**\n", "제목", "나"), "## 제목\n\n- 가\n- **나**");
  assert.equal(copyFrom("앞 **굵게** 뒤\n", "굵게", "뒤"), "**굵게** 뒤");
  assert.equal(copyFrom("3. 셋\n4. **넷**\n", "셋", "넷"), "3. 셋\n4. **넷**");
  assert.equal(copyFrom("- [ ] 할 일\n- [x] 끝\n", "할 일", "끝"), "- [ ] 할 일\n- [x] 끝");
});

test("한 줄 안에서 고른 글자는 목록·제목 기호 없이 그 글자만 (서식은 마크다운으로)", () => {
  assert.equal(copyFrom("- 목록 안 **굵은** 낱말\n", "목록", "낱말"), "목록 안 **굵은** 낱말");
  assert.equal(copyFrom("## 제목의 *일부*만\n", "제목", "만"), "제목의 *일부*만");
  assert.equal(copyFrom("> 인용 안 `코드`\n", "인용", "드"), "인용 안 `코드`");
  assert.equal(copyFrom("- 그냥 글자\n", "그냥", "글자"), "그냥 글자");
});

test("인용 안 여러 문단을 고르면 인용째로", () => {
  assert.equal(copyFrom("> 첫 **문단**\n>\n> 둘째\n", "첫", "둘째"), "> 첫 **문단**\n>\n> 둘째");
});

test("메모는 복사한 글에 남기지 않는다", () => {
  const memoStore = '<!-- wenote:memos\n{"id":"1","date":"2026-10-07","text":"의견"}\n-->';
  const source = `앞 <span data-memo="1">메모 단 **글**</span> 뒤\n\n${memoStore}\n`;
  assert.equal(copyFrom(source, "앞", "뒤"), "앞 메모 단 **글** 뒤");
  assert.equal(copyFrom(`앞 <span data-memo="1">메모 단 글</span> 뒤\n\n${memoStore}\n`, "앞", "뒤"), "앞 메모 단 글 뒤");
});

test("꾸밈 없는 글은 글자 그대로 (마크다운 기호를 이스케이프하지 않는다)", () => {
  assert.equal(copyFrom("C:\\Users 와 2 * 3\n\n둘째 문단\n", "C:", "문단"), "C:\\Users 와 2 * 3\n\n둘째 문단");
});
