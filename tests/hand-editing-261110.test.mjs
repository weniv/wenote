// 손 편집 다듬기 (11/10): ```js + Enter 언어, 취소선 Ctrl+Shift+X, 문단 Tab 받기 옵션, 데스크톱 오른쪽 클릭 메뉴 항목
import assert from "node:assert/strict";
import test from "node:test";
import { createRequire } from "node:module";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions } from "../editor/lib/editorExtensions.js";
import { codeLanguageFromFirstLine, freshCodeBlockPlugin } from "../editor/lib/codeLanguageEnter.js";

const require = createRequire(import.meta.url);
const schema = getSchema(createEditorExtensions({}));

/** 이미 있던 코드 블록 (불러온 원고) */
const codeState = (text, { language = null, at = null } = {}) => {
  const doc = schema.nodes.doc.create(null, [schema.nodes.codeBlock.create({ language }, text ? schema.text(text) : null)]);
  return EditorState.create({ doc, selection: TextSelection.create(doc, at ?? 1 + text.length), plugins: [freshCodeBlockPlugin()] });
};
/** 문단에서 ``` 를 쳐 방금 만든 코드 블록에 text를 친 상태 (입력 규칙 거래에는 "inputRule" 표시가 붙는다) */
const freshState = (text, { moveAway = false } = {}) => {
  const doc = schema.nodes.doc.create(null, [schema.nodes.paragraph.create(), schema.nodes.paragraph.create(null, schema.text("다른 줄"))]);
  let state = EditorState.create({ doc, selection: TextSelection.create(doc, 1), plugins: [freshCodeBlockPlugin()] });
  state = state.apply(state.tr.setBlockType(1, 1, schema.nodes.codeBlock).setMeta("inputRule", true));
  if (text) state = state.apply(state.tr.insertText(text));
  if (moveAway) {
    const end = state.doc.content.size - 1;
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, end)));
    state = state.apply(state.tr.setSelection(TextSelection.create(state.doc, 1 + text.length)));
  }
  return state;
};
const run = (state) => {
  let next = null;
  const handled = codeLanguageFromFirstLine(state, (tr) => {
    next = state.apply(tr);
  });
  return { handled, next };
};

test("``` 로 방금 만든 코드 블록에 ```js 를 치고 Enter: 언어가 되고 글은 비운다 (쓴 이름 그대로)", () => {
  for (const name of ["js", "python", "TypeScript", "mermaid", "c++"]) {
    const { handled, next } = run(freshState(name));
    assert.equal(handled, true, name);
    assert.equal(next.doc.firstChild.attrs.language, name);
    assert.equal(next.doc.firstChild.textContent, "");
  }
});

test("(검토 2) 이미 있던 코드 블록의 한 줄짜리 코드(node·python·go)는 언어로 바꾸지 않는다", () => {
  for (const name of ["node", "python", "go", "sh"]) assert.equal(run(codeState(name)).handled, false, name);
  // 방금 만든 블록이어도 커서가 블록을 떠났다 돌아오면 이미 쓴 코드다
  assert.equal(run(freshState("python", { moveAway: true })).handled, false);
});

test("언어 이름이 아니거나, 이미 언어가 있거나, 커서가 끝이 아니거나, 여러 낱말이면 평소 Enter", () => {
  assert.equal(run(freshState("let")).handled, false);
  assert.equal(run(freshState("js x")).handled, false);
  assert.equal(run(freshState("")).handled, false);
  const fresh = freshState("js");
  assert.equal(run(fresh.apply(fresh.tr.setSelection(TextSelection.create(fresh.doc, 2)))).handled, false);
  assert.equal(run(codeState("js", { language: "python" })).handled, false);
});

test("(검토 5) 새 편집 키는 editorShortcuts를 켠 편집기만: 취소선 Mod-Shift-x·코드 언어 Enter. 문단 Tab 받기(tabStop)는 따로", () => {
  const names = (options) => createEditorExtensions(options).map((extension) => extension.name);
  assert.ok(!names({}).includes("strikeShortcut"));
  assert.ok(!names({}).includes("codeLanguageEnter"));
  assert.ok(!names({ directives: true }).includes("strikeShortcut"));
  assert.ok(names({ editorShortcuts: true }).includes("strikeShortcut"));
  assert.ok(names({ editorShortcuts: true }).includes("codeLanguageEnter"));
  const tabStop = (options) => createEditorExtensions(options).find((extension) => extension.name === "blockIndent").options.tabStop;
  assert.equal(tabStop({}), false);
  assert.equal(tabStop({ directives: true }), true);
  assert.equal(tabStop({ directives: true, book: true }), false);
  assert.equal(tabStop({ tabStop: true }), true);
  assert.equal(tabStop({ tabStop: true, book: true }), true);
  assert.equal(tabStop({ directives: true, tabStop: false }), false);
});

test("오른쪽 클릭 메뉴: 글 칸은 편집 항목, 고른 글만 있으면 복사, 링크·표 위에서는 그 항목을 더한다", () => {
  const { contextMenuItems } = require("../desktop/main/contextMenu.cjs");
  const labels = (items) => items.map((item) => (item.type === "separator" ? "-" : item.label));
  const editable = { isEditable: true, editFlags: { canCut: true, canCopy: true, canPaste: true }, selectionText: "" };
  assert.deepEqual(labels(contextMenuItems(editable, null)), ["잘라내기", "복사", "붙여넣기", "서식 없이 붙여넣기", "-", "모두 선택"]);
  assert.deepEqual(labels(contextMenuItems({ isEditable: false, selectionText: "글" }, null)), ["복사", "모두 선택"]);
  assert.deepEqual(contextMenuItems({ isEditable: false, selectionText: "  " }, null), []);
  const withLink = contextMenuItems(editable, { link: "하위/문서.md", table: false, editable: true });
  assert.deepEqual(labels(withLink).slice(0, 4), ["링크 열기", "링크 주소 복사", "링크 지우기", "-"]);
  assert.equal(withLink[0].command, "context:link-open");
  // (검토 4) 편집기 안의 '서식 없이 붙여넣기'는 편집기가 기호 없는 글로 넣게 명령으로, 글 칸은 브라우저 role 그대로
  assert.equal(withLink.find((item) => item.label === "서식 없이 붙여넣기").command, "paste-plain");
  assert.equal(contextMenuItems(editable, null).find((item) => item.label === "서식 없이 붙여넣기").role, "pasteAndMatchStyle");
  assert.equal(withLink[1].copyText, "하위/문서.md");
  const inTable = contextMenuItems(editable, { link: null, table: true, editable: true });
  assert.deepEqual(labels(inTable).slice(-8), ["위에 행 넣기", "아래에 행 넣기", "왼쪽에 열 넣기", "오른쪽에 열 넣기", "-", "행 지우기", "열 지우기", "표 지우기"]);
  assert.ok(inTable.filter((item) => item.command?.startsWith("context:")).every((item) => /^context:(add|delete)/.test(item.command)));
  // 읽기만 하는 편집기: 링크는 열고 복사만, 표 항목은 없다
  const readOnly = contextMenuItems({ isEditable: false, selectionText: "" }, { link: "https://a.b", table: true, editable: false });
  assert.deepEqual(labels(readOnly), ["링크 열기", "링크 주소 복사"]);
});

test("노트 링크 주소: 지금 문서에서 고른 노트로 가는 상대 경로 (빈칸·괄호만 인코딩, 다른 드라이브는 null)", async () => {
  const { noteHref } = await import("../desktop/renderer/noteLinks.js");
  const win = (value) => value.replace(/\//g, String.fromCharCode(92));
  assert.equal(noteHref(win("C:/노트/목차.md"), win("C:/노트/회의/10월 (초안).md"), true), "회의/10월%20%28초안%29.md");
  assert.equal(noteHref(win("C:/노트/회의/10월.md"), win("C:/노트/목차.md"), true), "../목차.md");
  assert.equal(noteHref(win("c:/노트/a.md"), win("C:/노트/B/b.md"), true), "B/b.md");
  assert.equal(noteHref("/노트/깊은/곳/a.md", "/노트/b.md"), "../../b.md");
  assert.equal(noteHref(win("C:/a.md"), win("D:/b.md"), true), null);
});

test("빠르게 열기 찾기: 낱말 모두, 한글 초성·낱자, 파일 이름에 맞는 것이 먼저", async () => {
  const { filterDocuments } = await import("../desktop/renderer/noteLinks.js");
  const files = ["회의/10월.md", "회의록.md", "보관/회의 정리.md", "목차.md", "자료/회의실 사진.svg"].map((rel) => ({ rel, path: rel }));
  const rels = (query) => filterDocuments(files, query).map((file) => file.rel);
  assert.equal(rels("회의")[0], "회의록.md");
  assert.deepEqual(rels("ㅁㅊ"), ["목차.md"]);
  assert.deepEqual(rels("회의 10"), ["회의/10월.md"]);
  assert.deepEqual(rels("없는말"), []);
  assert.equal(rels("").length, files.length);
});
