// @ 멘션 (11/11 요청 "위룸에 @해서 멘션이 안 된다"): 쓰는 곳이 사람 목록을 주면 "@"가 사람 고르기를 열고,
// 고른 사람은 [@이름](#mention-번호) 링크로 남는다 (lib/mentions.js). 주지 않으면 "@"는 글자 그대로다.
import assert from "node:assert/strict";
import test from "node:test";
import { Editor } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { filterPeople, insertMention, mentionHref, mentionIdOf, mentionMenuKey, mentionQueryOf } from "../editor/lib/mentions.js";

const options = { book: false, directives: true };
const manager = getMarkdownManager(options);

const editorOf = (source, enabled = true) => {
  const real = new Editor({ element: null, extensions: createEditorExtensions({ ...options, undoRedo: false }), content: markdownToEditorDoc(source, manager).doc });
  real.storage.mentionTrigger.enabled = enabled;
  const view = {
    composing: false,
    state: EditorState.create({ doc: real.state.doc, plugins: real.extensionManager.plugins }),
    dispatch(tr) {
      this.state = this.state.apply(tr);
    },
  };
  Object.defineProperty(real, "view", { configurable: true, get: () => view });
  Object.defineProperty(real, "state", { configurable: true, get: () => view.state });
  const end = view.state.doc.content.size - 1;
  view.dispatch(view.state.tr.setSelection(TextSelection.create(view.state.doc, end)));
  const type = (text) => {
    for (const char of text) {
      const { from, to } = view.state.selection;
      const handled = view.state.plugins.some((plugin) => plugin.props.handleTextInput?.call(plugin, view, from, to, char));
      if (!handled) view.dispatch(view.state.tr.insertText(char, from, to));
    }
  };
  const menu = () => mentionMenuKey.getState(view.state);
  const save = () => editorDocToMarkdown(view.state.doc.toJSON(), manager).trim();
  return { view, type, menu, save, storage: real.storage.mentionTrigger };
};

const PEOPLE = [
  { id: 7, name: "Wade" },
  { id: 3, name: "김가람", keywords: ["팀장님"] },
  { id: 12, name: "Justin Yoo" },
  { id: 20, name: "황보람" },
];

test("검색어: 줄 처음·공백·괄호 뒤의 @만, 메일 주소 안의 @는 아니다", () => {
  assert.equal(mentionQueryOf("@"), "");
  assert.equal(mentionQueryOf("담당자 - @wa"), "wa");
  assert.equal(mentionQueryOf("(@양"), "양");
  assert.equal(mentionQueryOf("mail a@b"), null);
  assert.equal(mentionQueryOf("@Justin Yoo"), "Justin Yoo");
  assert.equal(mentionQueryOf("@가  나"), null);
});

test("사람 거르기: 앞부분·별명·낱자·초성·한영 바뀜", () => {
  const names = (q) => filterPeople(PEOPLE, q).map((person) => person.name);
  assert.deepEqual(names(""), ["Wade", "김가람", "Justin Yoo", "황보람"]);
  assert.deepEqual(names("wa"), ["Wade"]);
  assert.deepEqual(names("yoo"), ["Justin Yoo"]);
  assert.deepEqual(names("팀장"), ["김가람"]);
  assert.deepEqual(names("ㄱㄱㄹ"), ["김가람"]);
  assert.deepEqual(names("기"), ["김가람"]);
  assert.deepEqual(names("ghkd"), ["황보람"]);
  assert.deepEqual(names("없는사람"), []);
});

test("주소: #mention-번호를 오가고, 다른 주소는 멘션이 아니다", () => {
  assert.equal(mentionHref(7), "#mention-7");
  assert.equal(mentionIdOf("#mention-7"), "7");
  assert.equal(mentionIdOf("#mention-"), null);
  assert.equal(mentionIdOf("#제목"), null);
  assert.equal(mentionIdOf("https://a.b/#mention-7"), null);
});

test("@를 치면 메뉴가 열리고 이어 친 글자가 검색어, 공백 뒤 이어 쓰면 닫힌다", () => {
  const editor = editorOf("모집 담당자 - ");
  editor.type("@wa");
  assert.equal(editor.menu().active, true);
  assert.equal(editor.menu().query, "wa");
  editor.storage.hasMatch = (query) => filterPeople(PEOPLE, query).length > 0;
  editor.type(" 님에게");
  assert.equal(editor.menu().active, false);
});

test("사람 목록을 주지 않은 곳(enabled=false)에서는 @가 글자 그대로", () => {
  const editor = editorOf("가 ", false);
  editor.type("@wa");
  assert.equal(editor.menu().active, false);
  assert.equal(editor.save(), "가 @wa");
});

test("고르면 @검색어가 [@이름](#mention-번호)와 띄어쓰기로 바뀌고, 이어 친 글자는 링크가 아니다", () => {
  const editor = editorOf("모집 담당자 - ");
  editor.type("@wa");
  const { from, to } = editor.menu();
  editor.view.dispatch(insertMention(editor.view.state, { from, to }, PEOPLE[0]));
  assert.equal(editor.menu().active, false);
  editor.type("님 확인");
  assert.equal(editor.save(), "모집 담당자 - [@Wade](#mention-7) 님 확인");
  // 다시 열어도 같은 글
  const again = editorOf(editor.save());
  assert.equal(again.save(), "모집 담당자 - [@Wade](#mention-7) 님 확인");
});

test("넣은 멘션 뒤에서는 다시 열리지 않고, 코드 블록 안에서는 열리지 않는다", () => {
  const editor = editorOf("가 [@Wade](#mention-7)");
  editor.type(" ");
  assert.equal(editor.menu().active, false);
  const code = editorOf("```\nx \n```");
  code.type("@w");
  assert.equal(code.menu().active, false);
});
