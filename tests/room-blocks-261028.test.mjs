// 10/28 위룸 블록 점검 후속: 표·통째 블록 경계 Backspace·Delete, 블록 바꾸기, 표 칸 안 블록 막기, 함께 쓰기 중 위치 따라가기,
// 마크다운 붙여넣기(물결·줄바꿈·목록 열기), 고른 항목 복사, 목록 전체 옮기기, 슬래시 메뉴에서 못 넣는 블록 숨기기, Tab 머물기
import assert from "node:assert/strict";
import test from "node:test";
import { Editor, getSchema } from "@tiptap/core";
import { EditorState, NodeSelection, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { boundaryKeyTransaction } from "../editor/lib/blockKeys.js";
import { BLOCK_ITEMS, blockItemsFor, firstTextblockRange, turnBlockInto, usableBlockItems } from "../editor/lib/blockCatalog.js";
import { CellBlockGuard, flattenCellBlock } from "../editor/lib/tableCellGuard.js";
import { isRemoteChange, mapNodeThroughEvent, mapThroughChange } from "../editor/lib/remoteChanges.js";
import { clipboardText, escapeLoneTildes, markdownSlice } from "../editor/lib/markdownClipboard.js";
import { BlockSelection, moveRows, sliceOfRows } from "../editor/lib/blockSelection.js";
import { dropCandidates, rowsOf } from "../editor/lib/blockMove.js";
import { BlockIndent } from "../editor/lib/blockIndent.js";

// 위룸과 같은 설정
const extensions = createEditorExtensions({ undoRedo: false, directives: true });
const schema = getSchema(extensions);
const manager = getMarkdownManager({ book: false, directives: true });
const docOf = (source) => schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc);
const save = (doc) => editorDocToMarkdown(doc.toJSON(), manager).trim();
/** marker 글자 앞(atEnd면 뒤) 위치 */
const textPos = (doc, marker, atEnd = false) => {
  let at = null;
  doc.descendants((node, pos) => {
    if (at === null && node.isText && node.text.includes(marker)) at = pos + node.text.indexOf(marker) + (atEnd ? marker.length : 0);
  });
  if (at === null) throw new Error(`no text ${marker}`);
  return at;
};
const cursorState = (source, marker, atEnd = false, plugins = []) => {
  const doc = docOf(source);
  return EditorState.create({ doc, selection: TextSelection.create(doc, textPos(doc, marker, atEnd)), plugins });
};
const cellText = (doc, marker) => {
  const $pos = doc.resolve(textPos(doc, marker));
  return $pos.parent.textContent;
};
const TABLE = "| 항목 | 금액 |\n|---|---|\n| 강사비 | 40000 |\n";

// 1. 표·통째 블록과 맞닿은 Backspace·Delete ---------------------------------------------------------------------------

test("표 바로 아래 줄 맨 앞 Backspace는 표의 마지막 칸 끝으로 커서만 옮긴다 (칸을 모두 고르지 않는다)", () => {
  const state = cursorState(`${TABLE}\n가\n`, "가");
  const tr = boundaryKeyTransaction(state, -1);
  assert.ok(tr);
  assert.ok(tr.selection instanceof TextSelection && tr.selection.empty);
  assert.equal(tr.selection.$from.parent.textContent, "40000");
  assert.equal(tr.selection.$from.parentOffset, 5);
  assert.equal(tr.docChanged, false);
});

test("표 바로 위 줄 끝 Delete는 표의 첫 칸 앞으로 커서만 옮긴다", () => {
  const state = cursorState(`가\n\n${TABLE}`, "가", true);
  const tr = boundaryKeyTransaction(state, 1);
  assert.ok(tr);
  assert.equal(tr.selection.$from.parent.textContent, "항목");
  assert.equal(tr.selection.$from.parentOffset, 0);
  assert.equal(tr.docChanged, false);
});

test("빈 줄·줄 가운데·목록 항목의 Backspace는 평소대로 둔다", () => {
  const empty = docOf(`${TABLE}\n가\n`);
  let last = null;
  empty.forEach((node, offset) => {
    if (node.type.name === "paragraph") last = offset;
  });
  const emptyDoc = empty.replace(last + 1, last + 1 + empty.child(empty.childCount - 1).content.size, empty.slice(0, 0));
  assert.equal(boundaryKeyTransaction(EditorState.create({ doc: emptyDoc, selection: TextSelection.create(emptyDoc, last + 1) }), -1), null);
  assert.equal(boundaryKeyTransaction(cursorState(`${TABLE}\n가나\n`, "나"), -1), null);
  // 표 뒤 목록 첫 항목 맨 앞: 항목 풀기(기본)에 맡긴다
  assert.equal(boundaryKeyTransaction(cursorState(`${TABLE}\n- 가\n`, "가"), -1), null);
});

test("원문 블록·그림 바로 아래 줄 맨 앞 Backspace는 그 블록을 먼저 고른다 (바로 지우지 않는다)", () => {
  for (const before of ["<div>원문</div>", "![그림](a.png)"]) {
    const state = cursorState(`${before}\n\n가\n`, "가");
    const tr = boundaryKeyTransaction(state, -1);
    assert.ok(tr, before);
    assert.ok(tr.selection instanceof NodeSelection, before);
    assert.equal(tr.selection.from, 0);
    assert.equal(tr.docChanged, false);
  }
  const state = cursorState("가\n\n![그림](a.png)\n", "가", true);
  const tr = boundaryKeyTransaction(state, 1);
  assert.ok(tr.selection instanceof NodeSelection);
  assert.equal(tr.selection.node.type.name, "image");
});

// 2. 블록 메뉴 '블록 바꾸기' -------------------------------------------------------------------------------------------

const headless = (source) => new Editor({ element: null, extensions, content: markdownToEditorDoc(source, manager).doc });
/** 핸들이 다는 블록 위치 (목록이면 항목, 아니면 상자 바로 아래 블록) */
const blockPosOf = (doc, marker) => {
  const $pos = doc.resolve(textPos(doc, marker));
  for (let depth = $pos.depth; depth >= 1; depth -= 1) {
    if (["listItem", "taskItem"].includes($pos.node(depth).type.name)) return $pos.before(depth);
    if (["doc", "blockquote", "directiveContainer"].includes($pos.node(depth - 1).type.name)) return $pos.before(depth);
  }
  return null;
};
const item = (key) => BLOCK_ITEMS.find((entry) => entry.key === key);
const turn = (source, marker, key) => {
  const editor = headless(source);
  const result = turnBlockInto(editor, blockPosOf(editor.state.doc, marker), item(key));
  const markdown = save(editor.state.doc);
  editor.destroy();
  return { result, markdown };
};

test("블록 바꾸기는 블록 첫 글 줄만 고른다 (목록 항목은 하위 항목을 빼고)", () => {
  const doc = docOf("- 가\n  - 나\n- 다\n");
  const range = firstTextblockRange(doc, blockPosOf(doc, "가"));
  assert.equal(doc.textBetween(range.from, range.to), "가");
});

test("가운데 목록 항목을 제목으로 바꾸면 그 항목만 제목이 된다", () => {
  assert.deepEqual(turn("- 가\n- 나\n- 다\n", "나", "heading2"), { result: true, markdown: "- 가\n\n## 나\n\n- 다" });
});

test("번호 목록 가운데 항목을 할 일로 바꾸면 그 항목만 바뀐다", () => {
  const { markdown } = turn("1. 가\n2. 나\n3. 다\n", "나", "taskList");
  assert.match(markdown, /^1\. 가\n\n- \[ \] 나\n\n\d+\. 다$/);
});

test("중첩 할 일을 번호 목록으로 바꿔도 빈 항목이 생기지 않는다", () => {
  const { markdown } = turn("- [ ] 가\n  - [ ] 나\n", "나", "orderedList");
  assert.ok(!/^\s*(?:-|\d+\.)\s*$/m.test(markdown), markdown);
  assert.match(markdown, /가/);
  assert.match(markdown, /나/);
});

test("Tab으로 들여쓴 하위 항목을 다른 목록으로 바꾸면 그 자리·그 들여쓰기에서 그 항목만 바뀐다 (11/18 위룸)", () => {
  // 전에는 꺼내기를 두 번 하다 "Gap is not a flat range"를 던져 문서가 그대로였다
  assert.deepEqual(turn("- 가\n  - 나\n  - 다\n  - 마\n- 라\n", "다", "orderedList"), { result: true, markdown: "- 가\n  - 나\n  1. 다\n  - 마\n- 라" });
  assert.deepEqual(turn("- 가\n\t- 나\n\t- 다\n", "다", "taskList"), { result: true, markdown: "- 가\n  - 나\n  * [ ] 다" });
  // 하위 항목은 따라간다
  assert.equal(turn("- 가\n  - 나\n    - 하위\n  - 다\n", "나", "orderedList").markdown, "- 가\n  1. 나\n     - 하위\n  - 다");
  // 바로 앞이 같은 종류 목록이면 이어 붙는다 (떼어 두면 다시 열 때 모양이 바뀐다)
  assert.equal(turn("- 가\n  1. 나\n  - 다\n", "다", "orderedList").markdown, "- 가\n  1. 나\n  2. 다");
  // 이미 그 목록이면 그대로
  assert.equal(turn("1. 가\n2. 나\n", "나", "orderedList").result, false);
  // 섞인 할 일 목록의 보통 항목을 체크 목록으로: 체크 상자만 단다
  assert.equal(turn("- [ ] 가\n- 나\n- [x] 다\n", "나", "taskList").markdown, "- [ ] 가\n- [ ] 나\n- [x] 다");
});

test("목록 아닌 블록으로 바꾸면 하위 항목도 목록 밖으로 꺼낸다 (꺼내기 두 번)", () => {
  assert.deepEqual(turn("- 가\n\t- 나\n", "나", "heading2"), { result: true, markdown: "- 가\n\n## 나" });
  assert.equal(turn("- 가\n  - 나\n    - 다\n", "다", "paragraph").markdown, "- 가\n  - 나\n\n다");
});

test("목록 종류를 바꾼 문서는 저장했다 다시 열어도 같은 모양이다", () => {
  const shape = (node) => (node.isText ? node.text : `${node.type.name}(${node.content.content.map(shape).join(",")})`);
  for (const [source, marker, key] of [
    ["- 가\n  - 나\n  - 다\n  - 마\n- 라\n", "다", "orderedList"],
    ["- 가\n  - 나\n  - 다\n", "나", "taskList"],
    ["- 가\n  - 나\n    - 하위\n  - 다\n", "나", "orderedList"],
    ["1. 가\n2. 나\n3. 다\n", "나", "bulletList"],
  ]) {
    const editor = headless(source);
    turnBlockInto(editor, blockPosOf(editor.state.doc, marker), item(key));
    assert.equal(shape(docOf(`${save(editor.state.doc)}\n`)), shape(editor.state.doc), source);
    editor.destroy();
  }
});

test("하위 항목이 있는 항목을 제목으로 바꾸면 오류 없이 제목이 되고 하위 항목은 목록으로 남는다", () => {
  const { result, markdown } = turn("- 가\n  - 나\n  - 다\n- 라\n", "가", "heading2");
  assert.equal(result, true);
  assert.match(markdown, /^## 가\n\n[-*] 나\n[-*] 다\n\n[-*] 라$/);
});

test("콜아웃·인용 안 블록을 바꿔도 상자 밖으로 나가지 않는다", () => {
  assert.equal(turn(":::div{.callout}\n가\n\n나\n:::\n", "나", "heading2").markdown, ":::div{.callout}\n가\n\n## 나\n:::");
  assert.equal(turn("> 가\n>\n> 나\n", "나", "codeBlock").markdown, "> 가\n>\n> ```\n> 나\n> ```");
});

// 3. 표 칸 안에는 글 줄·그림만 -----------------------------------------------------------------------------------------

const guardPlugins = CellBlockGuard.config.addProseMirrorPlugins.call({});
const CELL_TABLE = "| 항목 | 내용 |\n|---|---|\n| 가 | 나 |\n";

test("표 칸 안에서 자동 서식(입력 규칙)이 목록을 만들면 막는다", () => {
  const state = cursorState(CELL_TABLE, "나", true, guardPlugins);
  const at = state.selection.from;
  const $at = state.doc.resolve(at);
  const range = $at.blockRange();
  const tr = state.tr.wrap(range, [{ type: schema.nodes.bulletList }, { type: schema.nodes.listItem }]).setMeta("inputRule", true);
  const { state: next } = state.applyTransaction(tr);
  assert.equal(next.doc.eq(state.doc), true);
  // 입력 규칙이 아닌 거래(인라인)는 그대로
  const plain = state.tr.insertText("x", at).setMeta("inputRule", true);
  assert.equal(cellText(state.applyTransaction(plain).state.doc, "나"), "나x");
});

test("표 칸 안에 목록을 붙여 넣으면 줄마다 문단으로 펴지고 저장하면 <br> 줄이 된다", () => {
  const state = cursorState(CELL_TABLE, "나", true, guardPlugins);
  const slice = markdownSlice(schema, "- 하나\n- 둘\n\n## 제목", manager);
  const { state: next } = state.applyTransaction(state.tr.replaceSelection(slice));
  next.doc.descendants((node) => {
    if (!["tableCell", "tableHeader"].includes(node.type.name)) return true;
    node.forEach((child) => assert.ok(["paragraph", "image"].includes(child.type.name), child.type.name));
    return false;
  });
  assert.match(save(next.doc), /\| 나<br>- 하나<br>- 둘<br>제목 \|$/);
});

test("다른 사람이 보낸 변경(함께 쓰기)은 칸 안 블록을 펴지 않는다 (고친 사람 쪽에서 한 번만)", () => {
  const state = cursorState(CELL_TABLE, "나", true, guardPlugins);
  const slice = markdownSlice(schema, "- 하나\n- 둘", manager);
  const tr = state.tr.replaceSelection(slice).setMeta("y-sync$", { isChangeOrigin: true });
  const { state: next } = state.applyTransaction(tr);
  let list = false;
  next.doc.descendants((node) => {
    if (node.type.name === "bulletList") list = true;
  });
  assert.ok(list);
});

test("칸 블록 펴기: 번호 목록은 번호를, 코드는 줄을, 할 일은 [ ]를 남긴다", () => {
  const lines = (source) =>
    flattenCellBlock(schema, docOf(source).firstChild).map((node) => `${node.type.name}:${node.textContent}`);
  assert.deepEqual(lines("3. 셋\n4. 넷\n"), ["paragraph:3. 셋", "paragraph:4. 넷"]);
  assert.deepEqual(lines("```\na\nb\n```\n"), ["paragraph:a", "paragraph:b"]);
  assert.deepEqual(lines("- [ ] 할 일\n- [x] 끝\n"), ["paragraph:[ ] 할 일", "paragraph:[x] 끝"]);
  assert.deepEqual(lines("---\n"), []);
});

// 14·3. 슬래시 메뉴: 이 자리에 못 넣는 블록은 숨긴다 ----------------------------------------------------------------------

const roomItems = blockItemsFor({ isBook: false, site: true, pages: true, linkPages: true, files: true, htmlPages: true, calendar: true, cover: true, ai: true, content: true });
const slashUsable = (source) => {
  const editor = headless(source);
  const from = textPos(editor.state.doc, "/x");
  editor.commands.setTextSelection(from + 2);
  const keys = usableBlockItems(editor, roomItems, { from, to: from + 2 }).map((entry) => entry.key);
  editor.destroy();
  return keys;
};

test("보통 문단에서는 슬래시 메뉴의 블록이 모두 보인다", () => {
  assert.deepEqual(slashUsable("가\n\n/x\n"), roomItems.map((entry) => entry.key));
});

test("목록 항목 첫 줄에서는 넣을 수 없는 인용·콜아웃·제목을 숨긴다", () => {
  const keys = slashUsable("- 가\n- /x\n");
  for (const hidden of ["blockquote", "callout", "heading1", "codeBlock"]) assert.ok(!keys.includes(hidden), hidden);
  for (const shown of ["paragraph", "divider", "image", "table"]) assert.ok(keys.includes(shown), shown);
});

test("표 칸 안에서는 칸에 들어갈 수 있는 것(그림·링크·파일)만 보인다", () => {
  assert.deepEqual(slashUsable("| a | b |\n|---|---|\n| /x | c |\n").sort(), ["file", "image", "pageLink"]);
});

// 4. 함께 쓰기: 남의 변경 뒤 기억한 위치 ---------------------------------------------------------------------------------

/** y-tiptap처럼 바뀐 최상위 블록 범위를 통째로 바꿔 끼우는 남의 변경 */
const remoteReplace = (state, nextDoc) => {
  const start = state.doc.content.findDiffStart(nextDoc.content);
  const { a, b } = state.doc.content.findDiffEnd(nextDoc.content);
  // 최상위 블록 경계로 넓힌다
  const $start = state.doc.resolve(start);
  const from = $start.depth ? $start.before(1) : start;
  const $end = state.doc.resolve(a);
  const to = $end.depth ? $end.after(1) : a;
  const bTo = to + (b - a);
  const tr = state.tr.replace(from, to, nextDoc.slice(from, bTo));
  return tr.setMeta("y-sync$", { isChangeOrigin: true });
};

test("남이 같은 목록의 다른 항목에 글자를 쳐도 기억한 항목 위치를 따라간다", () => {
  const state = EditorState.create({ doc: docOf("- 가\n- 나\n- 다\n") });
  const target = blockPosOf(state.doc, "다");
  const nextDoc = docOf("- 가 더함\n- 나\n- 다\n");
  const tr = remoteReplace(state, nextDoc);
  assert.ok(isRemoteChange(tr));
  // 통째로 바꿔 끼워서 mapping만으로는 지워진 것으로 나온다
  assert.equal(tr.mapping.mapResult(target, 1).deleted, true);
  const mapped = mapThroughChange(tr, target);
  assert.equal(tr.doc.nodeAt(mapped).textContent, "다");
  assert.equal(mapNodeThroughEvent({ transaction: tr, appendedTransactions: [] }, target), mapped);
});

test("기억한 블록이 지워지면 null (내 거래든 남의 거래든)", () => {
  const state = EditorState.create({ doc: docOf("가\n\n나\n\n다\n") });
  const target = blockPosOf(state.doc, "나");
  const node = state.doc.nodeAt(target);
  const local = state.tr.delete(target, target + node.nodeSize);
  assert.equal(mapNodeThroughEvent({ transaction: local }, target), null);
  const remote = remoteReplace(state, docOf("가\n\n다\n"));
  assert.equal(mapNodeThroughEvent({ transaction: remote }, target), null);
});

test("내 거래의 위치는 mapping 그대로 따라간다", () => {
  const state = EditorState.create({ doc: docOf("가\n\n나\n") });
  const target = blockPosOf(state.doc, "나");
  const tr = state.tr.insertText("앞", 1);
  assert.equal(isRemoteChange(tr), false);
  assert.equal(mapThroughChange(tr, target), target + 1);
});

// 5·8·9. 마크다운 붙여넣기 -----------------------------------------------------------------------------------------------

/** source의 marker 글자 끝에 붙여넣은 뒤 저장한 마크다운 */
const pasteAfter = (source, marker, pasted) => {
  const state = cursorState(source, marker, true);
  return save(state.tr.replaceSelection(markdownSlice(schema, pasted, manager)).doc);
};

test("코드 밖 홑 물결(~)은 글자로 막고 취소선·코드·주소의 물결은 그대로 둔다", () => {
  assert.equal(escapeLoneTildes("- 1~5시, 4만~6만"), "- 1\\~5시, 4만\\~6만");
  assert.equal(escapeLoneTildes("~~취소~~ `a~b` https://x.com/~me [링크](https://x.com/~me)"), "~~취소~~ `a~b` https://x.com/~me [링크](https://x.com/~me)");
  // 취소선을 이루지 않는 홑 물결은 손대지 않는다 (10/28 검토: 줄 규칙은 코드·HTML·수식 안까지 바꿨다)
  assert.equal(escapeLoneTildes("```\na~b\n```\n~"), "```\na~b\n```\n~");
  assert.equal(escapeLoneTildes("```\n~a~\n```\n~b~"), "```\n~a~\n```\n\\~b\\~");
});

test("시간·금액 범위(1~5시, 4만~6만)를 붙여 넣어도 취소선이 되지 않고 물결이 남는다", () => {
  const slice = markdownSlice(schema, "- 시간: 1~5시, 예산 4만~6만", manager);
  let text = "";
  let struck = false;
  slice.content.descendants((node) => {
    if (node.isText) text += node.text;
    if (node.marks.some((mark) => mark.type.name === "strike")) struck = true;
  });
  assert.equal(struck, false);
  assert.equal(text, "시간: 1~5시, 예산 4만~6만");
  // 취소선 문법은 그대로
  const strike = markdownSlice(schema, "- ~~취소~~", manager);
  let hasStrike = false;
  strike.content.descendants((node) => {
    if (node.marks.some((mark) => mark.type.name === "strike")) hasStrike = true;
  });
  assert.ok(hasStrike);
});

test("붙여 넣은 문단 안 홑 줄바꿈은 줄바꿈으로 남는다 (채팅 줄이 한 줄로 이어지지 않는다)", () => {
  // 위룸 붙여넣기 (ContentEditor가 markdownPasteOptions로 켠다)
  const slice = markdownSlice(schema, "[홍길동] 내일 2시\n[김철수] 장소 2층\n\n- 준비물", manager, { lineBreaks: true });
  const first = slice.content.firstChild;
  assert.equal(first.type.name, "paragraph");
  assert.ok(first.content.content.some((node) => node.type.name === "hardBreak"));
  assert.ok(!first.textContent.includes("\n"));
});

test("글이 있는 줄 끝에 번호 목록을 붙이면 목록이 새 블록으로 들어간다 (첫 항목이 그 줄에 붙지 않는다)", () => {
  assert.equal(pasteAfter("앞 글\n", "앞 글", "1. 첫째\n2. 둘째"), "앞 글\n\n1. 첫째\n2. 둘째");
  assert.equal(pasteAfter("앞 글\n", "앞 글", "## 제목\n\n본문"), "앞 글\n\n## 제목\n\n본문");
  // 문단으로 시작·끝나는 글은 여전히 그 줄에 이어진다
  assert.equal(pasteAfter("앞 \n", "앞 ", "**굵게** 글"), "앞 **굵게** 글");
});

// 12. 고른 목록 항목 복사 -------------------------------------------------------------------------------------------------

const selectionPlugins = BlockSelection.config.addProseMirrorPlugins.call({});
const rowOf = (state, marker) => rowsOf(state.doc).find((row) => row.node.textContent.startsWith(marker)).pos;

test("고른 번호 목록 항목을 복사하면 글자 판에 번호가 남는다 (고른 첫 항목 번호부터)", () => {
  const state = EditorState.create({ doc: docOf("1. 가\n2. 나\n3. 다\n"), plugins: selectionPlugins });
  const slice = sliceOfRows(state.doc, [rowOf(state, "나"), rowOf(state, "다")]);
  assert.equal(clipboardText(schema, slice, manager), "2. 나\n3. 다");
});

test("목록 없이 항목만 든 조각도 목록 기호를 붙인다", () => {
  const doc = docOf("- [ ] 가\n- [x] 나\n");
  const list = doc.firstChild;
  const slice = doc.slice(1, 1 + list.content.size);
  assert.equal(clipboardText(schema, slice, manager), "- [ ] 가\n- [x] 나");
});

// 13. 목록 전체를 골라 바로 아래 '바깥'에 놓기 -----------------------------------------------------------------------------

test("목록 전체를 골라 목록 바로 아래 '바깥'에 놓으면 문단으로 풀린다", () => {
  const state = EditorState.create({ doc: docOf("- 가\n- 나\n\n문단\n"), plugins: selectionPlugins });
  const rows = [rowOf(state, "가"), rowOf(state, "나")];
  const outside = dropCandidates(state.doc, { above: rows[1], below: rowOf(state, "문단") }, rows[0]).find((candidate) => candidate.kind === "outside");
  const tr = moveRows(state, rows, outside);
  assert.ok(tr);
  assert.equal(save(state.apply(tr).doc), "가\n\n나\n\n문단");
});

// 11. 들여쓸 것이 없을 때 Tab ---------------------------------------------------------------------------------------------

test("다른 처리가 받지 않은 Tab·Shift+Tab은 가장 늦게 받아 초점이 편집기 밖으로 나가지 않는다", () => {
  // 위룸(tabStop)에서만. 다른 편집기는 room-review-261028.test.mjs
  const [stop] = BlockIndent.config.addExtensions.call({ options: { tabStop: true } });
  assert.equal(stop.config.priority, 1);
  const keys = stop.config.addKeyboardShortcuts.call({ editor: { isEditable: true } });
  assert.equal(keys.Tab(), true);
  assert.equal(keys["Shift-Tab"](), true);
  const readOnly = stop.config.addKeyboardShortcuts.call({ editor: { isEditable: false } });
  assert.equal(readOnly.Tab(), false);
});
