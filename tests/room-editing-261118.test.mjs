// 11/18 위룸 요청: 칸 경계 두 번 눌러 글 폭에 맞추기(엑셀처럼), 빈 제목의 '제목 1'을 커서가 떠나도 남기기,
// Alt를 누른 채 블록을 끌면 복제(디자인 도구처럼). 셋 다 위룸(siteBlocks)에서만 켜진다.
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { fitColumnWidths } from "../editor/lib/tableWidths.js";
import { dropCandidates, moveBlock, rowsOf } from "../editor/lib/blockMove.js";
import { moveRows } from "../editor/lib/blockSelection.js";

const roomExtensions = createEditorExtensions({ undoRedo: false, directives: true });
const schema = getSchema(roomExtensions);
const manager = getMarkdownManager({ book: false, directives: true });
const docOf = (source) => schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc);
const save = (doc) => editorDocToMarkdown(doc.toJSON(), manager).trim();
const rowPos = (doc, text) => rowsOf(doc).find((row) => row.node.textContent.startsWith(text))?.pos;
const sum = (widths) => Math.round(widths.reduce((a, b) => a + b, 0) * 10) / 10;

// 1. 칸 너비 글 폭 맞춤 ---------------------------------------------------------------------------------------------

test("칸을 글 폭에 맞추면 그 칸만 바뀌고 표 너비가 따라 바뀐다 (엑셀처럼)", () => {
  assert.deepEqual(fitColumnWidths([25, 25, 25, 25], 0, 12.34), [12.3, 25, 25, 25]);
  assert.deepEqual(fitColumnWidths([30, 30, 20], 2, 35), [30, 30, 35]);
});

test("본문 폭을 넘치면 다른 칸을 같은 비율로 줄이고, 칸마다 최소 폭은 남긴다", () => {
  const widths = fitColumnWidths([50, 30, 20], 2, 60);
  assert.equal(widths[2], 60);
  assert.ok(sum(widths) <= 100, String(widths));
  assert.ok(Math.abs(widths[0] / widths[1] - 50 / 30) < 0.05, String(widths));
  // 아주 긴 글: 다른 칸은 최소 폭(5%)까지만 줄고 맞춘 칸은 그 나머지
  const long = fitColumnWidths([40, 30, 30], 0, 400);
  assert.deepEqual(long.slice(1), [5, 5]);
  assert.equal(long[0], 90);
  // 아주 짧은 글(빈 칸): 최소 폭
  assert.equal(fitColumnWidths([40, 30, 30], 1, 0.4)[1], 5);
});

// 2. 빈 제목 안내 ---------------------------------------------------------------------------------------------------

// 헤드리스 편집기는 화면에 붙기 전이라 플러그인 장식을 볼 수 없다. 설정과 문구 함수를 직접 본다 (화면 표시는 editor:smoke·놀이터 위룸 모드)
const placeholderOf = (extensions) => extensions.find((extension) => extension.name === "placeholder").options;
const heading = (level) => schema.nodes.heading.create({ level });
const paragraph = () => schema.nodes.paragraph.create();

test("위룸: 빈 제목의 '제목 1'은 커서가 다른 줄에 있어도 남고, 슬래시 안내는 커서 줄에만", () => {
  const options = placeholderOf(roomExtensions);
  assert.equal(options.showOnlyCurrent, false);
  const editor = { isEmpty: false };
  assert.equal(options.placeholder({ editor, node: heading(1), hasAnchor: false }), "제목 1");
  assert.equal(options.placeholder({ editor, node: heading(2), hasAnchor: false }), "제목 2");
  assert.equal(options.placeholder({ editor, node: paragraph(), hasAnchor: false }), "");
  assert.equal(options.placeholder({ editor, node: paragraph(), hasAnchor: true }), "\"/\"를 눌러 블록 넣기");
  // 빈 문서 안내는 커서와 상관없이
  assert.notEqual(options.placeholder({ editor: { isEmpty: true }, node: paragraph(), hasAnchor: false }), "");
});

test("위룸 밖(블로그·게시판·교재·wenote): 빈 제목 안내는 전처럼 커서 줄에만", () => {
  assert.equal(placeholderOf(createEditorExtensions({ undoRedo: false })).showOnlyCurrent, true);
  assert.equal(placeholderOf(createEditorExtensions({ undoRedo: false, directives: true, book: true })).showOnlyCurrent, true);
});

// 3. Alt+끌기 복제 ------------------------------------------------------------------------------------------------

const dropAfter = (doc, text) => {
  const pos = rowPos(doc, text);
  const below = rowsOf(doc).find((row) => row.pos > pos && doc.resolve(row.pos).depth <= doc.resolve(pos).depth)?.pos ?? null;
  return { above: pos, below };
};

test("한 블록을 Alt로 끌어 놓으면 원래 블록은 그대로, 놓은 자리에 복제본", () => {
  const doc = docOf("가\n\n나\n\n다\n");
  const state = EditorState.create({ doc });
  const source = rowPos(doc, "가");
  const candidate = dropCandidates(doc, dropAfter(doc, "다"), source)[0];
  assert.equal(save(moveBlock(state, source, candidate).doc), "나\n\n다\n\n가");
  assert.equal(save(moveBlock(state, source, candidate, { copy: true }).doc), "가\n\n나\n\n다\n\n가");
});

test("제자리(바로 아래)에 Alt로 놓아도 복제된다 (옮기기는 그대로)", () => {
  const doc = docOf("가\n\n나\n");
  const state = EditorState.create({ doc });
  const source = rowPos(doc, "가");
  const candidate = dropCandidates(doc, dropAfter(doc, "가"), source).find((option) => option.noop) ?? { ...dropCandidates(doc, dropAfter(doc, "가"), source)[0], noop: true };
  assert.equal(moveBlock(state, source, candidate), null);
  assert.equal(save(moveBlock(state, source, candidate, { copy: true }).doc), "가\n\n가\n\n나");
});

test("목록 항목을 Alt로 끌면 하위 항목까지 복제되고, 복제본에는 메모가 따라가지 않으며 새 객체다", () => {
  const doc = docOf("- 가\n  - 가의 하위\n- 나\n");
  const state = EditorState.create({ doc });
  const source = rowPos(doc, "가");
  const candidate = dropCandidates(doc, dropAfter(doc, "나"), source).find((option) => option.kind === "sibling");
  const tr = moveBlock(state, source, candidate, { copy: true });
  assert.equal(save(tr.doc), "- 가\n  - 가의 하위\n- 나\n- 가\n  - 가의 하위");
  const list = tr.doc.firstChild;
  assert.notEqual(list.child(2), list.child(0));
  assert.ok(list.child(2).eq(list.child(0)));
});

test("고른 블록 여럿을 Alt로 끌면 모두 복제된다", () => {
  const doc = docOf("가\n\n나\n\n다\n");
  const state = EditorState.create({ doc });
  const rows = [rowPos(doc, "가"), rowPos(doc, "나")];
  const candidate = dropCandidates(doc, dropAfter(doc, "다"), rows[0])[0];
  assert.equal(save(moveRows(state, rows, candidate, { copy: true }).doc), "가\n\n나\n\n다\n\n가\n\n나");
  assert.equal(save(moveRows(state, rows, candidate).doc), "다\n\n가\n\n나");
});

// 4. 링크: 누르면 열기 (마우스를 올리면 말풍선은 SelectionMenu hoverLinks, 화면 확인은 claude/probe/room-link-261118.mjs) ----------

const pageLinksOf = (extensions) => extensions.find((extension) => extension.name === "pageLinks")?.options;
const open = () => {};

test("위룸: 링크를 그냥 눌러도 연다 (clickOpen). 다른 곳은 전처럼 Ctrl+누르기·문서 링크 블록만", () => {
  assert.equal(pageLinksOf(createEditorExtensions({ undoRedo: false, directives: true, openLink: open })).clickOpen, true);
  assert.equal(pageLinksOf(createEditorExtensions({ undoRedo: false, openLink: open })).clickOpen, false);
  assert.equal(pageLinksOf(createEditorExtensions({ undoRedo: false, directives: true, book: true, openLink: open })).clickOpen, false);
  // 링크 열기를 넘기지 않은 곳은 전처럼 링크를 눌러도 열지 않는다
  assert.equal(pageLinksOf(createEditorExtensions({ undoRedo: false, directives: true })), undefined);
});
