// 다른 프로그램(AI 연결)이 파일을 고친 것을 들이기 (externalChanges.js): 무손실과 되돌리기
// 1) AI가 고친 뒤 그대로 저장하면 디스크 파일과 바이트가 같다
// 2) AI가 고친 것을 되돌리고 저장하면 AI가 고치기 전 파일과 바이트가 같다
// 3) 사람이 고쳐(저장해) 둔 뒤 AI가 다른 블록을 고쳐도 사람의 수정과 이력이 남는다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { closeHistory, history, undo, redo, undoDepth } from "@tiptap/pm/history";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToLoadedDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { createExternalHistory, externalChangeTransaction } from "../editor/lib/externalChanges.js";

const schema = getSchema(createEditorExtensions({}));
const manager = getMarkdownManager({});

/** ContentEditor처럼: 불러오고(대응표), 고치고, 다른 프로그램의 변경을 들이고, 저장할 마크다운을 쓴다 */
const openEditor = (markdown) => {
  const loaded = markdownToLoadedDoc(markdown, manager, schema);
  const history_ = createExternalHistory();
  const editor = {
    state: EditorState.create({ doc: schema.nodeFromJSON(loaded.doc), plugins: [history()] }),
    baseline: loaded.baseline,
    markdown,
  };
  editor.dispatch = (tr) => {
    editor.state = editor.state.apply(tr);
    // 되돌리기·다시 실행으로 들인 변경의 앞뒤 모양이 되면 그때의 대응표 (ContentEditor의 transaction 수신기)
    const baseline = history_.baselineAfter(tr);
    if (baseline) editor.baseline = baseline;
  };
  editor.serialize = () => (editor.markdown = editorDocToMarkdown(editor.state.doc.toJSON(), manager, editor.baseline));
  /** 들였으면 "undoable" | "layout", 못 들이면 false */
  editor.external = (next) => {
    const change = externalChangeTransaction(editor.state, next, editor.serialize(), manager, editor.baseline);
    if (!change) return false;
    const beforeDoc = editor.state.doc;
    if (change.undoable) {
      editor.dispatch(change.tr);
      // 다음 입력은 다른 되돌리기 단계로 (ContentEditor와 같다)
      editor.dispatch(closeHistory(editor.state.tr));
    }
    editor.baseline = rekeyBaseline(change.loaded.baseline, editor.state.doc.toJSON());
    if (change.undoable) history_.push({ beforeDoc, before: change.previous, afterDoc: editor.state.doc, after: editor.baseline });
    editor.markdown = next;
    return change.undoable ? "undoable" : "layout";
  };
  editor.typeAtEndOf = (text, blockText) => {
    let at = null;
    editor.state.doc.forEach((node, offset) => {
      if (at === null && node.textContent.includes(blockText)) at = offset + node.nodeSize - 1;
    });
    editor.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, at)).insertText(text));
  };
  editor.deleteBlock = (blockText) => {
    let range = null;
    editor.state.doc.forEach((node, offset) => {
      if (node.textContent === blockText) range = [offset, offset + node.nodeSize];
    });
    editor.dispatch(editor.state.tr.delete(range[0], range[1]));
  };
  editor.undo = () => undo(editor.state, editor.dispatch);
  editor.redo = () => redo(editor.state, editor.dispatch);
  return editor;
};

// 표기가 흔치 않은 원고: * 목록, 밑줄 제목, \ 없는 괄호, 표 칸 맞춤, CRLF 없음, 끝 줄바꿈 둘
const ORIGINAL = [
  "제목",
  "===",
  "",
  "첫 문단 (괄호) 입니다.",
  "",
  "* 사과",
  "* 배",
  "",
  "| 이름 | 값 |",
  "|:-----|---:|",
  "| 가   |  1 |",
  "",
  "둘째 문단입니다.",
  "",
  "끝 문단.",
  "",
  "",
].join("\n");

test("1) AI가 한 블록을 고치면 그 블록만 바뀌고, 그대로 저장하면 디스크와 바이트가 같다", () => {
  const editor = openEditor(ORIGINAL);
  assert.equal(editor.serialize(), ORIGINAL);
  const firstList = editor.state.doc.child(2);
  const byAi = ORIGINAL.replace("둘째 문단입니다.", "둘째 문단을 AI가 고쳤습니다.");
  assert.ok(editor.external(byAi));
  assert.equal(editor.serialize(), byAi);
  // 고치지 않은 블록은 같은 노드(바꿔 끼우지 않음)
  assert.equal(editor.state.doc.child(2), firstList);
  // 블록을 더하고 지우는 변경도
  const added = byAi.replace("끝 문단.", "새 문단 하나.\n\n- 새 목록\n\n끝 문단.").replace("* 배\n", "");
  assert.ok(editor.external(added));
  assert.equal(editor.serialize(), added);
});

test("2) AI가 고친 것을 Ctrl+Z로 되돌리고 저장하면 AI가 고치기 전 파일과 바이트가 같다 (다시 실행도)", () => {
  const editor = openEditor(ORIGINAL);
  const byAi = ORIGINAL.replace("* 배", "* 배\n* 감").replace("첫 문단 (괄호) 입니다.", "첫 문단 (괄호)을 AI가 고침.");
  assert.ok(editor.external(byAi));
  assert.equal(editor.serialize(), byAi);
  assert.ok(editor.undo());
  assert.equal(editor.serialize(), ORIGINAL);
  assert.ok(editor.redo());
  assert.equal(editor.serialize(), byAi);
});

test("3) 사람이 고쳐 저장한 뒤 AI가 다른 블록을 고쳐도 사람의 수정과 이력이 남고, 차례로 되돌릴 수 있다", () => {
  const editor = openEditor(ORIGINAL);
  editor.typeAtEndOf(" 사람이 덧붙임.", "끝 문단");
  const saved = editor.serialize();
  assert.equal(saved, ORIGINAL.replace("끝 문단.", "끝 문단. 사람이 덧붙임."));
  const depth = undoDepth(editor.state);
  const byAi = saved.replace("둘째 문단입니다.", "둘째 문단(AI).");
  assert.ok(editor.external(byAi));
  assert.equal(editor.serialize(), byAi);
  assert.ok(editor.serialize().includes("사람이 덧붙임."));
  assert.equal(undoDepth(editor.state), depth + 1);
  // 첫 Ctrl+Z: AI 변경만 되돌린다 (사람의 것은 남는다)
  assert.ok(editor.undo());
  assert.equal(editor.serialize(), saved);
  // 다음 Ctrl+Z: 사람의 변경 → 처음 파일 그대로
  assert.ok(editor.undo());
  assert.equal(editor.serialize(), ORIGINAL);
});

test("AI가 두 번 고친 뒤에도 한 단계씩 되돌리면 그때그때의 파일과 같다", () => {
  const editor = openEditor(ORIGINAL);
  const first = ORIGINAL.replace("끝 문단.", "끝 문단 1.");
  const second = first.replace("| 가   |  1 |", "| 가   |  1 |\n| 나   |  2 |");
  assert.ok(editor.external(first));
  assert.ok(editor.external(second));
  assert.equal(editor.serialize(), second);
  editor.undo();
  assert.equal(editor.serialize(), first);
  editor.undo();
  assert.equal(editor.serialize(), ORIGINAL);
});

test("지금 문서가 디스크와 다르면(고친 내용이 있는 것과 같다) 들이지 않는다", () => {
  const editor = openEditor(ORIGINAL);
  const change = externalChangeTransaction(editor.state, ORIGINAL.replace("배", "감"), "다른 내용\n", manager);
  assert.equal(change, null);
});

test("머리 정보·원문 블록(HTML)·CRLF가 든 문서도 같은 약속을 지킨다", () => {
  const source = "---\r\ntitle: 시험\r\n---\r\n\r\n<details><summary>열기</summary>\r\n\r\n안쪽\r\n\r\n</details>\r\n\r\n본문 문단.\r\n\r\n1) 하나\r\n2) 둘\r\n";
  const editor = openEditor(source);
  assert.equal(editor.serialize(), source);
  const byAi = source.replace("본문 문단.", "본문 문단을 AI가 고쳤다.");
  assert.ok(editor.external(byAi));
  assert.equal(editor.serialize(), byAi);
  editor.undo();
  assert.equal(editor.serialize(), source);
});

test("(검토 7) AI가 블록을 넣고 빈 줄을 늘린 뒤 사람이 그 블록만 손으로 지우면, 손대지 않은 빈 줄은 지금 파일의 표기 그대로", () => {
  const v0 = "A\n\nB\n\nC\n\nD\n";
  const editor = openEditor(v0);
  assert.equal(editor.external("A\n\nX\n\nB\n\nC\n\n\n\nD\n"), "undoable");
  editor.deleteBlock("X");
  assert.equal(editor.serialize(), "A\n\nB\n\nC\n\n\n\nD\n");
  // 되돌리기로 돌아가면(X를 되살림 → AI 변경 되돌림) 그때그때의 파일
  editor.undo();
  assert.equal(editor.serialize(), "A\n\nX\n\nB\n\nC\n\n\n\nD\n");
  editor.undo();
  assert.equal(editor.serialize(), v0);
});

test("(검토 6) AI가 빈 줄만 바꾸면 되돌릴 단계가 없다고 알리고, Ctrl+Z는 사람이 앞서 고친 것을 되돌린다", () => {
  const editor = openEditor("A\n\nB\n\nC\n\nD\n");
  editor.typeAtEndOf("!", "A");
  const saved = editor.serialize();
  const depth = undoDepth(editor.state);
  const byAi = saved.replace("C\n\nD", "C\n\n\nD");
  assert.equal(editor.external(byAi), "layout");
  assert.equal(undoDepth(editor.state), depth);
  assert.equal(editor.serialize(), byAi);
  // 사람의 '!'를 되돌린다. AI가 바꾼 빈 줄은 지금 파일의 표기 그대로
  editor.undo();
  assert.equal(editor.serialize(), "A\n\nB\n\nC\n\n\nD\n");
});

test("(재검토 N5) 같은 문서 모양이 이력에 두 번 나와도 되돌리기·다시 실행은 그때그때의 파일", () => {
  const v0 = "* a\n* b\n\nX 문단\n\n끝\n";
  const v1 = "* a\n* b\n\nY 문단\n\n끝\n";
  const v2 = "* a\n* b\n\n\n\nX 문단\n\n끝\n";
  const editor = openEditor(v0);
  assert.equal(editor.external(v1), "undoable");
  assert.equal(editor.external(v2), "undoable");
  editor.undo();
  assert.equal(editor.serialize(), v1);
  editor.undo();
  assert.equal(editor.serialize(), v0);
  editor.redo();
  assert.equal(editor.serialize(), v1);
  editor.redo();
  assert.equal(editor.serialize(), v2);
});

test("되돌린 뒤 사람이 다른 블록을 고치면 고친 블록만 바뀐다 (표기는 되돌린 때의 파일)", () => {
  const source = "* 하나\n* 둘\n\n문단.\n";
  const editor = openEditor(source);
  assert.equal(editor.external("- 하나\n- 둘\n- 셋\n\n문단.\n"), "undoable");
  editor.undo();
  assert.equal(editor.serialize(), source);
  editor.typeAtEndOf(" 더함", "문단.");
  assert.equal(editor.serialize(), "* 하나\n* 둘\n\n문단. 더함\n");
});
