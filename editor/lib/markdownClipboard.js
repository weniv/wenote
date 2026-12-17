// 마크다운으로 붙여넣기·복사하기
// - 붙여넣기: ChatGPT·Claude의 복사 단추, 메모장, VS Code에서 복사한 마크다운 글을 서식이 있는 블록으로 넣는다.
//   서식 있는 글(웹 페이지·워드·편집기 안에서 복사한 것)은 브라우저가 준 HTML을 그대로 쓴다 (ProseMirror 기본).
//   마크다운 기호가 하나도 없는 평범한 글은 건드리지 않는다. 그대로 붙여야 할 글(별표가 든 수식 등)을 바꾸지 않기 위해서다.
// - 복사하기: 서식·목록·표처럼 꾸밈이 있는 부분을 복사하면 글자 판(text/plain)에 마크다운을 담는다.
//   메모장·GitHub·원문 탭에 붙여도 서식이 남는다. 꾸밈이 없는 글은 글자 그대로 담는다(역슬래시가 붙지 않게).
import { DOMParser as ProseMirrorDOMParser, Fragment, Slice } from "@tiptap/pm/model";
import { TextSelection } from "@tiptap/pm/state";
import { splitListItem } from "@tiptap/pm/schema-list";
import { editorDocToMarkdown, markdownToEditorDoc, parseMdast } from "./markdownBlocks";
import { withoutMemoMarks } from "./memos";

// 줄 머리의 블록 문법: 제목, 목록(글머리·번호·할 일), 인용, 코드 울타리, 표, 가로줄
const BLOCK_LINE = /^(?: {0,3}#{1,6}[ \t]+\S| {0,3}[-*+][ \t]+\S| {0,3}\d{1,9}[.)][ \t]+\S| {0,3}>| {0,3}(?:```|~~~)| {0,3}\|.*\|[ \t]*$| {0,3}(?:-[ \t]*){3,}$| {0,3}(?:\*[ \t]*){3,}$)/;
// 글 안의 서식: 굵게, 취소선, 코드, 링크·그림
const INLINE = /\*\*[^*\s][^*]*\*\*|__[^_\s][^_]*__|~~[^~\s][^~]*~~|`[^`\n]+`|!?\[[^\]\n]+\]\([^)\s]+\)/;

/** 마크다운으로 읽어야 할 글인가 */
export const looksLikeMarkdown = (text) => {
  if (!text || !text.trim()) return false;
  return text.split(/\r?\n/).some((line) => BLOCK_LINE.test(line)) || INLINE.test(text);
};

/**
 * 붙여넣은 내용 중 마크다운으로 바꿔 넣을 글. 해당하지 않으면 null (기본 붙여넣기).
 * @param {DataTransfer | null} data
 */
export const markdownTextOf = (data) => {
  if (!data) return null;
  const types = [...(data.types || [])];
  const text = data.getData("text/plain");
  if (!text) return null;
  // VS Code는 색칠한 HTML을 함께 준다. 마크다운 파일에서 복사했으면 마크다운으로 읽는다.
  if (types.includes("vscode-editor-data")) {
    try {
      const { mode } = JSON.parse(data.getData("vscode-editor-data") || "{}");
      return mode === "markdown" ? text : null;
    } catch {
      return null;
    }
  }
  // 서식 있는 글은 HTML 그대로 (편집기 안에서 복사한 블록도 여기에 든다)
  if (types.includes("text/html") && data.getData("text/html").trim()) return null;
  return looksLikeMarkdown(text) ? text : null;
};

/**
 * 마크다운 붙여넣기 옵션 (markdownSlice). site: 위룸 편집기.
 * VS Code에서 복사한 것은 마크다운 원고이므로 홑 줄바꿈을 줄바꿈으로 바꾸지 않는다.
 */
export const markdownPasteOptions = (data, { site = false } = {}) => ({
  lineBreaks: Boolean(site) && ![...(data?.types || [])].includes("vscode-editor-data"),
});

// 목록 항목에 붙여 넣을 때 줄 머리에서 떼는 글머리 글자(•, ·, ▪ 등)와 번호(1. 1))
const LINE_MARKER = /^\s*(?:[•·▪◦●○■□‣–—]|\d{1,3}[.)])\s+/;
const LIST_ITEM_TYPES = new Set(["listItem", "taskItem"]);

/**
 * 목록 항목 첫 문단에 여러 줄 글(서식 없는 글)을 붙여 넣을 때: 줄마다 항목 하나로 넣는다.
 * 전에는 한 항목 안에 문단이 줄 수만큼 생겼다. 빈 줄은 건너뛰고, 줄 머리의 •·번호는 뗀다.
 * @param {DataTransfer|null} data
 * @param {import("@tiptap/pm/state").EditorState} state
 * @returns {{ lines: string[], itemType: string }|null}
 */
export const listPasteLines = (data, state) => {
  if (!data) return null;
  const types = [...(data.types || [])];
  if (types.includes("text/html") && data.getData("text/html").trim()) return null;
  const text = (data.getData("text/plain") || "").replace(/\r\n?/g, "\n");
  if (!text.trim().includes("\n")) return null;
  const { $from, empty } = state.selection;
  if ($from.depth < 2 || !$from.parent.isTextblock || $from.parent.type.spec.code) return null;
  const item = $from.node(-1);
  if (!LIST_ITEM_TYPES.has(item.type.name) || $from.index(-1) !== 0 || (!empty && !$from.sameParent(state.selection.$to))) return null;
  const lines = text
    .split("\n")
    .map((line) => line.replace(LINE_MARKER, "").trimEnd())
    .filter((line) => line.trim());
  return lines.length > 1 ? { lines, itemType: item.type.name } : null;
};

/**
 * listPasteLines의 줄들을 넣는 트랜잭션: 첫 줄은 커서 자리에, 다음 줄부터는 항목을 나눠 새 항목에 (되돌리기 한 번).
 * @param {import("@tiptap/pm/state").EditorState} state
 */
export const pasteLinesIntoList = (state, { lines, itemType }) => {
  const type = state.schema.nodes[itemType];
  const tr = state.tr.insertText(lines[0], state.selection.from, state.selection.to);
  let current = state.apply(tr);
  for (const line of lines.slice(1)) {
    let next = null;
    // 새 할 일 항목은 체크하지 않은 채로 (나눈 항목의 체크 상태를 넘기지 않는다)
    splitListItem(type, type.name === "taskItem" ? { checked: false } : undefined)(current, (split) => {
      next = split;
    });
    if (!next) break;
    next.insertText(line);
    next.steps.forEach((step) => tr.step(step));
    current = current.apply(next);
  }
  return tr.setSelection(TextSelection.create(tr.doc, current.selection.from)).scrollIntoView();
};

// 수식($…$, $$…$$) 안의 물결은 그대로 둔다 (수식 문법을 바꾸지 않게)
const MATH_BLOCK = /^\s*\$\$/;
const insideInlineMath = (text) => (text.replace(/\\\$/g, "").replace(/\$\$/g, "").match(/\$/g) || []).length % 2 === 1;
// 글 블록이 아닌, 글자를 감싸는 마크다운 노드 (수식 여부는 그 바깥 글 블록에서 본다)
const INLINE_WRAPPERS = new Set(["delete", "emphasis", "strong", "link", "linkReference"]);

/**
 * 홑 물결(~) 취소선을 글자로 막는다 ("1~5시, 4만~6만"). GFM은 한 줄의 홑 물결 둘 사이를 취소선으로 읽어서
 * 카카오톡·메모장에서 붙인 시간·금액 범위가 취소선이 되고 물결이 사라졌다 (10/28 블록 점검). 취소선 ~~…~~는 그대로다.
 * 줄 정규식으로 고르면 들여 쓴 코드·HTML 블록·수식 안의 물결까지 \~가 되었다 (10/28 검토). 마크다운을 읽어
 * 홑 물결로 연 취소선(delete)의 여닫는 물결만 막는다. 코드·HTML 안에는 취소선이 생기지 않으므로 손대지 않는다.
 */
export const escapeLoneTildes = (markdown) => {
  if (!markdown.includes("~")) return markdown;
  const spots = [];
  const visit = (node, block) => {
    if (node.type === "delete") {
      const start = node.position?.start?.offset;
      const end = node.position?.end?.offset;
      const single = markdown[start] === "~" && markdown[start + 1] !== "~" && markdown[end - 1] === "~" && markdown[end - 2] !== "~";
      const before = markdown.slice(block?.position?.start?.offset ?? 0, start);
      if (Number.isInteger(start) && Number.isInteger(end) && single && !MATH_BLOCK.test(before) && !insideInlineMath(before)) spots.push(start, end - 1);
    }
    (node.children || []).forEach((child) => visit(child, child.children && !INLINE_WRAPPERS.has(child.type) ? child : block));
  };
  visit(parseMdast(markdown), null);
  if (!spots.length) return markdown;
  let out = markdown;
  spots
    .sort((a, b) => b - a)
    .forEach((at) => {
      out = `${out.slice(0, at)}\\${out.slice(at)}`;
    });
  return out;
};

/**
 * 붙여 넣은 글의 문단 안 홑 줄바꿈을 줄바꿈(hardBreak)으로 둔다. 마크다운은 홑 줄바꿈을 띄어쓰기로 보아서
 * 한 줄씩 쓴 채팅·메모가 한 줄로 이어졌다 (10/28 블록 점검). 코드 블록 안은 그대로다.
 * 위룸에서만 쓴다. 블로그·교재는 마크다운 뜻(띄어쓰기) 그대로, VS Code에서 복사한 원고(문장을 줄마다 끊어 쓴 것)도 그대로다.
 */
const keepLineBreaks = (schema, node) => {
  const hardBreak = schema.nodes.hardBreak;
  if (!hardBreak || node.isLeaf) return node;
  if (node.isTextblock) {
    if (node.type.spec.code || !node.textContent.includes("\n")) return node;
    const parts = [];
    node.content.forEach((child) => {
      if (!child.isText || !child.text.includes("\n")) {
        parts.push(child);
        return;
      }
      child.text.split("\n").forEach((piece, index) => {
        if (index > 0) parts.push(hardBreak.create());
        if (piece) parts.push(schema.text(piece, child.marks));
      });
    });
    try {
      const result = node.copy(Fragment.fromArray(parts));
      result.check();
      return result;
    } catch {
      return node;
    }
  }
  const children = [];
  node.forEach((child) => children.push(keepLineBreaks(schema, child)));
  return node.copy(Fragment.fromArray(children));
};

/**
 * 마크다운 글을 편집기에 넣을 조각으로 바꾼다. 첫·끝 블록이 문단이면 열어 두어 커서 자리의 문단과 이어지게 한다
 * (한 줄짜리 "**굵게**"는 지금 문단 안에 글자로 들어간다). 목록·제목·표 등은 닫아 둔다: 글이 있는 줄 끝에 번호 목록을 붙이면
 * 첫 항목이 지금 줄에 붙고 번호가 어긋났다 (10/28 블록 점검). 표 칸까지 열지 않으니 뒤 글자가 칸 안으로 들어가지 않는다.
 * lineBreaks: 문단 안 홑 줄바꿈을 줄바꿈으로 둔다 (위룸. VS Code에서 복사한 것은 빼고: markdownPasteOptions)
 */
export const markdownSlice = (schema, markdown, manager, { lineBreaks = false } = {}) => {
  const { doc } = markdownToEditorDoc(escapeLoneTildes(markdown.replace(/\r\n?/g, "\n")), manager);
  const parsed = schema.nodeFromJSON(doc);
  const node = lineBreaks ? keepLineBreaks(schema, parsed) : parsed;
  // 문서 끝 빈 문단(편집기가 마지막에 두는 것)은 붙여넣을 내용이 아니다
  let content = node.content;
  while (content.childCount > 1 && content.lastChild.type.name === "paragraph" && content.lastChild.content.size === 0) {
    content = content.cut(0, content.size - content.lastChild.nodeSize);
  }
  const openSide = (child) => (child?.type.name === "paragraph" ? 1 : 0);
  return new Slice(content, openSide(content.firstChild), openSide(content.lastChild));
};

/** 조각 안에 표가 있는가 */
export const sliceHasTable = (slice) => {
  let found = false;
  slice.content.descendants((node) => {
    if (node.type.name === "table") found = true;
    return !found;
  });
  return found;
};

const PLAIN_NODES = new Set(["paragraph", "text", "hardBreak"]);

/** 꾸밈 없는 글인가 (문단·글자·줄바꿈뿐이고 서식이 없다) */
const isPlainContent = (fragment) => {
  let plain = true;
  fragment.descendants((node) => {
    if (!plain) return false;
    if (!PLAIN_NODES.has(node.type.name) || node.marks.length) plain = false;
    return plain;
  });
  return plain;
};

/** 꾸밈 없는 글의 글자: 문단 사이는 빈 줄, 문단 안 줄바꿈은 줄바꿈 */
export const plainText = (fragment) => fragment.textBetween(0, fragment.size, "\n\n", (node) => (node.type.name === "hardBreak" ? "\n" : ""));

/**
 * 한 줄(같은 글 블록) 안에서 고른 조각이면 그 글자들만. 아니면 null.
 * 편집기가 넘기는 조각(selection.content())은 문서 맨 위부터 상위 블록을 모두 담고 있다(목록·인용 등).
 * 목록 항목 안의 낱말 하나를 복사했는데 "- 낱말"이 되지 않게 한다.
 */
const inlineOnly = (slice) => {
  let content = slice.content;
  for (let depth = 1; content.childCount === 1; depth += 1) {
    const node = content.firstChild;
    if (node.isTextblock) return slice.openStart >= depth && slice.openEnd >= depth ? node.content : null;
    if (node.isLeaf) return null;
    content = node.content;
  }
  return null;
};

/**
 * 복사한 조각의 글자 판 내용. 꾸밈이 있으면 마크다운, 없으면 글자 그대로.
 * 여러 블록을 고르면 상위 블록째로 옮긴다 (번호 목록의 시작 번호·할 일 목록 종류를 지킨다).
 * 마크다운으로 만들 수 없는 조각도 글자 그대로 담는다. 메모는 남기지 않는다.
 */
/**
 * 목록 없이 항목만 든 조각(고른 블록을 복사한 것)은 목록으로 감싼다. 감싸지 않으면 문서로 만들 수 없어
 * 글자 판에 '-'·번호 없이 글자만 담겼다 (10/28 블록 점검). 목록 종류를 모르면 글머리 목록(할 일 항목은 할 일 목록)이다.
 */
const wrapLooseItems = (schema, fragment) => {
  const groups = [];
  fragment.forEach((child) => {
    const listName = { listItem: "bulletList", taskItem: "taskList" }[child.type.name];
    const last = groups[groups.length - 1];
    if (!listName || !schema.nodes[listName]) groups.push(child);
    else if (last?.list === listName) last.items.push(child);
    else groups.push({ list: listName, items: [child] });
  });
  if (!groups.some((group) => group.list)) return fragment;
  return Fragment.fromArray(groups.map((group) => (group.list ? schema.nodes[group.list].create(null, group.items) : group)));
};

// 위룸 변환기는 빈 문단을 &nbsp;로 쓴다. 글자 판에는 빈 줄로 담으려고 잠시 이 글자만 든 문단으로 바꿔 쓴다 (유니코드 사용자 영역)
const EMPTY_LINE_MARK = "";

/** 문서 바로 아래 빈 문단을 EMPTY_LINE_MARK 문단으로 (위룸 변환기만) */
const markEmptyLines = (schema, fragment, manager) => {
  if (!manager?.site) return fragment;
  const nodes = [];
  fragment.forEach((node) => {
    nodes.push(node.type.name === "paragraph" && !node.content.size ? node.type.create(node.attrs, schema.text(EMPTY_LINE_MARK)) : node);
  });
  return Fragment.fromArray(nodes);
};

export const clipboardText = (schema, slice, manager) => {
  const inline = inlineOnly(slice);
  const content = withoutMemoMarks(inline || wrapLooseItems(schema, slice.content));
  if (isPlainContent(content)) return plainText(content);
  try {
    const blocks = inline ? Fragment.from(schema.nodes.paragraph.create(null, content)) : markEmptyLines(schema, content, manager);
    const doc = schema.topNodeType.create(null, blocks);
    doc.check();
    // 빈 문단은 빈 줄로 (메모장·채팅에 &nbsp;가 글자로 붙지 않게, 10/28 검토)
    return editorDocToMarkdown(doc.toJSON(), manager)
      .split("\n")
      .map((line) => (line === EMPTY_LINE_MARK ? "" : line))
      .join("\n")
      .replace(/\n+$/, "");
  } catch {
    return plainText(content);
  }
};

/**
 * 편집기 안에서 복사한 내용(HTML에 ProseMirror 표시가 있다)을 서식 없이 붙일 글자. 다른 곳에서 복사한 것이면 null.
 * 편집기에서 복사하면 글자 판(text/plain)에 마크다운을 담으므로, 서식 없이 붙일 때는 HTML에서 글자만 다시 뽑는다.
 */
export const plainTextOfEditorCopy = (data, schema) => {
  const html = data?.getData("text/html") || "";
  if (!html.includes("data-pm-slice") || typeof window === "undefined") return null;
  const body = new window.DOMParser().parseFromString(html, "text/html").body;
  const slice = ProseMirrorDOMParser.fromSchema(schema).parseSlice(body, { preserveWhitespace: true });
  return plainText(slice.content);
};
