// 여러 블록을 고른 채 Tab·Shift+Tab(blockIndent.js): 목록 항목은 함께 들여쓰고, 제목은 한 단계씩 내리고 올린다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { indentRows, indentTargets } from "../editor/lib/blockIndent.js";
import { BlockSelection, selectedRows, setBlockSelection } from "../editor/lib/blockSelection.js";
import { rowsOf } from "../editor/lib/blockMove.js";

const extensions = createEditorExtensions({});
const schema = getSchema(extensions);
const manager = getMarkdownManager({ book: false });
const blockSelectionPlugins = BlockSelection.config.addProseMirrorPlugins.call({});

const docOf = (source) => schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc);
const save = (doc) => editorDocToMarkdown(doc.toJSON(), manager).trim();
const posOf = (doc, text, end = false) => {
  let at = null;
  doc.descendants((node, pos) => {
    if (at === null && node.isText && node.text.includes(text)) at = pos + node.text.indexOf(text) + (end ? text.length : 0);
  });
  return at;
};

/** from 글자 앞부터 to 글자 끝까지 끌어 고른 상태 */
const dragged = (source, from, to) => {
  const doc = docOf(source);
  return EditorState.create({ doc, plugins: blockSelectionPlugins, selection: TextSelection.create(doc, posOf(doc, from), posOf(doc, to, true)) });
};

/** 글이 texts인 행들을 통째로 고른 상태 */
const picked = (source, texts) => {
  const doc = docOf(source);
  const state = EditorState.create({ doc, plugins: blockSelectionPlugins });
  const rows = rowsOf(doc)
    .filter((row) => texts.includes((row.node.firstChild?.isTextblock ? row.node.firstChild : row.node).textContent))
    .map((row) => row.pos);
  return state.apply(setBlockSelection(state.tr, rows));
};

const press = (state, outdent = false) => {
  const rows = indentTargets(state);
  assert.ok(rows, "여러 블록을 고른 것으로 본다");
  const tr = indentRows(state, rows, { outdent });
  return tr ? state.apply(tr) : state;
};

test("끌어 고른 목록 항목이 모두 한 칸 들어가고(첫 항목은 그대로), Shift+Tab으로 돌아온다", () => {
  const state = dragged("- 하나\n- 둘\n- 셋\n- 넷\n", "둘", "넷");
  const indented = press(state);
  assert.equal(save(indented.doc), "- 하나\n  - 둘\n  - 셋\n  - 넷");
  assert.equal(save(press(indented, true).doc), "- 하나\n- 둘\n- 셋\n- 넷");
  // 첫 항목부터 고르면 첫 항목은 들어갈 곳이 없어 그대로, 나머지는 첫 항목 아래로
  assert.equal(save(press(dragged("- 하나\n- 둘\n- 셋\n", "하나", "셋")).doc), "- 하나\n  - 둘\n  - 셋");
});

test("제목과 목록이 섞여 있어도 고른 제목은 한 단계씩 내려가고 항목은 모두 들어간다", () => {
  const source = "# 큰 제목\n\n# 둘째 장\n\n- 가\n- 나\n- 다\n\n## 작은 절\n\n문단\n";
  const state = dragged(source, "둘째", "문단");
  const indented = press(state);
  assert.equal(save(indented.doc), "# 큰 제목\n\n## 둘째 장\n\n- 가\n  - 나\n  - 다\n\n### 작은 절\n\n문단");
  const back = press(indented, true);
  assert.equal(save(back.doc), "# 큰 제목\n\n# 둘째 장\n\n- 가\n- 나\n- 다\n\n## 작은 절\n\n문단");
});

test("제목 단계는 서로의 차이를 지키고, 끝(# 또는 ######)에 닿으면 바꾸지 않는다", () => {
  const deepest = dragged("##### 가\n\n###### 나\n", "가", "나");
  assert.equal(save(press(deepest).doc), "##### 가\n\n###### 나");
  const top = dragged("# 가\n\n## 나\n", "가", "나");
  assert.equal(save(press(top, true).doc), "# 가\n\n## 나");
});

test("하위 항목이 있는 항목은 하위째 들어가고, Shift+Tab은 맨 바깥 항목을 문단으로 풀지 않는다", () => {
  const state = dragged("- 위\n- 가\n  - 가의 하위\n- 나\n", "가", "나");
  assert.equal(save(press(state).doc), "- 위\n  - 가\n    - 가의 하위\n  - 나");
  const outer = dragged("- 가\n- 나\n  - 나의 하위\n", "가", "하위");
  assert.equal(save(press(outer, true).doc), "- 가\n- 나\n- 나의 하위");
});

test("떨어진 두 목록의 항목도 각자 목록 안에서 들어간다", () => {
  const state = dragged("- 가\n- 나\n\n## 절\n\n1. 하나\n2. 둘\n", "나", "둘");
  assert.equal(save(press(state).doc), "- 가\n  - 나\n\n### 절\n\n1. 하나\n   1. 둘");
});

test("할 일 목록도 함께 들어간다", () => {
  const state = dragged("- [ ] 가\n- [ ] 나\n- [x] 다\n", "나", "다");
  assert.equal(save(press(state).doc), "- [ ] 가\n  - [ ] 나\n  - [x] 다");
});

test("통째로 고른 블록(핸들·여백 끌기)도 모두 들어가고, 고른 것이 그대로 남아 Tab을 이어 누를 수 있다", () => {
  const state = picked("# 장\n\n- 가\n- 나\n- 다\n", ["장", "나", "다"]);
  const once = press(state);
  assert.equal(save(once.doc), "## 장\n\n- 가\n  - 나\n  - 다");
  const rows = selectedRows(once);
  assert.deepEqual(
    rows.map((pos) => once.doc.nodeAt(pos).textContent),
    ["장", "나", "다"],
  );
  // 다시 누르면 '나'는 하위 목록의 첫 항목이라 그대로, '다'는 '나' 아래로
  const twice = press(once);
  assert.equal(save(twice.doc), "### 장\n\n- 가\n  - 나\n    - 다");
  // Shift+Tab: 고른 블록(장·나·다)이 줄마다 한 칸씩 바깥으로 ('다'는 '나'를 따라 나온다)
  assert.equal(save(press(twice, true).doc), "## 장\n\n- 가\n- 나\n  - 다");
});

test("블록 하나 안의 커서·선택과 다음 블록 맨 앞까지 고른 것은 평소 Tab으로 둔다", () => {
  const doc = docOf("- 가나\n- 다라\n");
  const inOne = EditorState.create({ doc, selection: TextSelection.create(doc, posOf(doc, "가"), posOf(doc, "나", true)) });
  assert.equal(indentTargets(inOne), null);
  const cursor = EditorState.create({ doc, selection: TextSelection.create(doc, posOf(doc, "다")) });
  assert.equal(indentTargets(cursor), null);
  // "가나" 줄 끝에서 "다라" 줄 맨 앞까지 → 한 블록
  const edge = EditorState.create({ doc, selection: TextSelection.create(doc, posOf(doc, "가"), posOf(doc, "다")) });
  assert.equal(indentTargets(edge), null);
});

test("문단만 고르면 바뀌는 것이 없다 (Tab은 받아서 초점이 편집기 밖으로 나가지 않게 한다)", () => {
  const state = dragged("가\n\n나\n", "가", "나");
  assert.ok(indentTargets(state));
  assert.equal(indentRows(state, indentTargets(state)), null);
});
