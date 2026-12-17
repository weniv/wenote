// 찾기·바꾸기: 편집기(search.js)와 원문 입력란(textareaSearch.js)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { findMatches, searchCommands, searchKey } from "../editor/lib/search.js";
import { createTextareaSearch } from "../editor/components/textareaSearch.js";

const extensions = createEditorExtensions({ book: false });
const schema = getSchema(extensions);
const manager = getMarkdownManager({ book: false });

// 편집기 없이 명령을 시험하는 작은 view (화면 좌표가 없으니 굴리기는 건너뛴다)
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
  // 편집기처럼 불러온 때의 문서로 원래 블록을 기억한다
  const baseline = rekeyBaseline(result.baseline, doc.toJSON());
  const toMarkdown = () => editorDocToMarkdown(view.state.doc.toJSON(), manager, baseline);
  return { view, toMarkdown };
};

test("finds text across formatting but not across images or line breaks", () => {
  const { view } = createView("**코**드와 코드\n\n코  \n드\n");
  const matches = findMatches(view.state.doc, "코드");
  assert.equal(matches.length, 2);
  assert.equal(view.state.doc.textBetween(matches[0].from, matches[0].to), "코드");
  assert.equal(findMatches(view.state.doc, "코드", { caseSensitive: true }).length, 2);
  assert.deepEqual(findMatches(view.state.doc, ""), []);
});

test("case-insensitive by default, case-sensitive on request", () => {
  const { view } = createView("Wenote wenote WENOTE\n");
  assert.equal(findMatches(view.state.doc, "wenote").length, 3);
  assert.equal(findMatches(view.state.doc, "wenote", { caseSensitive: true }).length, 1);
});

test("next/previous wrap around, replace moves on, replace all changes every match", () => {
  const { view, toMarkdown } = createView("가 나 가\n\n- 가 목록\n\n```\n가 코드\n```\n");
  const search = searchCommands(view);
  assert.deepEqual(search.setQuery("가"), { count: 4, index: 0 });
  assert.equal(search.next().index, 1);
  assert.equal(search.previous().index, 0);
  assert.equal(search.previous().index, 3);
  search.next();
  assert.deepEqual(search.replace("다"), { count: 3, index: 0 });
  assert.equal(toMarkdown(), "다 나 가\n\n- 가 목록\n\n```\n가 코드\n```\n");
  assert.equal(search.replaceAll("라"), 3);
  assert.equal(toMarkdown(), "다 나 라\n\n- 라 목록\n\n```\n라 코드\n```\n");
  assert.equal(searchKey.getState(view.state).matches.length, 0);
  search.clear();
  assert.equal(searchKey.getState(view.state).query, "");
});

test("the markdown source box finds, replaces and reports matches for highlighting", () => {
  let text = "# 코드\n\n코드와 CODE\n";
  let reported = null;
  const search = createTextareaSearch({
    getArea: () => null,
    getText: () => text,
    setText: (next) => {
      text = next;
    },
    onMatches: (matches, index) => {
      reported = { count: matches.length, index };
    },
  });
  assert.deepEqual(search.setQuery("코드"), { count: 2, index: 0 });
  assert.deepEqual(reported, { count: 2, index: 0 });
  assert.equal(search.next().index, 1);
  search.replace("본문");
  assert.equal(text, "# 코드\n\n본문와 CODE\n");
  assert.equal(search.setQuery("code").count, 1);
  assert.equal(search.replaceAll("x"), 1);
  assert.equal(text, "# 코드\n\n본문와 x\n");
  search.clear();
  assert.deepEqual(reported, { count: 0, index: -1 });
});

test("단어 단위: 앞뒤가 글자·숫자가 아닐 때만 맞는다 (한글 조사가 붙은 말은 빼고, 특수 문자는 글자 그대로)", () => {
  const { view, toMarkdown } = createView("코드와 코드 소스코드 (코드) i.e. i+1 file.js\n");
  assert.equal(findMatches(view.state.doc, "코드").length, 4);
  assert.equal(findMatches(view.state.doc, "코드", { wholeWord: true }).length, 2);
  assert.equal(findMatches(view.state.doc, "i", { wholeWord: true }).length, 2);
  // 정규식이 아니면 . 은 글자 그대로
  assert.equal(findMatches(view.state.doc, "file.js", { wholeWord: true }).length, 1);
  assert.equal(findMatches(view.state.doc, "file?js", { wholeWord: true }).length, 0);
  const search = searchCommands(view);
  assert.equal(search.supportsWholeWord, true);
  assert.equal(search.setQuery("코드", { wholeWord: true }).count, 2);
  // 단어 단위만 켠 바꾸기는 $1을 글자 그대로 쓴다
  assert.equal(search.replaceAll("$1"), 2);
  assert.equal(toMarkdown(), "코드와 $1 소스코드 ($1) i.e. i+1 file.js\n");
});

test("원문 입력란 찾기도 단어 단위를 지원한다", () => {
  let text = "let i = 1; for (i in list) items.push(i)\n";
  const search = createTextareaSearch({
    getArea: () => null,
    getText: () => text,
    setText: (next) => {
      text = next;
    },
    onMatches: () => {},
  });
  assert.equal(search.supportsWholeWord, true);
  assert.equal(search.setQuery("i").count, 6);
  assert.equal(search.setQuery("i", { wholeWord: true }).count, 3);
  search.replaceAll("idx");
  assert.equal(text, "let idx = 1; for (idx in list) items.push(idx)\n");
});

test("원문 블록 안도 찾는다: 블록을 고르고, 바꾸기·모두 바꾸기는 원문 글자를 바꾼다", () => {
  const { view, toMarkdown } = createView("가 문단\n\n<aside>\n<b>가 제목</b> 가 본문\n</aside>\n\n끝 가\n");
  const search = searchCommands(view);
  assert.deepEqual(search.setQuery("가"), { count: 4, index: 0 });
  const matches = searchKey.getState(view.state).matches;
  assert.equal(matches.filter((match) => match.raw).length, 2);
  assert.deepEqual(search.next(), { count: 4, index: 1, inRaw: true });
  assert.equal(view.state.selection.node?.type.name, "rawMarkdown");
  // 원문 블록 안 첫째 것을 바꾸면 같은 블록의 다음 것으로 간다
  assert.deepEqual(search.replace("나"), { count: 3, index: 1, inRaw: true });
  assert.equal(toMarkdown(), "가 문단\n\n<aside>\n<b>나 제목</b> 가 본문\n</aside>\n\n끝 가\n");
  assert.equal(search.replaceAll("다"), 3);
  assert.equal(toMarkdown(), "다 문단\n\n<aside>\n<b>나 제목</b> 다 본문\n</aside>\n\n끝 다\n");
  // 정규식의 $1도 원문 안에서 채운다
  search.setQuery("(나|다) 제목", { regex: true });
  search.replace("$1 머리");
  assert.match(toMarkdown(), /<b>나 머리<\/b>/);
});
