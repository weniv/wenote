// 코드 블록 들여쓰기 (코드 편집기처럼)
// - Tab: 커서 자리에 들여쓰기 한 칸. 여러 줄을 골랐으면 고른 줄마다 줄 머리에 한 칸 (빈 줄은 그대로).
// - Shift+Tab: 커서가 있는 줄(고른 줄들)의 줄 머리에서 한 칸을 걷는다.
// - Enter: 새 줄을 지금 줄의 들여쓰기만큼 들여 시작한다. 들여쓰지 않은 줄이나 공백뿐인 줄에서는 기본 동작
//   (끝에서 Enter 세 번이면 코드 블록 밖으로 나가기)을 그대로 둔다.
// 전에는 Tab을 누르면 커서가 편집기 밖(다음 단추)으로 나가 코드에 들여쓰기를 넣을 수 없었다.
// 한 칸의 크기는 그 코드가 쓰는 것을 따른다: 탭으로 들여쓴 코드는 탭, 공백이면 들여쓴 폭들의 최대공약수, 없으면 2칸(파이썬 등 4칸).
// DOM 없이 동작한다 (tests/codeblock.test.mjs).
import { Extension } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";

const FOUR_SPACE_LANGUAGES = new Set(["python", "py", "java", "kotlin", "c", "cpp", "c++", "csharp", "cs", "go", "rust", "php"]);

/**
 * 코드 블록 한 칸의 들여쓰기
 * @param {string} text 코드 블록 글
 * @param {string|null} [language]
 */
export const indentUnitOf = (text, language = null) => {
  const lines = String(text || "").split("\n");
  if (lines.some((line) => line.startsWith("\t"))) return "\t";
  // 들여쓴 폭들의 최대공약수가 한 칸이다 (4·8칸 → 4칸). 한 단계만 깊게 들여쓴 코드(8칸뿐)는 4칸으로 본다.
  const widths = lines.filter((line) => line.trim()).map((line) => line.match(/^ */)[0].length).filter(Boolean);
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  let unit = widths.reduce(gcd, 0);
  if (unit > 4 && unit % 4 === 0) unit = 4;
  if (unit >= 2) return " ".repeat(Math.min(unit, 8));
  return FOUR_SPACE_LANGUAGES.has(String(language || "").toLowerCase()) ? "    " : "  ";
};

/** 코드 블록 안이면 { node, start(글 시작 자리), depth } */
const codeBlockAt = (selection) => {
  const { $from, $to } = selection;
  if (!$from.parent.type.spec.code || !$from.sameParent($to)) return null;
  return { node: $from.parent, start: $from.start() };
};

/**
 * 글의 offset 자리가 든 줄의 시작 (글 안 거리).
 * 맨 앞(offset 0)에서 lastIndexOf("\n", -1)은 0번 글자를 봐서, 첫 줄이 빈 줄이면 둘째 줄을 지금 줄로 잘못 보았다.
 */
const lineStartOf = (text, offset) => (offset > 0 ? text.lastIndexOf("\n", offset - 1) + 1 : 0);

/** 고른 범위가 걸친 줄들의 시작 자리(문서 위치) */
const lineStartsIn = (text, start, from, to) => {
  const starts = [];
  let offset = lineStartOf(text, from - start);
  for (;;) {
    starts.push(start + offset);
    const next = text.indexOf("\n", offset);
    if (next < 0 || start + next + 1 > to || (start + next + 1 === to && to > from)) break;
    offset = next + 1;
  }
  return starts;
};

/** 줄 머리에서 걷어 낼 들여쓰기 길이 (한 칸까지) */
const removableIndent = (line, unit) => {
  if (line.startsWith("\t")) return 1;
  const spaces = line.match(/^ */)[0].length;
  return Math.min(spaces, unit === "\t" ? 4 : unit.length);
};

/**
 * Tab(outdent=false)·Shift+Tab(outdent=true)을 처리하는 트랜잭션. 코드 블록 밖이면 null.
 * @param {import("@tiptap/pm/state").EditorState} state
 */
export const indentCode = (state, { outdent = false } = {}) => {
  const block = codeBlockAt(state.selection);
  if (!block) return null;
  const { node, start } = block;
  const text = node.textContent;
  const unit = indentUnitOf(text, node.attrs?.language);
  const { from, to, empty } = state.selection;
  const tr = state.tr;
  if (empty && !outdent) return tr.insertText(unit, from, to).scrollIntoView();
  const lines = lineStartsIn(text, start, from, to);
  const multi = lines.length > 1;
  // 뒤 줄부터 고쳐야 앞 줄의 자리가 바뀌지 않는다
  for (const lineStart of [...lines].reverse()) {
    const lineEnd = text.indexOf("\n", lineStart - start);
    const line = text.slice(lineStart - start, lineEnd < 0 ? text.length : lineEnd);
    if (outdent) {
      const width = removableIndent(line, unit);
      if (width) tr.delete(lineStart, lineStart + width);
    } else if (line.trim() || !multi) {
      tr.insertText(unit, lineStart);
    }
  }
  if (!tr.docChanged) return outdent ? tr : null;
  // 골랐던 글을 그대로 고른 채로 둔다 (줄 머리에 넣고 뺀 만큼 자리를 옮긴다)
  const anchor = tr.mapping.map(state.selection.anchor, state.selection.anchor <= state.selection.head ? -1 : 1);
  const head = tr.mapping.map(state.selection.head, state.selection.anchor <= state.selection.head ? 1 : -1);
  if (!empty) tr.setSelection(TextSelection.create(tr.doc, anchor, head));
  return tr.scrollIntoView();
};

/**
 * Enter: 새 줄을 지금 줄의 들여쓰기만큼 들여 시작하는 트랜잭션. 기본 동작에 맡길 때는 null.
 * @param {import("@tiptap/pm/state").EditorState} state
 */
export const newlineWithIndent = (state) => {
  const block = codeBlockAt(state.selection);
  if (!block) return null;
  const { node, start } = block;
  const text = node.textContent;
  const { from, to } = state.selection;
  const lineStart = lineStartOf(text, from - start);
  const before = text.slice(lineStart, from - start);
  const indent = before.match(/^[ \t]*/)[0];
  // 들여쓰지 않은 줄, 공백뿐인 줄은 기본 동작 (끝에서 Enter 세 번으로 나가기를 지킨다)
  if (!indent || indent === before) return null;
  return state.tr.insertText(`\n${indent}`, from, to).scrollIntoView();
};

/** 코드 블록 들여쓰기 단축키. 목록 항목 안 코드 블록에서도 목록 들여쓰기(Tab)보다 먼저 받는다. */
export const CodeIndent = Extension.create({
  name: "codeIndent",
  priority: 1000,
  addKeyboardShortcuts() {
    const run = (make) => () => {
      const { state, view } = this.editor;
      const tr = make(state);
      if (!tr) return false;
      view.dispatch(tr);
      return true;
    };
    return {
      Tab: run((state) => indentCode(state)),
      "Shift-Tab": run((state) => indentCode(state, { outdent: true })),
      Enter: run(newlineWithIndent),
    };
  },
});
