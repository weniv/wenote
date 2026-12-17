// 블록 끌어 옮기기(blockMove.js): 놓을 수 있는 자리(하위·병렬·바깥)와 옮긴 뒤의 마크다운
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { dropCandidates, moveBlock, pickDepth, rowsOf } from "../editor/lib/blockMove.js";

const SAMPLE = `## 개요

- 목표: 10월 중 데모 버전 완성
- 저장 방식: 일반 .md 파일
- 연동: Claude MCP

## 할 일

- [x] 하위 문서 만들기 기능
- [x] MCP로 지금 보는 문서 읽기와 수정
- [ ] 내부 테스트용 설치 파일 배포

## 메모
`;

const schema = getSchema(createEditorExtensions({}));
const open = (source) => {
  const manager = getMarkdownManager({ book: false });
  const result = markdownToEditorDoc(source, manager);
  const doc = schema.nodeFromJSON(result.doc);
  return { state: EditorState.create({ doc }), manager, baseline: rekeyBaseline(result.baseline, doc.toJSON()) };
};
const save = ({ state, manager, baseline }) => editorDocToMarkdown(state.doc.toJSON(), manager, baseline);
const rowNamed = (doc, prefix) => rowsOf(doc).find((row) => row.node.textContent.startsWith(prefix));
/** 행 이름으로 틈을 고른다: above 행 아래 (below는 문서 순서상 다음 행) */
const gapAfter = (doc, prefix) => {
  const rows = rowsOf(doc);
  const index = rows.findIndex((row) => row.node.textContent.startsWith(prefix));
  return { above: rows[index].pos, below: rows[index + 1]?.pos ?? null };
};
const drag = (opened, sourcePrefix, gap, kind) => {
  const source = rowNamed(opened.state.doc, sourcePrefix).pos;
  const candidates = dropCandidates(opened.state.doc, gap, source);
  const candidate = candidates.find((item) => item.kind === kind);
  assert.ok(candidate, `${kind} 자리가 있어야 한다: ${JSON.stringify(candidates.map((item) => item.kind))}`);
  const tr = moveBlock(opened.state, source, candidate);
  assert.ok(tr, "옮길 수 있어야 한다");
  return { ...opened, state: opened.state.apply(tr) };
};

test("목록 항목을 마지막 항목 아래(병렬)로 옮겨도 같은 목록이라 줄 간격이 그대로다", () => {
  const opened = open(SAMPLE);
  const moved = drag(opened, "목표", gapAfter(opened.state.doc, "연동"), "sibling");
  const markdown = save(moved);
  assert.match(markdown, /- 저장 방식: 일반 \.md 파일\n- 연동: Claude MCP\n- 목표: 10월 중 데모 버전 완성\n\n## 할 일/);
  // 다시 열어도 붙은(빽빽한) 목록 하나다
  const lists = [];
  open(markdown).state.doc.forEach((node) => node.type.name === "bulletList" && lists.push(node));
  assert.equal(lists.length, 1);
  assert.equal(lists[0].attrs.loose, false);
});

test("목록 끝의 틈은 하위·병렬·바깥 세 자리를 준다", () => {
  const { state } = open(SAMPLE);
  const source = rowNamed(state.doc, "목표").pos;
  const kinds = dropCandidates(state.doc, gapAfter(state.doc, "연동"), source).map((item) => item.kind);
  assert.deepEqual(kinds, ["outside", "sibling", "child"]);
  // 목록 가운데 틈은 하위·병렬만 (바깥으로 넣으면 목록이 둘로 갈라진다)
  const middle = dropCandidates(state.doc, gapAfter(state.doc, "저장 방식"), rowNamed(state.doc, "연동").pos).map((item) => item.kind);
  assert.deepEqual(middle, ["sibling", "child"]);
});

test("하위로 넣으면 위 항목 안의 하위 목록이 되고, 바깥으로 넣으면 목록 밖 문단이 된다", () => {
  const child = save(drag(open(SAMPLE), "목표", gapAfter(open(SAMPLE).state.doc, "연동"), "child"));
  assert.match(child, /- 저장 방식: 일반 \.md 파일\n- 연동: Claude MCP\n  - 목표: 10월 중 데모 버전 완성\n/);
  const outside = save(drag(open(SAMPLE), "목표", gapAfter(open(SAMPLE).state.doc, "연동"), "outside"));
  assert.match(outside, /- 연동: Claude MCP\n\n목표: 10월 중 데모 버전 완성\n\n## 할 일/);
});

test("할 일 항목 하나만 옮긴다 (아래 항목들이 따라오지 않는다)", () => {
  const opened = open(SAMPLE);
  const moved = save(drag(opened, "하위 문서 만들기", gapAfter(opened.state.doc, "내부 테스트"), "sibling"));
  assert.match(moved, /- \[x\] MCP로 지금 보는 문서 읽기와 수정\n- \[ \] 내부 테스트용 설치 파일 배포\n- \[x\] 하위 문서 만들기 기능\n/);
});

test("할 일 항목을 글머리 목록으로 옮기면 글머리 항목이 되고, 원래 목록이 비면 목록도 지운다", () => {
  const source = "- 가\n- 나\n\n문단\n\n- [ ] 혼자\n";
  const opened = open(source);
  const moved = save(drag(opened, "혼자", gapAfter(opened.state.doc, "나"), "sibling"));
  assert.equal(moved.trim(), "- 가\n- 나\n- 혼자\n\n문단");
});

test("원래 자리에 놓으면 아무것도 바꾸지 않는다", () => {
  const { state } = open(SAMPLE);
  const source = rowNamed(state.doc, "저장 방식").pos;
  const candidates = dropCandidates(state.doc, gapAfter(state.doc, "목표"), source);
  const sibling = candidates.find((item) => item.kind === "sibling");
  assert.ok(sibling.noop);
  assert.equal(moveBlock(state, source, sibling), null);
});

test("문단을 목록 사이 병렬 자리에 넣으면 그 목록의 항목이 된다", () => {
  const opened = open("앞 문단\n\n- 가\n- 나\n");
  const moved = save(drag(opened, "앞 문단", gapAfter(opened.state.doc, "가"), "sibling"));
  assert.equal(moved.trim(), "- 가\n- 앞 문단\n- 나");
});

test("깊이는 기준 막대에서 한 걸음만 밀면 바뀐다 (들여쓰기 폭과 상관없이)", () => {
  // 할 일 목록 끝: 바깥(문단) 막대는 병렬보다 58px 왼쪽, 하위는 27px 오른쪽
  const options = [{ kind: "outside", x: 637 }, { kind: "sibling", x: 695 }, { kind: "child", x: 722 }];
  const at = (ref) => pickDepth(options, 1, ref, 14).kind;
  assert.equal(at(695), "sibling");
  assert.equal(at(695 + 14), "sibling");
  assert.equal(at(695 + 15), "child");
  assert.equal(at(695 - 14), "sibling");
  assert.equal(at(695 - 15), "outside");
});

test("바깥이 여러 단계면 막대 시작을 하나씩 넘을 때마다 한 단계씩 나간다", () => {
  const options = [{ kind: "outside", x: 637 }, { kind: "outside", x: 664 }, { kind: "sibling", x: 691 }];
  const at = (ref) => pickDepth(options, 2, ref, 14).x;
  assert.equal(at(680), 691);
  assert.equal(at(676), 664);
  assert.equal(at(650), 664);
  assert.equal(at(649), 637);
  assert.equal(at(500), 637);
});
