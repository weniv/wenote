// 정규식 찾기·바꾸기: 편집 화면(search.js)과 원문 입력란(textareaSearch.js)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { findMatches, regexMatches, regexReplacement, searchCommands, searchPattern } from "../editor/lib/search.js";
import { createTextareaSearch } from "../editor/components/textareaSearch.js";

const extensions = createEditorExtensions({ book: false });
const schema = getSchema(extensions);
const manager = getMarkdownManager({ book: false });

const createView = (markdown) => {
  const result = markdownToEditorDoc(markdown, manager);
  const doc = schema.nodeFromJSON(result.doc);
  const plugins = extensions.flatMap((extension) => (extension.name === "search" ? extension.config.addProseMirrorPlugins.call({}) : []));
  const view = {
    state: EditorState.create({ doc, plugins }),
    dispatch(tr) {
      this.state = this.state.apply(tr);
    },
    coordsAtPos() {
      throw new Error("no layout");
    },
  };
  const baseline = rekeyBaseline(result.baseline, doc.toJSON());
  return { view, toMarkdown: () => editorDocToMarkdown(view.state.doc.toJSON(), manager, baseline) };
};

test("정규식 식·자리·바꿀 말($1)", () => {
  assert.equal(searchPattern("(", {}), null);
  assert.equal(searchPattern("a+", { caseSensitive: true }).flags, "g");
  assert.deepEqual(regexMatches("a1 b22 c", searchPattern("\\d+")), [{ from: 1, to: 2 }, { from: 4, to: 6 }]);
  // 빈 일치는 건너뛴다
  assert.deepEqual(regexMatches("ab", searchPattern("x*")), []);
  assert.equal(regexReplacement("2026-10-14", searchPattern("(\\d+)-(\\d+)-(\\d+)"), "$1년 $2월 $3일"), "2026년 10월 14일");
});

test("편집 화면: 정규식으로 찾고, $1로 바꾸고, 그림·줄바꿈은 넘지 않는다", () => {
  const { view, toMarkdown } = createView("회의 2026-10-14, 마감 2026-10-31\n\n다음 문단 *그대로* [괄호]\n");
  const search = searchCommands(view);
  assert.equal(search.supportsRegex, true);
  assert.deepEqual(search.setQuery("(\\d{4})-(\\d\\d)-(\\d\\d)", { regex: true }), { count: 2, index: 0 });
  search.replace("$2/$3");
  assert.equal(toMarkdown(), "회의 10/14, 마감 2026-10-31\n\n다음 문단 *그대로* [괄호]\n");
  assert.equal(search.replaceAll("$1년 $2월 $3일"), 1);
  assert.equal(toMarkdown(), "회의 10/14, 마감 2026년 10월 31일\n\n다음 문단 *그대로* [괄호]\n");
  // 잘못된 식은 찾지 않고 알린다
  assert.deepEqual(search.setQuery("([", { regex: true }), { count: 0, index: -1, invalid: true });
  // 대소문자
  assert.equal(findMatches(view.state.doc, "다음", { regex: true }).length, 1);
  const breaks = createView("앞  \n뒤\n");
  assert.equal(findMatches(breaks.view.state.doc, "앞.뒤", { regex: true }).length, 0);
});

test("원문 입력란: 정규식 찾기·바꾸기(되돌리기 한 번), 잘못된 식 알림", () => {
  let text = "a1 b22 c333";
  const search = createTextareaSearch({ getArea: () => null, getText: () => text, setText: (next) => (text = next) });
  assert.equal(search.supportsRegex, true);
  assert.equal(search.setQuery("[a-z](\\d+)", { regex: true }).count, 3);
  search.replace("<$1>");
  assert.equal(text, "<1> b22 c333");
  assert.equal(search.replaceAll("#$1"), 2);
  assert.equal(text, "<1> #22 #333");
  assert.equal(search.setQuery("(", { regex: true }).invalid, true);
});
