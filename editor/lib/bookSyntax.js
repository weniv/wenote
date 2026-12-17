// 위니북스 원고 문법을 편집기에서 바로 고칠 수 있는 노드·서식으로 읽고 쓴다.
//
// - :::이름{속성} … :::   → 상자(directiveContainer). 안의 문단·목록 등을 그대로 고친다. (callout·box·htmlPlay·figure 등)
// - ::이름[글자]{속성}     → 한 줄 지시문(directiveLeaf). 글자를 그대로 고친다. (btn-link 버튼·figcaption 등)
// - ::img{속성}            → 이미지(directiveImage)
// - <highlight>…</highlight>, <highlight=#색>…</highlight>, <color=#색>…</color> → 글자 서식
// - <br>                   → 줄바꿈. 저장할 때 원래 표기(<br>, <br/> 등)를 그대로 쓴다.
// - **굵게**                → 공개 화면처럼 한글에 붙은 굵게(**터미널(terminal)**에서)도 굵게로 읽는다.
//
// <br>은 블로그·게시판 공개 화면도 그리므로 모든 편집기에서 쓰고, 나머지는 교재 편집기에서만 쓴다.
// 저장할 때는 원래 속성 문자열({…})을 그대로 다시 쓴다. 속성 해석은 편집 화면 표시에만 쓴다.
// 불러온 블록을 다시 저장했을 때 의미가 원문과 다르면 markdownBlocks.js가 그 블록을 원문 블록으로 돌린다.
import { Extension, Mark, Node, mergeAttributes } from "@tiptap/core";
import HardBreak from "@tiptap/extension-hard-break";
import { Plugin, TextSelection } from "@tiptap/pm/state";
import { DOMSerializer } from "@tiptap/pm/model";
import { resolveAssetUrl } from "./host";
import { EMBED_FRAME_ATTRS, EMBED_PROVIDER_NAMES, embedSourceFrom, embedUrl } from "./embedUrl";
import { CONTENT_CARD_KINDS, contentCardMarkdown, isContentCard, unescapeCardTitle } from "./contentCards";
import { contentCardPaste } from "./contentCardPaste";
import { lineStartIndex } from "./blockStart";
import { findHeading } from "./headingSlug";
import { slashMenuKey } from "./slashCommand";
import { parseMdast } from "./markdownBlocks";
import { selectedRows } from "./blockSelection";
import { changedRangesOf, fixImageRows } from "./blockMove";

// ---------------------------------------------------------------------------
// 지시문 문법 읽기

const NAME_PATTERN = /^[a-zA-Z][\w-]*/;

/** src[start]의 여는 괄호에 짝이 맞는 닫는 괄호 위치 다음 index (없으면 -1). 따옴표·역슬래시를 건너뛴다. */
const scanBracket = (src, start, open, close, { quotes = false } = {}) => {
  let depth = 0;
  let quote = null;
  for (let i = start; i < src.length; i += 1) {
    const char = src[i];
    if (char === "\n") return -1;
    if (char === "\\") {
      i += 1;
      continue;
    }
    if (quote) {
      if (char === quote) quote = null;
      continue;
    }
    if (quotes && (char === '"' || char === "'")) quote = char;
    else if (char === open) depth += 1;
    else if (char === close) {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
  }
  return -1;
};

/**
 * ":::이름[라벨]{속성}" / "::이름[라벨]{속성}" 머리 줄을 읽는다. 줄 끝까지 다른 글자가 없어야 한다.
 * remark-directive처럼 앞의 공백 0~3칸을 허용한다.
 */
const readDirectiveHead = (src, colons) => {
  const indent = src.match(/^ {0,3}/)[0];
  const fence = src.slice(indent.length).match(/^:+/)?.[0] || "";
  if (colons === 2 ? fence.length !== 2 : fence.length < 3) return null;
  let pos = indent.length + fence.length;
  const name = src.slice(pos).match(NAME_PATTERN)?.[0];
  if (!name) return null;
  pos += name.length;
  let label = null;
  if (src[pos] === "[") {
    const end = scanBracket(src, pos, "[", "]");
    if (end === -1) return null;
    label = src.slice(pos + 1, end - 1);
    pos = end;
  }
  let attrs = "";
  if (src[pos] === "{") {
    const end = scanBracket(src, pos, "{", "}", { quotes: true });
    if (end === -1) return null;
    attrs = src.slice(pos, end);
    pos = end;
  }
  const rest = src.slice(pos).match(/^[ \t]*(?:\n|$)/);
  if (!rest) return null;
  return { indent: indent.length, fence, name, label, attrs, headEnd: pos + rest[0].length };
};

/**
 * 상자 지시문의 닫는 줄을 찾는다. 코드 펜스 안은 건너뛴다. 닫는 줄이 없으면 null.
 * remark-directive(공개 화면)와 같은 규칙: 닫는 줄(콜론 N개)은 열린 상자 가운데 여는 콜론이 N개 이하인 가장 바깥 상자를
 * (그 안의 상자와 함께) 닫는다. 그래서 같은 길이로 겹친 상자(":::div" 안 ":::figure")는 ":::" 한 줄로 둘 다 닫히고,
 * 바깥 상자가 안쪽 상자 뒤에도 이어지려면 더 긴 콜론("::::div")으로 열어야 한다.
 */
const findContainerEnd = (src, bodyStart, openFence = 3) => {
  // 열린 상자들의 여는 콜론 수 (0번이 이 상자)
  const open = [openFence];
  let codeFence = null;
  let pos = bodyStart;
  while (pos < src.length) {
    const lineEnd = src.indexOf("\n", pos);
    const line = src.slice(pos, lineEnd === -1 ? src.length : lineEnd);
    const next = lineEnd === -1 ? src.length : lineEnd + 1;
    if (codeFence) {
      if (line.trim().startsWith(codeFence)) codeFence = null;
    } else if (/^\s*(`{3,}|~{3,})/.test(line)) {
      codeFence = line.trim().match(/^(`{3,}|~{3,})/)[1];
    } else if (/^ {0,3}:{3,}[ \t]*$/.test(line)) {
      const colons = line.trim().length;
      const closes = open.findIndex((length) => length <= colons);
      if (closes === 0) return { bodyEnd: pos, end: next };
      if (closes > 0) open.length = closes;
    } else if (/^ {0,3}:{3,}[a-zA-Z]/.test(line)) {
      open.push(line.trim().match(/^:+/)[0].length);
    }
    pos = next;
  }
  return null;
};

/**
 * 빈 줄 없이 이어 쓰는 블록(빈 줄 없던 상자·목록 항목) 사이에 그래도 빈 줄이 있어야 하는가.
 * 문단 바로 다음 줄의 문단, 1이 아닌 번호로 시작하는 번호 목록, 원문 블록(HTML 등)은 앞 문단에 이어진 글로 읽히므로
 * 빈 줄을 둔다 (뜻이 바뀌는 것보다 느슨한 목록이 되는 편이 낫다).
 */
export const needsBlankLine = (previous, child) =>
  previous?.type === "paragraph" &&
  (child.type === "paragraph" || child.type === "rawMarkdown" || (child.type === "orderedList" && (child.attrs?.start ?? 1) !== 1));

const blockShape = (markdown) => JSON.stringify(parseMdast(markdown).children, (key, value) => (key === "position" ? undefined : value));

/**
 * 빈 줄 없이 이어 쓸 두 블록 사이 간격: 줄바꿈 하나로 이어도 빈 줄로 띄운 것과 같은 블록으로 읽힐 때만 "\n", 아니면 "\n\n".
 * 앞 목록·인용 뒤의 문단은 그 안에 이어진 글로(lazy continuation), 문단 뒤 "---"는 밑줄 제목으로 읽혀 뜻이 바뀐다.
 * 같은 변환기로 쓰고 읽어서는 왕복 검사(isSameMarkdown)도 이를 잡지 못하므로, 이은 글을 공개 화면과 같은 remark로 다시 읽어 견준다.
 * before·after는 들여쓰기 전 블록 마크다운이다.
 */
export const tightGap = (previous, child, before, after) => {
  if (needsBlankLine(previous, child)) return "\n\n";
  return blockShape(`${before}\n${after}`) === blockShape(`${before}\n\n${after}`) ? "\n" : "\n\n";
};

/** 상자를 쓸 때 여는·닫는 콜론 수: 안에 든 상자보다 하나 더 길게 (remark에서 안쪽 상자의 닫는 줄이 바깥까지 닫지 않게) */
const containerFenceLength = (node) => {
  const inner = (node.content || []).reduce(
    (longest, child) =>
      ["directiveContainer", "toggleBlock", "tableOfContentsBlock", "subpageCards", "imageRow"].includes(child.type) ? Math.max(longest, containerFenceLength(child)) : longest,
    0
  );
  // 교재 토글(<details>, DetailsToggleBlock)은 울타리가 없다: 안쪽 상자가 바로 바깥 상자 안에 든 것과 같다
  if (node.type === "toggleBlock" && node.attrs?.details) return inner;
  const own = String(node.attrs?.fence || ":::").length;
  return Math.max(own, inner ? inner + 1 : 0);
};

/** 지시문 속성 문자열 {…}을 표시용 객체로 바꾼다. (.클래스 #아이디 이름=값 이름="값") */
export const parseDirectiveAttributes = (raw = "") => {
  const body = raw.replace(/^\{|\}$/g, "");
  const result = {};
  const classes = [];
  const pattern = /([.#])([\w-]+)|([\w:-]+)(?:=(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^\s}]+)))?/g;
  let match;
  while ((match = pattern.exec(body))) {
    if (match[1] === ".") classes.push(match[2]);
    else if (match[1] === "#") result.id = match[2];
    else if (match[3]) {
      const value = match[4] ?? match[5] ?? match[6] ?? "";
      const unescaped = value.replace(/\\(.)/g, "$1");
      if (match[3] === "class") classes.push(...unescaped.split(/\s+/).filter(Boolean));
      else result[match[3]] = unescaped;
    }
  }
  if (classes.length) result.class = classes.join(" ");
  return result;
};

/**
 * 속성 문자열 {…}에서 속성 하나만 바꾼다. 나머지 표기(따옴표·순서·.클래스)는 그대로 둔다.
 * 값이 비면 속성을 지운다. 값의 큰따옴표·역슬래시는 %22·%5C로 바꿔 문법이 깨지지 않게 한다.
 * @example setDirectiveAttribute("{class='btn-link' href=\"a\"}", "href", "b") → "{class='btn-link' href=\"b\"}"
 */
export const setDirectiveAttribute = (raw, key, value, { text = false, keepEmpty = false } = {}) => {
  const body = (raw || "").replace(/^\{|\}$/g, "");
  // 속성 전체를 차례로 읽어야 title="설명 href=예시" 같은 값 안을 바꾸지 않는다.
  const pattern = /(^|\s)([\w:-]+)(?:=(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s}]+))?/g;
  // 공개 화면의 remark-directive는 따옴표 안 역슬래시를 이스케이프로 읽지 않으므로 역슬래시도 %5C로 바꾼다.
  // text: 사람이 읽는 글(그림 대체 글 등)이면 큰따옴표가 든 값은 작은따옴표로 감싸 %22 없이 쓴다 (작은따옴표도 들었으면 %22).
  // keepEmpty: 값을 비워도 속성을 지우지 않고 key=""로 남긴다 (alt="": 장식 그림).
  const quote = (v) => `"${v.replace(/\\/g, "%5C").replace(/"/g, "%22")}"`;
  const quoted = (v) => (text && v.includes('"') && !v.includes("'") && !v.includes("\\") ? `'${v}'` : quote(v));
  const next = value || keepEmpty ? `${key}=${quoted(String(value ?? ""))}` : "";
  let found = false;
  let result = body.replace(pattern, (attribute, space, name) => {
    if (name !== key) return attribute;
    // 중복 속성도 남기지 않는다. 그렇지 않으면 뒤의 이전 주소가 다시 적용될 수 있다.
    const replacement = !found && next ? `${space}${next}` : "";
    found = true;
    return replacement;
  });
  if (!found && next) result += `${body.trim() ? " " : ""}${next}`;
  // 맨 앞 속성을 지우면 남는 앞 빈칸을 뗀다 ("{ alt=…}" → "{alt=…}")
  result = result.replace(/^\s+/, "");
  return result ? `{${result}}` : "";
};

// 교재 상자 이름표 (편집 화면에서 상자에 마우스를 올리면 보인다, ContentEditor.scss)
const CONTAINER_LABELS = {
  callout: "알아두기",
  box: "회색 상자",
  htmlPlay: "HTML 실습",
  tip: "팁",
  task: "과제",
  interview: "면접 질문",
  beforeAfter: "전·후 비교",
  fixedTable: "고정 표",
  "chat-wrap": "대화",
  columns: "단 나누기",
  column: "단",
};
// 이름으로 고르는 상자 (홈페이지 블록: :::hero, 교재의 :::info·:::warning은 위룸에서 콜아웃 메모·주의 모양)
const NAMED_CONTAINER_LABELS = { hero: "소개", info: "안내(메모 모양)", warning: "경고(주의 모양)" };

// 위룸 콜아웃 종류 (:::div{.callout .warn} 등, calloutIcons.js CALLOUT_KINDS)
const CALLOUT_KIND_LABELS = { warn: "콜아웃(주의)", tip: "콜아웃(팁)", danger: "콜아웃(중요)", question: "콜아웃(질문)", note: "콜아웃(메모)" };

/** 상자 이름표: 아는 상자는 사람 말로("알아두기 · {.callout}"), 모르는 것은 속성 그대로 */
export const containerLabel = (name, attrs = "") => {
  const classes = String(parseDirectiveAttributes(attrs).class || "").split(/\s+/).filter(Boolean);
  const calloutKind = classes.includes("callout") ? classes.map((item) => CALLOUT_KIND_LABELS[item]).find(Boolean) : null;
  const known =
    calloutKind || classes.map((item) => CONTAINER_LABELS[item]).find(Boolean) || NAMED_CONTAINER_LABELS[name] || (name === "figure" ? "그림" : null);
  const raw = attrs || `:::${name}`;
  return known ? `${known} · ${raw}` : raw;
};

// 공개 화면(renderBookMarkdown)과 같은 요소로 그린다: 이 이름들은 그대로, 나머지는 div.directive-<이름>
const DIRECTIVE_TAGS = new Set(["div", "figure", "figcaption", "img", "a", "section", "aside"]);

const directiveDomAttributes = (name, attrs) => {
  const parsed = parseDirectiveAttributes(attrs);
  const tag = DIRECTIVE_TAGS.has(name) ? name : "div";
  const classes = [parsed.class, tag === "div" && name !== "div" ? `directive-${name}` : null].filter(Boolean);
  const dom = {};
  if (classes.length) dom.class = classes.join(" ");
  Object.entries(parsed).forEach(([key, value]) => {
    if (key.startsWith("data-") || ["width", "alt", "title"].includes(key)) dom[key] = value;
  });
  return { tag, dom, parsed };
};

const sourceAttributes = {
  name: { default: "div" },
  fence: { default: ":::" },
  attrs: { default: "" },
};

// ---------------------------------------------------------------------------
// 상자: :::이름{속성} … :::

export const DirectiveContainer = Node.create({
  name: "directiveContainer",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    // tight: 원고에서 상자 안 블록 사이에 빈 줄이 없었다 (목록 항목 안의 :::figure 등). 쓸 때도 빈 줄 없이 잇는다.
    return { ...sourceAttributes, tight: { default: false, rendered: false, parseHTML: () => false } };
  },
  parseHTML() {
    return [
      {
        tag: "[data-directive-container]",
        getAttrs: (el) => ({
          name: el.getAttribute("data-name") || "div",
          fence: el.getAttribute("data-fence") || ":::",
          attrs: el.getAttribute("data-attrs") || "",
        }),
      },
    ];
  },
  renderHTML({ node }) {
    const { name, fence, attrs } = node.attrs;
    const { tag, dom } = directiveDomAttributes(name, attrs);
    // 편집기 안 복사·붙여넣기에서 원래 문법을 되살릴 수 있게 원문 정보를 남긴다
    return [
      tag,
      mergeAttributes(dom, {
        "data-directive-container": "",
        "data-name": name,
        "data-fence": fence,
        "data-attrs": attrs,
        "data-label": containerLabel(name, attrs),
      }),
      0,
    ];
  },
  markdownTokenName: "directiveContainer",
  markdownTokenizer: {
    name: "directiveContainer",
    level: "block",
    start: (src) => lineStartIndex(src, / {0,3}:{3,}[a-zA-Z]/),
    tokenize: (src, _tokens, helper) => {
      const head = readDirectiveHead(src, 3);
      if (!head || head.label !== null) return undefined;
      if (head.name === "toc" && !head.attrs) return undefined;
      // 페이지 블록만 든 :::subpages는 하위 페이지 카드 묶음(SubpageCards)이다. 다른 블록이 섞이면 보통 상자로 지킨다
      if (head.name === "subpages" && readSubpageCards(src, helper)) return undefined;
      // 그림만 든 :::images는 그림 줄(ImageRow)이다. 다른 줄이 섞이면 보통 상자로 지킨다
      if (head.name === "images" && readImageRow(src, helper)) return undefined;
      // 닫는 줄이 없으면 remark-directive(공개 화면)처럼 끝까지가 상자다. 안쪽 상자(:::figure)만 닫고
      // 바깥 상자의 닫는 줄을 빠뜨린 원고가 교재에 있다. 전에는 상자로 읽지 못해 원문 블록이 되었다.
      const end = findContainerEnd(src, head.headEnd, head.fence.length) || { bodyEnd: src.length, end: src.length };
      // 여는 줄을 들여 썼으면 본문 줄에서도 그만큼의 공백을 걷어낸다 (펜스 코드 블록과 같은 규칙)
      const strip = new RegExp(`^ {0,${head.indent}}`, "gm");
      const body = src.slice(head.headEnd, end.bodyEnd).replace(strip, "");
      return {
        type: "directiveContainer",
        raw: src.slice(0, end.end),
        name: head.name,
        fence: head.fence,
        attrs: head.attrs,
        tight: !/\n[ \t]*\n/.test(body.replace(/^\s+|\s+$/g, "")),
        // 목록 안에서는 marked가 문단을 text 토큰으로 돌려준다. 상자 안에서는 블록 문단으로 읽어야 한다.
        // 빈 줄(space 토큰)은 버린다. 닫는 줄 앞 빈 줄(":::div\n\n본문\n\n:::")이 상자 끝의 빈 문단이 되었다.
        tokens: helper
          .blockTokens(body)
          .filter((token) => token.type !== "space")
          .map((token) => (token.type === "text" ? { ...token, type: "paragraph" } : token)),
      };
    },
  },
  addKeyboardShortcuts() {
    return {
      // 상자 마지막의 빈 문단에서 Enter를 누르면 상자 밖으로 나간다
      Enter: () => {
        const { $from, empty } = this.editor.state.selection;
        if (!empty || $from.parent.type.name !== "paragraph" || $from.parent.content.size > 0) return false;
        const container = $from.node(-1);
        if (container?.type.name !== this.name || $from.index(-1) !== container.childCount - 1) return false;
        return this.editor.commands.lift(this.name);
      },
    };
  },
  parseMarkdown: (token, helpers) =>
    helpers.createNode(
      "directiveContainer",
      { name: token.name, fence: token.fence, attrs: token.attrs, tight: Boolean(token.tight) },
      token.tokens?.length ? helpers.parseBlockChildren(token.tokens) : [helpers.createNode("paragraph")]
    ),
  renderMarkdown: (node, helpers) => {
    const { name = "div", attrs = "" } = node.attrs || {};
    // 상자 안에 상자가 있으면 바깥 콜론을 더 길게 쓴다 (같은 길이면 공개 화면에서 안쪽 닫는 줄이 바깥도 닫는다)
    const fence = ":".repeat(containerFenceLength(node));
    // 빈 줄 없던 상자는 빈 줄 없이 잇는다. 목록 항목 안 상자에 빈 줄이 끼면 그 항목이 느슨한 항목(뜻이 다른 목록)이 된다.
    // 문단 다음 문단만은 빈 줄이 있어야 둘로 읽힌다.
    const children = node.content || [];
    const rendered = node.attrs?.tight ? children.map((child) => helpers.renderChildren([child]).replace(/^\n+|\n+$/g, "")) : null;
    const body = rendered
      ? rendered.map((text, index) => (index === 0 ? "" : tightGap(children[index - 1], children[index], rendered[index - 1], text)) + text).join("")
      : helpers.renderChildren(children, "\n\n");
    return `${fence}${name}${attrs}\n${body}\n${fence}`;
  },
});

// ---------------------------------------------------------------------------
// 한 줄 지시문: ::이름[글자]{속성}  (btn-link 버튼, figcaption 등)

export const DirectiveLeaf = Node.create({
  name: "directiveLeaf",
  group: "block",
  content: "inline*",
  defining: true,
  addAttributes() {
    return { ...sourceAttributes, name: { default: "a" }, fence: { default: "::" } };
  },
  parseHTML() {
    return [
      {
        tag: "[data-directive-leaf]",
        getAttrs: (el) => ({ name: el.getAttribute("data-name") || "a", attrs: el.getAttribute("data-attrs") || "" }),
      },
    ];
  },
  renderHTML({ node }) {
    const { name, attrs } = node.attrs;
    const { tag, dom, parsed } = directiveDomAttributes(name, attrs);
    // 링크 버튼은 공개 화면처럼 보이되 편집 중에는 이동하지 않는다(편집기 링크 클릭 비활성)
    if (tag === "a" && parsed.href) dom.href = parsed.href;
    return [tag, mergeAttributes(dom, { "data-directive-leaf": "", "data-name": name, "data-attrs": attrs }), 0];
  },
  markdownTokenName: "directiveLeaf",
  markdownTokenizer: {
    name: "directiveLeaf",
    level: "block",
    start: (src) => lineStartIndex(src, / {0,3}::[a-zA-Z]/),
    tokenize: (src, _tokens, helper) => {
      const head = readDirectiveHead(src, 2);
      // 글자([…])가 없는 한 줄 지시문은 이미지(::img)만 다룬다
      if (!head || head.label === null) return undefined;
      return {
        type: "directiveLeaf",
        raw: src.slice(0, head.headEnd),
        name: head.name,
        attrs: head.attrs,
        tokens: helper.inlineTokens(head.label),
      };
    },
  },
  addKeyboardShortcuts() {
    return {
      // 링크 버튼·캡션은 한 줄이다. Enter를 누르면 나누지 않고 아래에 새 문단을 만든다.
      Enter: () => {
        const { $from } = this.editor.state.selection;
        if ($from.parent.type.name !== this.name) return false;
        const after = $from.after();
        return this.editor.chain().insertContentAt(after, { type: "paragraph" }).setTextSelection(after + 1).run();
      },
    };
  },
  parseMarkdown: (token, helpers) =>
    helpers.createNode(
      "directiveLeaf",
      { name: token.name, fence: "::", attrs: token.attrs },
      helpers.parseInline(token.tokens || [])
    ),
  renderMarkdown: (node, helpers) => {
    const { name = "a", attrs = "" } = node.attrs || {};
    return `::${name}[${helpers.renderChildren(node.content || [])}]${attrs}`;
  },
});

// ---------------------------------------------------------------------------
// 이미지: ::img{src="…" width="…"}

export const DirectiveImage = Node.create({
  name: "directiveImage",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return { attrs: { default: "" } };
  },
  parseHTML() {
    return [{ tag: "img[data-directive-image]", getAttrs: (el) => ({ attrs: el.getAttribute("data-attrs") || "" }) }];
  },
  renderHTML({ node }) {
    const { dom, parsed } = directiveDomAttributes("img", node.attrs.attrs);
    return [
      "img",
      mergeAttributes(dom, {
        src: resolveAssetUrl(parsed.src || ""),
        "data-directive-image": "",
        "data-attrs": node.attrs.attrs,
      }),
    ];
  },
  markdownTokenName: "directiveImage",
  markdownTokenizer: {
    name: "directiveImage",
    level: "block",
    start: (src) => lineStartIndex(src, / {0,3}::img\{/),
    tokenize: (src) => {
      const head = readDirectiveHead(src, 2);
      if (!head || head.name !== "img" || head.label !== null) return undefined;
      return { type: "directiveImage", raw: src.slice(0, head.headEnd), attrs: head.attrs };
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("directiveImage", { attrs: token.attrs }),
  renderMarkdown: (node) => `::img${node.attrs?.attrs || ""}`,
  // 그림을 고른 채 Alt+Enter: 대체 글·너비 입력란으로 간다 (components/DirectiveImageBar.jsx)
  addKeyboardShortcuts() {
    return {
      "Alt-Enter": () => {
        const { selection } = this.editor.state;
        if (!this.editor.isEditable || selection.node?.type !== this.type) return false;
        this.editor.emit("wenote:directive-image-edit", { pos: selection.from });
        return true;
      },
    };
  },
});

// ---------------------------------------------------------------------------
// 하위 페이지 카드: ::subpages{.cards}  (위룸 홈페이지 블록)
// 이 자리에 이 페이지의 하위 페이지를 카드로 보여 준다. 편집기는 editor.storage.subpagesBlock.pages를 그리고
// (위룸이 넣고 "wenote:subpages"를 알린다), 공개 화면은 위룸 readMarkdown이 같은 줄을 카드로 바꾼다.

const SUBPAGES_DEFAULT_ATTRS = "{.cards}";

// storage.onCreate(): 이 페이지 아래에 하위 페이지 만들기, storage.onOpen(id): 그 하위 페이지 열기 (위룸이 준다. 없으면 단추·이동 없음)
const drawSubpages = (dom, storage, editable) => {
  const pages = storage?.pages || [];
  dom.replaceChildren();
  const head = document.createElement("div");
  head.className = "subpages-head";
  head.textContent = "하위 페이지 카드";
  dom.append(head);
  const list = document.createElement("div");
  list.className = "subpages-list";
  if (!pages.length) {
    const empty = document.createElement("p");
    empty.className = "subpages-empty";
    const text = document.createElement("span");
    text.textContent = editable ? "이 페이지 아래에 하위 페이지를 만들면 여기에 카드로 보여요." : "아직 하위 페이지가 없어요.";
    empty.append(text);
    if (editable && storage?.onCreate) {
      const add = document.createElement("button");
      add.type = "button";
      add.className = "subpages-add";
      add.textContent = "+ 하위 페이지 만들기";
      add.addEventListener("mousedown", (event) => event.preventDefault());
      add.addEventListener("click", () => storage.onCreate());
      empty.append(add);
    }
    list.append(empty);
  }
  pages.forEach((page) => {
    // 열 수 있으면 눌러서 그 페이지로 간다 (공개 화면의 카드와 같게)
    const open = storage?.onOpen && page.id;
    const card = document.createElement(open ? "button" : "div");
    card.className = "subpages-card";
    if (open) {
      card.type = "button";
      card.title = `${page.title || "제목 없음"} 열기`;
      card.addEventListener("mousedown", (event) => event.preventDefault());
      card.addEventListener("click", () => storage.onOpen(page.id));
    }
    if (page.iconSrc) {
      const img = document.createElement("img");
      img.src = page.iconSrc;
      img.alt = "";
      card.append(img);
    } else if (page.iconText) {
      const span = document.createElement("span");
      span.className = "subpages-emoji";
      span.textContent = page.iconText;
      card.append(span);
    }
    const title = document.createElement("strong");
    title.textContent = page.title || "제목 없음";
    card.append(title);
    if (page.summary) {
      const summary = document.createElement("span");
      summary.textContent = page.summary;
      card.append(summary);
    }
    list.append(card);
  });
  dom.append(list);
};

export const SubpagesBlock = Node.create({
  name: "subpagesBlock",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return { attrs: { default: SUBPAGES_DEFAULT_ATTRS } };
  },
  addStorage() {
    // pages: [{ id, title, iconSrc?, iconText?, summary? }] — 위룸이 채운다. onCreate·onOpen도 위룸이 준다(drawSubpages)
    return { pages: [], onCreate: null, onOpen: null };
  },
  parseHTML() {
    return [{ tag: "div[data-subpages]", getAttrs: (el) => ({ attrs: el.getAttribute("data-attrs") || SUBPAGES_DEFAULT_ATTRS }) }];
  },
  renderHTML({ node }) {
    return ["div", { "data-subpages": "", class: "subpages-block", "data-attrs": node.attrs.attrs }, "하위 페이지 카드"];
  },
  addNodeView() {
    return ({ editor }) => {
      const dom = document.createElement("div");
      dom.className = "subpages-block";
      dom.setAttribute("data-subpages", "");
      dom.contentEditable = "false";
      const draw = () => drawSubpages(dom, editor.storage.subpagesBlock, editor.isEditable);
      draw();
      editor.on("wenote:subpages", draw);
      return { dom, ignoreMutation: () => true, destroy: () => editor.off("wenote:subpages", draw) };
    };
  },
  markdownTokenName: "subpagesBlock",
  markdownTokenizer: {
    name: "subpagesBlock",
    level: "block",
    start: (src) => lineStartIndex(src, / {0,3}::subpages(?:\{|[ \t]*(?:\n|$))/),
    tokenize: (src) => {
      const head = readDirectiveHead(src, 2);
      if (!head || head.name !== "subpages" || head.label !== null) return undefined;
      return { type: "subpagesBlock", raw: src.slice(0, head.headEnd), attrs: head.attrs || SUBPAGES_DEFAULT_ATTRS };
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("subpagesBlock", { attrs: token.attrs || SUBPAGES_DEFAULT_ATTRS }),
  renderMarkdown: (node) => `::subpages${node.attrs?.attrs || SUBPAGES_DEFAULT_ATTRS}`,
});

// ---------------------------------------------------------------------------
// 하위 페이지 카드 묶음: :::subpages{.cards} … :::  (위룸 홈페이지 블록, 10/27 요청 피드백)
// 묶음 안에 넣은 페이지만 카드가 된다. 안에는 페이지 블록(위룸 페이지 링크 한 줄짜리 문단)만 둔다:
//
//   :::subpages{.cards}
//   [소개](/room/abc123)
//
//   [일정](/room/def456)
//   :::
//
// 페이지 블록은 보통 블록처럼 끌어다 묶음에 넣거나 빼낸다(blockMove.js). 묶음 아래 '+ 새 페이지'는 쓰는 곳(위룸)이
// 이 페이지 아래에 새 페이지를 만들고 그 링크를 묶음 끝에 넣는다(storage.onCreate). 공개 화면은 위룸 readMarkdown이
// 묶음 안 링크를 카드로 바꾼다(공개하지 않은 페이지는 빠진다).
// 예전 '::subpages{.cards}' 한 줄(SubpagesBlock, 하위 페이지가 저절로 다 들어감)은 그대로 읽고, 위룸이 편집 화면에서
// 처음 열 때 그때의 하위 페이지로 채운 묶음으로 바꾼다(subpageCards.js legacySubpagesToCards).

/** 묶음에 넣을 수 있는 블록: 링크 하나뿐인 문단 (페이지 블록). 어떤 주소가 페이지인지는 쓰는 곳이 가린다 */
export const isLinkParagraph = (node) =>
  node?.type?.name === "paragraph" && node.childCount === 1 && node.firstChild.isText && node.firstChild.marks.some((mark) => mark.type.name === "link");

/** :::subpages 상자로 읽을 수 있으면 토큰, 아니면 undefined (안에 문단이 아닌 블록이 있으면 보통 상자로 지킨다) */
const readSubpageCards = (src, helper) => {
  const head = readDirectiveHead(src, 3);
  if (!head || head.name !== "subpages" || head.label !== null) return undefined;
  const end = findContainerEnd(src, head.headEnd, head.fence.length);
  if (!end) return undefined;
  const strip = new RegExp(`^ {0,${head.indent}}`, "gm");
  const tokens = helper
    .blockTokens(src.slice(head.headEnd, end.bodyEnd).replace(strip, ""))
    .filter((token) => token.type !== "space")
    .map((token) => (token.type === "text" ? { ...token, type: "paragraph" } : token));
  if (tokens.some((token) => token.type !== "paragraph")) return undefined;
  return { type: "subpageCards", raw: src.slice(0, end.end), fence: head.fence, attrs: head.attrs || SUBPAGES_DEFAULT_ATTRS, tokens };
};

const SUBPAGE_CARDS_EMPTY = "페이지 블록을 이 묶음으로 끌어 오거나, 아래 + 로 새 페이지를 더하세요. 묶음에 넣은 페이지만 카드로 보여요.";

export const SubpageCards = Node.create({
  name: "subpageCards",
  group: "block",
  content: "paragraph*",
  defining: true,
  isolating: true,
  addAttributes() {
    return { fence: { default: ":::" }, attrs: { default: SUBPAGES_DEFAULT_ATTRS } };
  },
  addStorage() {
    // onCreate(insertLink): 이 페이지 아래에 새 페이지를 만들고 insertLink({ href, title })를 부른다 (위룸이 준다. 없으면 + 단추 없음)
    return { onCreate: null };
  },
  parseHTML() {
    return [{ tag: "div[data-subpage-cards]", getAttrs: (el) => ({ attrs: el.getAttribute("data-attrs") || SUBPAGES_DEFAULT_ATTRS }) }];
  },
  renderHTML({ node }) {
    return ["div", { "data-subpage-cards": "", class: "subpage-cards", "data-attrs": node.attrs.attrs }, 0];
  },
  addNodeView() {
    return ({ editor, node, getPos }) => {
      let current = node;
      const dom = document.createElement("div");
      dom.className = "subpage-cards";
      dom.setAttribute("data-subpage-cards", "");
      const head = document.createElement("div");
      head.className = "subpage-cards-head";
      head.contentEditable = "false";
      head.textContent = "하위 페이지 카드";
      const content = document.createElement("div");
      content.className = "subpage-cards-list";
      const foot = document.createElement("div");
      foot.className = "subpage-cards-foot";
      foot.contentEditable = "false";
      dom.append(head, content, foot);
      const draw = () => {
        dom.classList.toggle("is-empty", current.childCount === 0);
        foot.replaceChildren();
        const editable = editor.isEditable;
        if (!current.childCount) {
          const empty = document.createElement("p");
          empty.className = "subpage-cards-empty";
          empty.textContent = editable ? SUBPAGE_CARDS_EMPTY : "아직 넣은 페이지가 없어요.";
          foot.append(empty);
        }
        const onCreate = editor.storage.subpageCards?.onCreate;
        if (editable && onCreate) {
          const add = document.createElement("button");
          add.type = "button";
          add.className = "subpage-cards-add";
          add.title = "이 페이지 아래에 새 페이지를 만들고 이 묶음에 넣기";
          add.innerHTML = `${PLUS_ICON}<span>새 페이지</span>`;
          add.addEventListener("mousedown", (event) => event.preventDefault());
          add.addEventListener("click", () => {
            onCreate(({ href, title }) => {
              const pos = typeof getPos === "function" ? getPos() : null;
              const target = pos == null ? null : editor.state.doc.nodeAt(pos);
              if (!target || target.type.name !== "subpageCards") return;
              const { schema } = editor.state;
              const link = schema.nodes.paragraph.create(null, schema.text(title || "제목 없음", [schema.marks.link.create({ href })]));
              const tr = editor.state.tr.insert(pos + target.nodeSize - 1, link);
              editor.view.dispatch(tr);
            });
          });
          foot.append(add);
        }
      };
      draw();
      editor.on("wenote:subpages", draw);
      return {
        dom,
        contentDOM: content,
        update: (next) => {
          if (next.type !== current.type) return false;
          current = next;
          draw();
          return true;
        },
        stopEvent: (event) => foot.contains(event.target),
        ignoreMutation: (mutation) => mutation.type !== "selection" && !content.contains(mutation.target),
        destroy: () => editor.off("wenote:subpages", draw),
      };
    };
  },
  addKeyboardShortcuts() {
    const inCards = () => {
      const { $from, empty } = this.editor.state.selection;
      return empty && $from.depth >= 2 && $from.node(-1).type.name === this.name ? $from : null;
    };
    return {
      // 카드 줄에서 Enter: 묶음 아래로 나가 새 줄 (묶음 안에는 페이지 블록만 둔다)
      Enter: () => {
        if (slashMenuKey.getState(this.editor.state)?.active) return false;
        const $from = inCards();
        if (!$from) return false;
        const after = $from.after(-1);
        return this.editor
          .chain()
          .command(({ tr, state }) => {
            tr.insert(after, state.schema.nodes.paragraph.create());
            tr.setSelection(TextSelection.create(tr.doc, after + 1));
            return true;
          })
          .scrollIntoView()
          .run();
      },
      // 빈 줄 또는 줄 맨 앞에서 Backspace: 그 줄을 묶음에서 뺀다 (빈 줄은 지우고, 글이 있으면 묶음 위로 꺼낸다)
      Backspace: () => {
        const $from = inCards();
        if (!$from || $from.parentOffset !== 0) return false;
        const cards = $from.node(-1);
        const cardsPos = $from.before(-1);
        const line = $from.parent;
        const from = $from.before();
        return this.editor
          .chain()
          .command(({ tr }) => {
            tr.delete(from, from + line.nodeSize);
            if (line.content.size) {
              tr.insert(cardsPos, line);
              tr.setSelection(TextSelection.create(tr.doc, cardsPos + 1));
            } else if (cards.childCount > 1) {
              tr.setSelection(TextSelection.near(tr.doc.resolve(Math.max(cardsPos + 1, from - 1)), -1));
            } else {
              tr.setSelection(TextSelection.near(tr.doc.resolve(cardsPos), -1));
            }
            return true;
          })
          .run();
      },
    };
  },
  markdownTokenName: "subpageCards",
  markdownTokenizer: {
    name: "subpageCards",
    level: "block",
    start: (src) => lineStartIndex(src, / {0,3}:{3,}subpages(?:\{|[ \t]*(?:\n|$))/),
    tokenize: (src, _tokens, helper) => readSubpageCards(src, helper),
  },
  parseMarkdown: (token, helpers) =>
    helpers.createNode("subpageCards", { fence: token.fence, attrs: token.attrs || SUBPAGES_DEFAULT_ATTRS }, token.tokens?.length ? helpers.parseBlockChildren(token.tokens) : []),
  renderMarkdown: (node, helpers) => {
    const fence = String(node.attrs?.fence || ":::");
    const body = (node.content || []).length ? `${helpers.renderChildren(node.content, "\n\n")}\n` : "";
    return `${fence}subpages${node.attrs?.attrs || SUBPAGES_DEFAULT_ATTRS}\n${body}${fence}`;
  },
});

// Heroicons outline plus
const PLUS_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4.5v15m7.5-7.5h-15"/></svg>';

// ---------------------------------------------------------------------------
// 일정 블록: ::calendar{page="<일정 번호>"}  (위룸 위니브룸, 직원 일정)
// 노트 안 이 자리에 달력을 그린다. 편집기는 빈 상자(data-calendar-block)만 만들고 "wenote:embeds"를 알린다.
// 달력은 쓰는 곳(위룸)이 그 상자에 그린다(React portal). 공개 화면·내보내기에서는 그리지 않는다.

const CALENDAR_ID = /(?:^|[\s{])page="?([a-z0-9]{6,32})"?/;

export const CalendarBlock = Node.create({
  name: "calendarBlock",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return { page: { default: "" } };
  },
  parseHTML() {
    return [{ tag: "div[data-calendar-block]", getAttrs: (el) => ({ page: el.getAttribute("data-page") || "" }) }];
  },
  renderHTML({ node }) {
    return ["div", { "data-calendar-block": "", class: "calendar-block", "data-page": node.attrs.page }, "일정"];
  },
  addNodeView() {
    return ({ editor, node }) => {
      const dom = document.createElement("div");
      dom.className = "calendar-block";
      dom.setAttribute("data-calendar-block", "");
      dom.setAttribute("data-page", node.attrs.page);
      dom.contentEditable = "false";
      // 그린 쪽이 상자를 찾도록 알린다 (노드 뷰가 만들어지는 중이라 다음 차례에)
      const announce = () => !editor.isDestroyed && editor.emit("wenote:embeds");
      queueMicrotask(announce);
      return {
        dom,
        // 달력 안의 입력·단추는 편집기가 가로채지 않는다
        stopEvent: (event) => !(event.type === "dragstart" && event.target === dom) && event.target !== dom,
        ignoreMutation: () => true,
        update: (next) => next.type.name === "calendarBlock" && next.attrs.page === node.attrs.page,
        destroy: () => queueMicrotask(announce),
      };
    };
  },
  markdownTokenName: "calendarBlock",
  markdownTokenizer: {
    name: "calendarBlock",
    level: "block",
    start: (src) => lineStartIndex(src, / {0,3}::calendar\{/),
    tokenize: (src) => {
      const head = readDirectiveHead(src, 2);
      if (!head || head.name !== "calendar" || head.label !== null) return undefined;
      const page = head.attrs.match(CALENDAR_ID)?.[1];
      if (!page) return undefined;
      return { type: "calendarBlock", raw: src.slice(0, head.headEnd), page };
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("calendarBlock", { page: token.page }),
  renderMarkdown: (node) => `::calendar{page="${node.attrs?.page || ""}"}`,
});

// ---------------------------------------------------------------------------
// 목록 블록: ::db{page="<목록 페이지 번호>"}  (위룸 목록(DB)을 노트 안에 끼워 보기)
// 일정 블록과 같다: 편집기는 빈 상자(data-db-block)만 만들고 "wenote:embeds"를 알리며, 표는 쓰는 곳(위룸)이 그린다(React portal).
// 공개 화면은 위룸 readMarkdown이 (함께 공개한 목록이면) 그 목록으로 가는 링크로 그린다.

export const DbBlock = Node.create({
  name: "dbBlock",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return { page: { default: "" } };
  },
  parseHTML() {
    return [{ tag: "div[data-db-block]", getAttrs: (el) => ({ page: el.getAttribute("data-page") || "" }) }];
  },
  renderHTML({ node }) {
    return ["div", { "data-db-block": "", class: "db-block", "data-page": node.attrs.page }, "목록"];
  },
  addNodeView() {
    return ({ editor, node }) => {
      const dom = document.createElement("div");
      dom.className = "db-block";
      dom.setAttribute("data-db-block", "");
      dom.setAttribute("data-page", node.attrs.page);
      dom.contentEditable = "false";
      const announce = () => !editor.isDestroyed && editor.emit("wenote:embeds");
      queueMicrotask(announce);
      return {
        dom,
        // 표 안의 입력·단추·끌기는 편집기가 가로채지 않는다 (상자 자체를 끄는 것만 블록 옮기기)
        stopEvent: (event) => !(event.type === "dragstart" && event.target === dom) && event.target !== dom,
        ignoreMutation: () => true,
        update: (next) => next.type.name === "dbBlock" && next.attrs.page === node.attrs.page,
        destroy: () => queueMicrotask(announce),
      };
    };
  },
  markdownTokenName: "dbBlock",
  markdownTokenizer: {
    name: "dbBlock",
    level: "block",
    start: (src) => lineStartIndex(src, / {0,3}::db\{/),
    tokenize: (src) => {
      const head = readDirectiveHead(src, 2);
      if (!head || head.name !== "db" || head.label !== null) return undefined;
      const page = head.attrs.match(CALENDAR_ID)?.[1];
      if (!page) return undefined;
      return { type: "dbBlock", raw: src.slice(0, head.headEnd), page };
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("dbBlock", { page: token.page }),
  renderMarkdown: (node) => `::db{page="${node.attrs?.page || ""}"}`,
});

// ---------------------------------------------------------------------------
// 토글(접는 블록): :::toggle[제목] … :::  (위룸)
// 첫 줄(toggleSummary)은 늘 보이는 제목이고, 그 아래 블록들은 화살표를 눌러 펴고 접는다. 편 상태는 저장하지 않는다
// (보는 사람마다 다르다). 공개 화면은 위룸 readMarkdown이 <details><summary>로 그린다.
// 제목이 없는 ":::toggle"은 이 블록이 아니다(보통 상자로 읽는다). 슬래시 메뉴는 늘 ":::toggle[…]"로 쓴다.

export const ToggleSummary = Node.create({
  name: "toggleSummary",
  content: "inline*",
  defining: true,
  parseHTML() {
    return [{ tag: "div[data-toggle-summary]" }];
  },
  renderHTML() {
    return ["div", { "data-toggle-summary": "", class: "toggle-summary" }, 0];
  },
});

/** 토글 밑 블록이 빈 문단 하나뿐인가 (막 넣은 토글: 편 채로 보인다) */
const isEmptyToggleBody = (node) => node.childCount === 2 && node.child(1).type.name === "paragraph" && node.child(1).content.size === 0;

export const ToggleBlock = Node.create({
  name: "toggleBlock",
  group: "block",
  content: "toggleSummary block+",
  defining: true,
  addAttributes() {
    return { fence: { default: ":::" }, attrs: { default: "" } };
  },
  parseHTML() {
    return [{ tag: "div[data-toggle-block]", getAttrs: (el) => ({ attrs: el.getAttribute("data-attrs") || "" }) }];
  },
  renderHTML({ node }) {
    return ["div", { "data-toggle-block": "", class: "toggle-block", "data-attrs": node.attrs.attrs }, 0];
  },
  addNodeView() {
    return ({ editor, node, getPos }) => {
      let current = node;
      let open = isEmptyToggleBody(node);
      const dom = document.createElement("div");
      dom.className = "toggle-block";
      dom.setAttribute("data-toggle-block", "");
      const arrow = document.createElement("button");
      arrow.type = "button";
      arrow.className = "toggle-arrow";
      arrow.contentEditable = "false";
      const content = document.createElement("div");
      content.className = "toggle-content";
      dom.append(arrow, content);
      const apply = () => {
        dom.classList.toggle("is-open", open);
        arrow.setAttribute("aria-expanded", String(open));
        arrow.setAttribute("aria-label", open ? "접기" : "펼치기");
      };
      apply();
      // 누를 때 편집기 커서를 옮기지 않는다
      arrow.addEventListener("mousedown", (event) => event.preventDefault());
      arrow.addEventListener("click", (event) => {
        event.preventDefault();
        open = !open;
        apply();
      });
      // 접힌 안쪽으로 커서가 들어가면(화살표 키·찾기·Enter) 편다
      const reveal = () => {
        if (open || typeof getPos !== "function") return;
        const pos = getPos();
        if (pos == null) return;
        const { from } = editor.state.selection;
        const bodyStart = pos + 1 + current.firstChild.nodeSize;
        if (from > bodyStart && from < pos + current.nodeSize) {
          open = true;
          apply();
        }
      };
      editor.on("selectionUpdate", reveal);
      return {
        dom,
        contentDOM: content,
        update: (next) => {
          if (next.type !== current.type) return false;
          current = next;
          return true;
        },
        stopEvent: (event) => arrow.contains(event.target),
        ignoreMutation: (mutation) => mutation.type !== "selection" && !content.contains(mutation.target),
        destroy: () => editor.off("selectionUpdate", reveal),
      };
    };
  },
  markdownTokenName: "toggleBlock",
  markdownTokenizer: {
    name: "toggleBlock",
    level: "block",
    start: (src) => lineStartIndex(src, / {0,3}:{3,}toggle\[/),
    tokenize: (src, _tokens, helper) => {
      const head = readDirectiveHead(src, 3);
      if (!head || head.name !== "toggle" || head.label === null) return undefined;
      const end = findContainerEnd(src, head.headEnd, head.fence.length) || { bodyEnd: src.length, end: src.length };
      const strip = new RegExp(`^ {0,${head.indent}}`, "gm");
      const body = src.slice(head.headEnd, end.bodyEnd).replace(strip, "");
      return {
        type: "toggleBlock",
        raw: src.slice(0, end.end),
        fence: head.fence,
        attrs: head.attrs,
        summary: helper.inlineTokens(head.label),
        tokens: helper
          .blockTokens(body)
          .filter((token) => token.type !== "space")
          .map((token) => (token.type === "text" ? { ...token, type: "paragraph" } : token)),
      };
    },
  },
  parseMarkdown: (token, helpers) => {
    const body = token.tokens?.length ? helpers.parseBlockChildren(token.tokens) : [];
    return helpers.createNode("toggleBlock", { fence: token.fence, attrs: token.attrs }, [
      helpers.createNode("toggleSummary", null, helpers.parseInline(token.summary || [])),
      ...(body.length ? body : [helpers.createNode("paragraph")]),
    ]);
  },
  renderMarkdown: (node, helpers) => {
    const [summary, ...body] = node.content || [];
    const fence = ":".repeat(containerFenceLength(node));
    // 제목 글의 대괄호는 변환기가 \[ \]로 쓴다 (제목이 거기서 끝나지 않는다)
    const label = summary ? helpers.renderChildren(summary.content || []) : "";
    return `${fence}toggle[${label}]${node.attrs?.attrs || ""}\n${helpers.renderChildren(body, "\n\n")}\n${fence}`;
  },
});

// ---------------------------------------------------------------------------
// 교재의 접는 블록: <details> 줄 · <summary>제목</summary> 줄 · 안쪽 마크다운 · </details> 줄 (2026-12-03)
// 대표: "교안 편집에서 접었다 펴는 details도 1개가 더 생긴다" — 전에는 여는 두 줄과 닫는 줄이 원문 블록 두 개로 갈라져 보였다.
// 위룸 토글(ToggleBlock)과 같은 노드·키·모양을 쓰고, 읽고 쓰는 문법만 교재 원고(공개 화면·PDF가 이미 읽는 <details>)로 둔다.
// 제목은 글자만 둔다(HTML 안이라 마크다운 표시 기호가 \로 바뀌면 화면에 보인다). 제목에 태그가 있거나 닫는 줄이 없으면 원문 블록 그대로.

// 줄 끝은 \n과 \r\n 모두 받는다 (위니버시티에 CRLF로 올라간 절이 있다. 12/3 just-markdown 01-4)
const DETAILS_OPEN = /^( {0,3})<details((?:\s+[a-zA-Z][\w-]*(?:="[^"<>\r\n]*")?)*)\s*>[ \t]*\r?\n/i;
const SUMMARY_LINE = /^[ \t]*<summary>([^<\r\n]*)<\/summary>[ \t]*(?:\r?\n|$)/i;
const HTML_TEXT_ENTITIES = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&#39;": "'" };

/** <details> 블록을 읽는다: { raw, attrs, summary, body } 또는 null. 안쪽의 겹친 <details>와 코드 울타리 안 줄은 건너뛴다 */
export const readDetailsBlock = (src) => {
  const open = DETAILS_OPEN.exec(src);
  if (!open) return null;
  const rest = src.slice(open[0].length);
  const summary = SUMMARY_LINE.exec(rest);
  if (!summary) return null;
  const indent = open[1].length;
  let offset = open[0].length + summary[0].length;
  const lines = src.slice(offset).split("\n");
  const body = [];
  let depth = 0;
  let fence = null;
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const fenceMark = /^\s*(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (fenceMark && fenceMark[0] === fence[0] && fenceMark.length >= fence.length) fence = null;
    } else if (fenceMark) {
      fence = fenceMark;
    } else if (/^\s*<details[\s>]/i.test(line) && !/<\/details>/i.test(line)) {
      depth += 1;
    } else if (/^\s*<\/details>\s*$/i.test(line)) {
      if (!depth) {
        const end = offset + line.length + (index < lines.length - 1 ? 1 : 0);
        const strip = new RegExp(`^ {0,${indent}}`, "gm");
        return { raw: src.slice(0, end), attrs: open[2] || "", summary: summary[1], body: body.join("\n").replace(strip, "") };
      }
      depth -= 1;
    }
    body.push(line);
    offset += line.length + 1;
  }
  return null;
};

const textOfJson = (node) => (node?.text || "") + (node?.content || []).map(textOfJson).join("");
const escapeHtmlText = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const DetailsToggleBlock = ToggleBlock.extend({
  addAttributes() {
    // details: 교재 문법(<details>)으로 쓰는 토글. 울타리(:::)가 없어 바깥 상자의 콜론 수에 더하지 않는다 (containerFenceLength)
    return { ...this.parent?.(), details: { default: true } };
  },
  markdownTokenName: "toggleBlock",
  markdownTokenizer: {
    name: "toggleBlock",
    level: "block",
    start: (src) => lineStartIndex(src, / {0,3}<details[\s>]/i),
    tokenize: (src, _tokens, helper) => {
      const block = readDetailsBlock(src);
      if (!block) return undefined;
      return {
        type: "toggleBlock",
        raw: block.raw,
        attrs: block.attrs,
        summary: block.summary.replace(/&(?:amp|lt|gt|quot|#39);/g, (entity) => HTML_TEXT_ENTITIES[entity]).trim(),
        tokens: helper
          .blockTokens(block.body)
          .filter((token) => token.type !== "space")
          .map((token) => (token.type === "text" ? { ...token, type: "paragraph" } : token)),
      };
    },
  },
  parseMarkdown: (token, helpers) => {
    const body = token.tokens?.length ? helpers.parseBlockChildren(token.tokens) : [];
    return helpers.createNode("toggleBlock", { attrs: token.attrs, details: true }, [
      helpers.createNode("toggleSummary", null, token.summary ? [helpers.createTextNode(token.summary)] : []),
      ...(body.length ? body : [helpers.createNode("paragraph")]),
    ]);
  },
  renderMarkdown: (node, helpers) => {
    const [summary, ...body] = node.content || [];
    // 제목과 안쪽 사이 빈 줄: 공개 화면(remark)이 안쪽을 HTML이 아니라 마크다운으로 읽는다
    return `<details${node.attrs?.attrs || ""}>\n<summary>${escapeHtmlText(textOfJson(summary).trim())}</summary>\n\n${helpers.renderChildren(body, "\n\n")}\n</details>`;
  },
});

/**
 * 토글 안쪽에서 꺼낼 블록들: { pos(토글 위치), toggle, from, to(안쪽 블록 번호, to는 포함 안 함) }. 꺼낼 것이 없으면 null.
 * 커서가 든 토글 바로 안쪽 글 줄(문단·제목)부터 선택 끝이 든 블록까지. 목록·코드·표 안이면 그쪽 키에 맡긴다.
 */
export const toggleLiftRange = (state) => {
  const { $from, $to } = state.selection;
  const parent = $from.parent;
  if (!parent.isTextblock || parent.type.spec.code || $from.depth < 2) return null;
  const depth = $from.depth - 1;
  const toggle = $from.node(depth);
  const from = $from.index(depth);
  if (toggle.type.name !== "toggleBlock" || from === 0) return null;
  const pos = $from.before(depth);
  // 선택 끝이 같은 토글 안이 아니면 꺼내지 않는다
  if ($to.depth < depth || $to.before(depth) !== pos) return null;
  return { pos, toggle, from, to: $to.index(depth) + 1 };
};

/**
 * 토글 안쪽 블록을 토글 바로 아래로 꺼내는 트랜잭션 (Shift+Tab, 안쪽 첫 줄 맨 앞 Backspace). 커서·선택은 꺼낸 블록 안 같은 자리에 둔다.
 * 안쪽 블록을 모두 꺼내면 토글에는 빈 줄 하나를 남긴다 (토글은 안쪽 블록이 있어야 한다).
 */
export const liftFromToggle = (state, range) => {
  const { pos, toggle, from, to } = range;
  const tr = state.tr;
  let start = pos + 1;
  for (let index = 0; index < from; index += 1) start += toggle.child(index).nodeSize;
  let end = start;
  for (let index = from; index < to; index += 1) end += toggle.child(index).nodeSize;
  const moved = state.doc.slice(start, end).content;
  const keepEmpty = from === 1 && to === toggle.childCount;
  const toggleEnd = pos + toggle.nodeSize;
  tr.insert(toggleEnd, moved);
  if (keepEmpty) tr.replaceWith(start, end, state.schema.nodes.paragraph.create());
  else tr.delete(start, end);
  // 꺼낸 블록 안의 자리 p는 토글 끝 뒤로 옮겨진 뒤, 앞에서 지운 만큼 당겨진다
  const shift = toggleEnd - end + (keepEmpty ? 2 : 0);
  const { anchor, head } = state.selection;
  tr.setSelection(TextSelection.create(tr.doc, anchor + shift, head + shift));
  return tr.scrollIntoView();
};

/** 토글 안쪽 첫 줄 맨 앞 Backspace: 그 줄을 토글 밖으로 꺼내는 트랜잭션. 아니면 null (평소 Backspace) */
export const toggleBackspaceLift = (state) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parentOffset !== 0) return null;
  const range = toggleLiftRange(state);
  return range && range.from === 1 ? liftFromToggle(state, range) : null;
};

/**
 * 토글 바로 아래 글 줄(문단·제목)에서 Tab: 그 줄을 위 토글 안쪽 맨 끝에 넣는 트랜잭션 (Shift+Tab으로 꺼낸 것을 되돌린다). 아니면 null.
 * 막 넣은 토글의 빈 안쪽 줄은 그 줄로 바꾼다.
 */
export const sinkIntoToggle = (state) => {
  const { $from, $to } = state.selection;
  const parent = $from.parent;
  if (!parent.isTextblock || parent.type.spec.code || !$from.sameParent($to) || $from.depth < 1) return null;
  const index = $from.index($from.depth - 1);
  if (index === 0) return null;
  const container = $from.node($from.depth - 1);
  const before = container.child(index - 1);
  if (before.type.name !== "toggleBlock") return null;
  const blockPos = $from.before();
  const togglePos = blockPos - before.nodeSize;
  const replaceEmpty = isEmptyToggleBody(before);
  // 넣을 자리: 토글 안쪽 끝(빈 안쪽 줄이면 그 줄 자리)
  const insertAt = togglePos + before.nodeSize - 1 - (replaceEmpty ? before.lastChild.nodeSize : 0);
  const tr = state.tr;
  tr.delete(blockPos, blockPos + parent.nodeSize);
  // 빈 줄을 지운 뒤 넣으면 잠깐 빈 토글을 채우려고 빈 줄이 다시 생긴다. 한 번에 바꾼다
  if (replaceEmpty) tr.replaceWith(insertAt, insertAt + before.lastChild.nodeSize, parent);
  else tr.insert(insertAt, parent);
  const shift = insertAt - blockPos;
  const { anchor, head } = state.selection;
  tr.setSelection(TextSelection.create(tr.doc, anchor + shift, head + shift));
  return tr.scrollIntoView();
};

// 토글 키: 제목에서 Enter·Backspace, 안쪽 마지막 빈 줄에서 Enter. 기본 키(문단 합치기 등)보다 먼저 받아야 하므로
// 노드가 아니라 우선순위 높은 확장으로 둔다 (노드의 우선순위를 올리면 스키마 순서가 바뀐다).
export const ToggleKeys = Extension.create({
  name: "toggleKeys",
  priority: 1000,
  addKeyboardShortcuts() {
    const summaryType = () => this.editor.schema.nodes.toggleSummary;
    return {
      // 제목에서 Enter: 커서 뒤 글을 안쪽 첫 줄로 내리고 그리로 간다 (접혀 있으면 편다). 제목 맨 앞이면 위에 빈 줄을 만든다
      Enter: () => {
        const { state } = this.editor;
        // 슬래시 메뉴가 열려 있으면 메뉴가 Enter를 받는다
        if (slashMenuKey.getState(state)?.active) return false;
        const { $from, empty } = state.selection;
        if ($from.parent.type === summaryType()) {
          if (!empty) return true;
          const toggle = $from.node(-1);
          const togglePos = $from.before(-1);
          // 글이 있는 제목의 맨 앞: 토글 위에 빈 줄을 만든다 (커서는 제목에 그대로)
          if ($from.parentOffset === 0 && $from.parent.content.size) {
            return this.editor
              .chain()
              .command(({ tr }) => {
                tr.insert(togglePos, state.schema.nodes.paragraph.create());
                return true;
              })
              .run();
          }
          const rest = $from.parent.content.cut($from.parentOffset);
          return this.editor
            .chain()
            .command(({ tr }) => {
              tr.delete($from.pos, $from.end());
              const bodyStart = togglePos + 1 + tr.doc.nodeAt(togglePos).firstChild.nodeSize;
              const first = toggle.child(1);
              if (!rest.size && first.type.name === "paragraph" && !first.content.size) {
                tr.setSelection(TextSelection.create(tr.doc, bodyStart + 1));
              } else {
                tr.insert(bodyStart, state.schema.nodes.paragraph.create(null, rest));
                tr.setSelection(TextSelection.create(tr.doc, bodyStart + 1));
              }
              return true;
            })
            .scrollIntoView()
            .run();
        }
        // 토글 안 마지막 빈 줄에서 Enter: 토글 밖 다음 줄로 나간다
        const toggle = $from.node(-1);
        if (!empty || toggle?.type.name !== "toggleBlock" || $from.parent.type.name !== "paragraph" || $from.parent.content.size) return false;
        if ($from.index(-1) !== toggle.childCount - 1) return false;
        const togglePos = $from.before(-1);
        return this.editor
          .chain()
          .command(({ tr }) => {
            // 안쪽 블록이 그 빈 줄 하나뿐이면 남겨 두고(토글은 안쪽 블록이 있어야 한다) 밖에 새 줄만 만든다
            if (toggle.childCount > 2) tr.delete($from.before(), $from.after());
            const after = togglePos + tr.doc.nodeAt(togglePos).nodeSize;
            tr.insert(after, state.schema.nodes.paragraph.create());
            tr.setSelection(TextSelection.create(tr.doc, after + 1));
            return true;
          })
          .scrollIntoView()
          .run();
      },
      // 토글 안쪽에서 Shift+Tab: 커서가 든 블록(고른 블록들)을 토글 바로 아래로 꺼낸다 (한 단계 바깥으로)
      // 목록 항목·코드 블록 안이면 그쪽 Shift+Tab(항목 꺼내기·내어쓰기)이 먼저다
      // 블록을 통째로 골랐으면 blockIndent.js가 받는다 (토글은 통째 블록 하나다)
      "Shift-Tab": () => {
        const { editor } = this;
        if (!editor.isEditable || selectedRows(editor.state)) return false;
        const range = toggleLiftRange(editor.state);
        if (!range) return false;
        editor.view.dispatch(liftFromToggle(editor.state, range));
        return true;
      },
      // 토글 바로 아래 줄에서 Tab: 그 줄을 토글 안쪽 맨 끝으로 넣는다 (Shift+Tab의 반대)
      Tab: () => {
        const { editor } = this;
        if (!editor.isEditable || selectedRows(editor.state) || slashMenuKey.getState(editor.state)?.active) return false;
        const tr = sinkIntoToggle(editor.state);
        if (!tr) return false;
        editor.view.dispatch(tr);
        return true;
      },
      // 제목 맨 앞에서 Backspace: 토글을 풀어 제목은 문단으로, 안쪽 블록은 그 아래로 둔다
      // 안쪽 첫 줄 맨 앞에서 Backspace: 제목에 붙이지 않고 그 줄을 토글 밖(바로 아래)으로 꺼낸다 (Shift+Tab과 같다)
      Backspace: () => {
        const { state } = this.editor;
        const lifted = toggleBackspaceLift(state);
        if (lifted) {
          this.editor.view.dispatch(lifted);
          return true;
        }
        const { $from, empty } = state.selection;
        if (!empty || $from.parent.type !== summaryType() || $from.parentOffset !== 0) return false;
        const toggle = $from.node(-1);
        const togglePos = $from.before(-1);
        const body = [];
        toggle.forEach((child, _offset, index) => {
          if (index > 0 && !(isEmptyToggleBody(toggle) && index === 1)) body.push(child);
        });
        return this.editor
          .chain()
          .command(({ tr }) => {
            tr.replaceWith(togglePos, togglePos + toggle.nodeSize, [state.schema.nodes.paragraph.create(null, $from.parent.content), ...body]);
            tr.setSelection(TextSelection.create(tr.doc, togglePos + 1));
            return true;
          })
          .run();
      },
    };
  },
});

// ---------------------------------------------------------------------------
// 그림 줄: 그림 여러 장을 한 줄에 나란히 (위룸)
//   :::images
//   ![첫 그림](a.png)
//
//   ![둘째 그림](b.png)
//   :::
// 그림을 다른 그림의 왼쪽·오른쪽 끝으로 끌어 놓으면 생긴다 (blockMove.js moveImageBeside). 한 줄에 IMAGE_ROW_MAX장까지,
// 폭은 똑같이 나눈다(그림에 정한 폭은 줄 밖에서만 쓴다). 줄에 그림이 한 장만 남으면 줄을 풀어 보통 그림으로 둔다.
// 공개 화면은 위룸 readMarkdown이 div.directive-images로 그린다. 서식을 모르는 곳(GitHub)에서는 그림이 위아래로 보인다.

// 그림 한 줄: ![설명](주소 "캡션") 또는 <img …> (크기 있는 그림)
const IMAGE_LINE = /^\s*(?:!\[[^\n]*\]\([^\n]*\)|<img\b[^\n]*>)\s*$/i;

/** :::images 상자로 읽을 수 있으면 토큰, 아니면 undefined (그림 줄이 아닌 줄이 있으면 보통 상자로 지킨다) */
const readImageRow = (src, helper) => {
  const head = readDirectiveHead(src, 3);
  if (!head || head.name !== "images" || head.label !== null || head.attrs) return undefined;
  const end = findContainerEnd(src, head.headEnd, head.fence.length);
  if (!end) return undefined;
  const strip = new RegExp(`^ {0,${head.indent}}`, "gm");
  const lines = src
    .slice(head.headEnd, end.bodyEnd)
    .replace(strip, "")
    .split("\n")
    .filter((line) => line.trim());
  if (!lines.length || lines.some((line) => !IMAGE_LINE.test(line))) return undefined;
  // 줄마다 따로 읽어야 블록 그림이 된다 (붙여 쓴 줄은 글 안 그림 여러 개인 문단으로 읽힌다)
  const tokens = helper.blockTokens(lines.join("\n\n")).filter((token) => token.type !== "space");
  return { type: "imageRow", raw: src.slice(0, end.end), fence: head.fence, tokens };
};

export const ImageRow = Node.create({
  name: "imageRow",
  group: "block",
  content: "image+",
  isolating: true,
  addAttributes() {
    return { fence: { default: ":::" } };
  },
  parseHTML() {
    return [{ tag: "div[data-image-row]" }];
  },
  renderHTML() {
    return ["div", { "data-image-row": "", class: "image-row" }, 0];
  },
  markdownTokenName: "imageRow",
  markdownTokenizer: {
    name: "imageRow",
    level: "block",
    start: (src) => lineStartIndex(src, / {0,3}:{3,}images\s*$/m),
    tokenize: (src, _tokens, helper) => readImageRow(src, helper),
  },
  parseMarkdown: (token, helpers) => {
    // 그림 줄만 받았으므로 블록 그림만 나온다. 혹시 문단에 든 그림이 있으면 꺼낸다
    const images = [];
    const collect = (node) => {
      if (!node) return;
      if (node.type === "image" || node.type === "inlineImage") images.push({ ...node, type: "image" });
      else (node.content || []).forEach(collect);
    };
    helpers.parseBlockChildren(token.tokens || []).forEach(collect);
    return helpers.createNode("imageRow", { fence: token.fence }, images);
  },
  renderMarkdown: (node, helpers) => {
    const fence = ":".repeat(containerFenceLength(node));
    return `${fence}images\n${helpers.renderChildren(node.content || [], "\n\n")}\n${fence}`;
  },
  addKeyboardShortcuts() {
    return {
      // 줄 안 그림을 고른 채 Enter: 줄 아래에 새 줄 (줄 안에는 그림만 둔다)
      Enter: () => {
        const { selection } = this.editor.state;
        if (selection.node?.type.name !== "image") return false;
        const $pos = selection.$from;
        if ($pos.parent.type.name !== this.name) return false;
        const after = $pos.after();
        return this.editor
          .chain()
          .command(({ tr, state }) => {
            tr.insert(after, state.schema.nodes.paragraph.create());
            tr.setSelection(TextSelection.create(tr.doc, after + 1));
            return true;
          })
          .scrollIntoView()
          .run();
      },
    };
  },
  addProseMirrorPlugins() {
    return [
      new Plugin({
        // 그림을 빼거나 지워 한 장만 남은 줄은 풀어 보통 그림으로 둔다 (함께 쓰는 사람의 변경에도)
        appendTransaction: (transactions, _old, state) => {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          // 바뀐 자리에 걸친 블록만 본다 (전에는 글자마다 문서 전체를 훑었다)
          const ranges = changedRangesOf(transactions, state.doc.content.size);
          if (ranges && !ranges.length) return null;
          const tr = state.tr;
          return fixImageRows(tr, ranges) ? tr : null;
        },
      }),
    ];
  },
});

// ---------------------------------------------------------------------------
// 임베드: ::embed{src="주소"}  (위룸)
// YouTube·구글 지도·Figma 같은 아는 서비스 주소를 그 자리에 띄운다 (embedUrl.js가 퍼가기 주소로 바꾼다). 저장은 넣은 주소 그대로.
// 막 넣은 블록은 주소 입력란을 보인다. 공개 화면은 위룸 readMarkdown이 같은 함수로 iframe을 그린다.

// 슬래시 메뉴로 막 넣은 빈 임베드만 입력란에 커서를 둔다 (불러온 문서의 빈 임베드는 커서를 가져가지 않는다)
let focusNextEmbed = false;
export const requestEmbedFocus = () => {
  focusNextEmbed = true;
};

const embedHelp = () => `${EMBED_PROVIDER_NAMES.join(" · ")} 주소를 붙여 넣어 주세요.`;

// form: 주소 입력란을 보인다 (빈 블록, '주소 바꾸기'). 그 밖에는 iframe과 아래 줄(원본 열기·주소 바꾸기)을 그린다.
// onResolve(주소): 아는 서비스가 아닌 주소를 쓰는 곳이 카드로 바꿀 수 있으면 { kind, id, title } (위룸: 위니버시티 교재·강의 주소)
const drawEmbed = (dom, { src, editable, form, focus, onSubmit, onCancel, onResolve, onCard }) => {
  dom.replaceChildren();
  dom.classList.toggle("is-empty", !src);
  const embed = src ? embedUrl(src) : null;
  dom.classList.toggle("is-unknown", Boolean(src) && !embed);
  if (form || !src) {
    if (!editable) return;
    const box = document.createElement("form");
    box.className = "embed-form";
    // 퍼가기 코드(<iframe …>)도 받으므로 브라우저의 주소 검사는 끈다
    box.noValidate = true;
    const input = document.createElement("input");
    input.type = "text";
    input.inputMode = "url";
    input.placeholder = "임베드할 주소 붙여 넣기";
    input.setAttribute("aria-label", "임베드할 주소");
    input.value = src || "";
    const submit = document.createElement("button");
    submit.type = "submit";
    submit.textContent = "넣기";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "embed-cancel";
    cancel.textContent = src ? "그대로 두기" : "지우기";
    const help = document.createElement("p");
    help.className = "embed-help";
    const helpText = () => `${embedHelp()}${onResolve ? " 위니버시티 교재·강의·문제 주소는 카드로 들어가요." : ""}`;
    help.textContent = helpText();
    box.append(input, submit, cancel, help);
    const fail = () => {
      help.textContent = `이 주소는 띄울 수 없어요. ${helpText()}`;
      help.classList.add("is-error");
    };
    box.addEventListener("submit", (event) => {
      event.preventDefault();
      const value = embedSourceFrom(input.value);
      if (!value) return;
      if (embedUrl(value)) {
        onSubmit(value);
        return;
      }
      if (!onResolve) {
        fail();
        return;
      }
      help.textContent = "주소를 확인하는 중…";
      help.classList.remove("is-error");
      Promise.resolve()
        .then(() => onResolve(value))
        .then((card) => (card && isContentCard(card.kind, card.id) ? onCard(card) : fail()))
        .catch(fail);
    });
    cancel.addEventListener("click", onCancel);
    input.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      onCancel();
    });
    dom.append(box);
    if (focus) queueMicrotask(() => input.focus());
    return;
  }
  if (embed) {
    const frame = document.createElement("div");
    frame.className = "embed-frame";
    if (embed.ratio) frame.style.aspectRatio = embed.ratio;
    else frame.style.height = `${embed.height}px`;
    const iframe = document.createElement("iframe");
    Object.entries(EMBED_FRAME_ATTRS).forEach(([key, value]) => iframe.setAttribute(key, value));
    iframe.title = embed.provider;
    iframe.src = embed.src;
    frame.append(iframe);
    dom.append(frame);
  }
  // 아는 서비스 주소가 아니면(원문에서 고쳐 넣은 주소 등) 링크로만 보인다. 아는 서비스는 글자 줄 없이 화면만
  if (!embed) {
    const caption = document.createElement("div");
    caption.className = "embed-caption";
    const link = document.createElement("a");
    link.href = src;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = src;
    caption.append(link);
    dom.append(caption);
  }
  // 주소 바꾸기: 고칠 수 있을 때만, 글자 없이 오른쪽 위 작은 연필 단추 (마우스를 올리거나 블록을 고르면 보인다, ContentEditor.scss)
  if (editable) {
    const change = document.createElement("button");
    change.type = "button";
    change.className = "embed-edit";
    change.title = "주소 바꾸기";
    change.setAttribute("aria-label", "임베드 주소 바꾸기");
    change.innerHTML = EMBED_EDIT_ICON;
    change.addEventListener("mousedown", (event) => event.preventDefault());
    change.addEventListener("click", () => onCancel("edit"));
    dom.append(change);
  }
};

// Heroicons outline pencil-square (임베드 '주소 바꾸기' 단추)
const EMBED_EDIT_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m16.862 4.487 1.687-1.688a1.875 1.875 0 1 1 2.652 2.652L10.582 16.07a4.5 4.5 0 0 1-1.897 1.13L6 18l.8-2.685a4.5 4.5 0 0 1 1.13-1.897l8.932-8.931Zm0 0L19.5 7.125M18 14v4.75A2.25 2.25 0 0 1 15.75 21H5.25A2.25 2.25 0 0 1 3 18.75V8.25A2.25 2.25 0 0 1 5.25 6H10"/></svg>';

export const EmbedBlock = Node.create({
  name: "embedBlock",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return { src: { default: "" } };
  },
  addStorage() {
    // resolveCard(주소) → Promise<{ kind, id, title } | null>: 띄울 수 없는 주소를 위니버시티 콘텐츠 카드로 (위룸이 준다)
    return { resolveCard: null };
  },
  parseHTML() {
    return [{ tag: "div[data-embed-block]", getAttrs: (el) => ({ src: el.getAttribute("data-src") || "" }) }];
  },
  renderHTML({ node }) {
    return ["div", { "data-embed-block": "", class: "embed-block", "data-src": node.attrs.src }, node.attrs.src || "임베드"];
  },
  addNodeView() {
    return ({ editor, node, getPos }) => {
      let current = node;
      let editing = false;
      const dom = document.createElement("div");
      dom.className = "embed-block";
      dom.setAttribute("data-embed-block", "");
      dom.contentEditable = "false";
      const setSrc = (src) => {
        const pos = typeof getPos === "function" ? getPos() : null;
        if (pos == null) return;
        editing = false;
        editor.chain().focus().command(({ tr }) => {
          tr.setNodeMarkup(pos, undefined, { ...current.attrs, src });
          return true;
        }).run();
      };
      // 빈 임베드를 지우면 그 자리에 빈 줄을 두고 커서를 놓는다 (슬래시를 친 원래 줄로 돌아간다)
      const remove = () => {
        const pos = typeof getPos === "function" ? getPos() : null;
        if (pos == null) return;
        editor.chain().focus().command(({ tr, state }) => {
          tr.replaceWith(pos, pos + current.nodeSize, state.schema.nodes.paragraph.create());
          tr.setSelection(TextSelection.create(tr.doc, pos + 1));
          return true;
        }).run();
      };
      // 위니버시티 교재·강의 주소: 이 임베드 자리를 콘텐츠 카드(::content)로 바꾼다
      const putCard = ({ kind, id, title }) => {
        const pos = typeof getPos === "function" ? getPos() : null;
        const type = editor.schema.nodes.contentCardBlock;
        if (pos == null || !type) return;
        editing = false;
        editor.chain().focus().command(({ tr }) => {
          tr.replaceWith(pos, pos + current.nodeSize, type.create({ kind, id: String(id), title: String(title || "") }));
          return true;
        }).run();
      };
      const draw = (focus = false) =>
        drawEmbed(dom, {
          src: current.attrs.src,
          editable: editor.isEditable,
          form: editing,
          focus,
          onSubmit: setSrc,
          onResolve: editor.schema.nodes.contentCardBlock ? editor.storage.embedBlock?.resolveCard : null,
          onCard: putCard,
          // 입력란의 '지우기'(빈 블록)·'그대로 두기', 아래 줄의 '주소 바꾸기'("edit")
          onCancel: (action) => {
            if (action === "edit") {
              editing = true;
              draw(true);
            } else if (!current.attrs.src) remove();
            else {
              editing = false;
              draw();
            }
          },
        });
      const focus = focusNextEmbed && !current.attrs.src;
      focusNextEmbed = false;
      draw(focus);
      // 연필 단추는 마우스가 블록 가까이 오면 보인다. 마우스가 영상(다른 사이트 iframe) 위에 있으면 이 문서는 :hover·마우스 이벤트를
      // 받지 못하므로, 들어가기 직전 이 문서에서 마지막으로 본 자리로 정한다 (영상에서 나오면 다시 이 문서가 움직임을 받는다)
      // 블록 둘레 NEAR px 안이면 가깝다 (빠르게 움직여 영상으로 바로 들어가도 그 앞 움직임이 이 띠에 걸리게)
      const NEAR = 32;
      const near = (event) => {
        const rect = dom.getBoundingClientRect();
        const inside = event.clientX >= rect.left - NEAR && event.clientX <= rect.right + NEAR && event.clientY >= rect.top - NEAR && event.clientY <= rect.bottom + NEAR;
        if (dom.classList.contains("is-near") !== inside) dom.classList.toggle("is-near", inside);
      };
      const doc = dom.ownerDocument || (typeof document !== "undefined" ? document : null);
      doc?.addEventListener("pointermove", near, { passive: true });
      return {
        dom,
        destroy: () => doc?.removeEventListener("pointermove", near),
        update: (next) => {
          if (next.type !== current.type) return false;
          const changed = next.attrs.src !== current.attrs.src;
          current = next;
          if (changed) draw();
          return true;
        },
        // 입력란·단추는 편집기가 가로채지 않는다 (블록을 끌어 옮기는 것만 편집기가 받는다)
        stopEvent: (event) => !(event.type === "dragstart" && event.target === dom) && event.target !== dom,
        ignoreMutation: () => true,
      };
    };
  },
  markdownTokenName: "embedBlock",
  markdownTokenizer: {
    name: "embedBlock",
    level: "block",
    start: (src) => lineStartIndex(src, / {0,3}::embed\{/),
    tokenize: (src) => {
      const head = readDirectiveHead(src, 2);
      if (!head || head.name !== "embed" || head.label !== null) return undefined;
      const parsed = parseDirectiveAttributes(head.attrs);
      // 주소 말고 다른 속성이 있으면 이 블록으로 읽지 않는다 (원문 블록으로 지킨다)
      if (Object.keys(parsed).some((key) => key !== "src")) return undefined;
      return { type: "embedBlock", raw: src.slice(0, head.headEnd), src: parsed.src || "" };
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("embedBlock", { src: token.src }),
  renderMarkdown: (node) => `::embed${setDirectiveAttribute("", "src", node.attrs?.src || "", { keepEmpty: true })}`,
});

// ---------------------------------------------------------------------------
// 위니버시티 콘텐츠 카드: ::content[넣을 때의 제목]{kind="algo|sql|book|section|vod" id="번호"}  (위룸)
// 알고리즘·SQL 문제, 교재·절, VOD 강의를 카드로 보인다. 편집기는 넣을 때의 제목과 종류 글자(대신 보이는 카드)와
// 빈 자리(.content-card-slot)를 만들고 "wenote:embeds"를 알린다. 쓰는 곳(위룸)이 그 자리에 지금 제목·요약·주소·
// 스터디 공간의 '푼 사람'을 그린다(React portal, 일정 블록과 같은 방식). 공개 화면은 위룸 readMarkdown이 같은 줄을 카드로 바꾼다.

const drawContentCardFallback = (dom, { kind, title }) => {
  const card = document.createElement("div");
  card.className = "room-content-card content-card-fallback";
  const body = document.createElement("span");
  body.className = "room-content-card-body";
  const badge = document.createElement("span");
  badge.className = "room-content-card-badge";
  badge.textContent = CONTENT_CARD_KINDS[kind]?.badge || "콘텐츠";
  const name = document.createElement("strong");
  name.className = "room-content-card-title";
  name.textContent = title || "위니버시티 콘텐츠";
  body.append(badge, name);
  card.append(body);
  const slot = document.createElement("div");
  slot.className = "content-card-slot";
  dom.replaceChildren(card, slot);
};

export const ContentCardBlock = Node.create({
  name: "contentCardBlock",
  group: "block",
  atom: true,
  draggable: true,
  selectable: true,
  addAttributes() {
    return { kind: { default: "" }, id: { default: "" }, title: { default: "" } };
  },
  parseHTML() {
    return [
      {
        tag: "div[data-content-card]",
        getAttrs: (el) => {
          const kind = el.getAttribute("data-kind") || "";
          const id = el.getAttribute("data-id") || "";
          return isContentCard(kind, id) ? { kind, id, title: el.getAttribute("data-title") || "" } : false;
        },
      },
    ];
  },
  renderHTML({ node }) {
    const { kind, id, title } = node.attrs;
    return ["div", { "data-content-card": "", class: "content-card-block", "data-kind": kind, "data-id": id, "data-title": title }, title || "콘텐츠 카드"];
  },
  addNodeView() {
    return ({ editor, node }) => {
      const dom = document.createElement("div");
      dom.className = "content-card-block";
      dom.setAttribute("data-content-card", "");
      dom.setAttribute("data-kind", node.attrs.kind);
      dom.setAttribute("data-id", node.attrs.id);
      dom.setAttribute("data-title", node.attrs.title);
      dom.contentEditable = "false";
      drawContentCardFallback(dom, node.attrs);
      // 그리는 쪽이 자리를 찾도록 알린다 (노드 뷰가 만들어지는 중이라 다음 차례에)
      const announce = () => !editor.isDestroyed && editor.emit("wenote:embeds");
      queueMicrotask(announce);
      return {
        dom,
        // 카드 안의 링크·단추는 편집기가 가로채지 않는다 (블록을 끌어 옮기는 것만 편집기가 받는다)
        stopEvent: (event) => !(event.type === "dragstart" && event.target === dom) && event.target !== dom,
        ignoreMutation: () => true,
        update: (next) =>
          next.type.name === "contentCardBlock" &&
          next.attrs.kind === node.attrs.kind &&
          next.attrs.id === node.attrs.id &&
          next.attrs.title === node.attrs.title,
        destroy: () => queueMicrotask(announce),
      };
    };
  },
  markdownTokenName: "contentCardBlock",
  markdownTokenizer: {
    name: "contentCardBlock",
    level: "block",
    start: (src) => lineStartIndex(src, / {0,3}::content[[{]/),
    tokenize: (src) => {
      const head = readDirectiveHead(src, 2);
      if (!head || head.name !== "content") return undefined;
      const parsed = parseDirectiveAttributes(head.attrs);
      // 종류·번호 말고 다른 속성이 있거나 모양이 틀리면 이 블록으로 읽지 않는다 (원문 블록으로 지킨다)
      if (Object.keys(parsed).some((key) => key !== "kind" && key !== "id")) return undefined;
      if (!isContentCard(parsed.kind, parsed.id)) return undefined;
      return {
        type: "contentCardBlock",
        raw: src.slice(0, head.headEnd),
        kind: parsed.kind,
        id: parsed.id,
        title: unescapeCardTitle(head.label || ""),
      };
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("contentCardBlock", { kind: token.kind, id: token.id, title: token.title }),
  renderMarkdown: (node) => contentCardMarkdown(node.attrs || {}),
  addProseMirrorPlugins() {
    // 빈 줄에 주소 하나만 붙여 넣으면 카드로 (contentCardPaste.js). 주소 확인은 쓰는 곳이 임베드와 같은 함수(resolveCard)로 한다
    return [contentCardPaste({ resolve: () => this.editor.storage.embedBlock?.resolveCard || null })];
  },
});

// ---------------------------------------------------------------------------
// 글자 서식: <highlight>…</highlight>, <highlight=#색>…</highlight>, <color=#색>…</color>

const createTagMark = ({ name, tag, render }) =>
  Mark.create({
    name,
    addAttributes() {
      return { color: { default: null } };
    },
    parseHTML() {
      return [{ tag: `span[data-${name}]`, getAttrs: (el) => ({ color: el.getAttribute("data-color") || null }) }];
    },
    renderHTML({ mark }) {
      return ["span", { [`data-${name}`]: "", "data-color": mark.attrs.color, ...render(mark.attrs.color) }, 0];
    },
    markdownTokenName: name,
    markdownTokenizer: {
      name,
      level: "inline",
      start: (src) => src.indexOf(`<${tag}`),
      tokenize: (src, _tokens, helper) => {
        const match = src.match(new RegExp(`^<${tag}(?:=(#[0-9A-Fa-f]{3,8}))?>([\\s\\S]*?)</${tag}>`));
        if (!match || (tag === "color" && !match[1])) return undefined;
        return { type: name, raw: match[0], color: match[1] || null, tokens: helper.inlineTokens(match[2]) };
      },
    },
    parseMarkdown: (token, helpers) =>
      helpers.applyMark(name, helpers.parseInline(token.tokens || []), token.color ? { color: token.color } : undefined),
    renderMarkdown: (node, helpers) => {
      const color = node.attrs?.color;
      return `<${tag}${color ? `=${color}` : ""}>${helpers.renderChildren(node)}</${tag}>`;
    },
  });

// 공개 화면(preprocessBookMarkdown)과 같은 모양
const highlightAttributes = (color) => ({
  class: "wv-highlight",
  style: `background-color:${color || "#f5d7fa"}; padding: 2px 4px; border-radius: 3px;`,
});

export const BookHighlight = createTagMark({ name: "bookHighlight", tag: "highlight", render: highlightAttributes });

export const BookColor = createTagMark({
  name: "bookColor",
  tag: "color",
  render: (color) => ({ style: color ? `color:${color}` : undefined }),
});

// 형광펜 단락: 여는 태그와 닫는 태그가 각각 한 줄을 차지하는 형태
//   <highlight>
//   문장
//   </highlight>
// 공개 화면에서는 HTML 블록이라 안의 글자를 마크다운으로 해석하지 않는다. 그래서 저장할 때도 글자를
// 이스케이프하지 않도록 code 노드로 둔다(마크다운 변환기는 code 노드 안 글자를 그대로 쓴다).
export const HighlightBlock = Node.create({
  name: "highlightBlock",
  group: "block",
  content: "text*",
  marks: "",
  code: true,
  defining: true,
  addAttributes() {
    return { color: { default: null } };
  },
  parseHTML() {
    return [{ tag: "p[data-highlight-block]", preserveWhitespace: "full", getAttrs: (el) => ({ color: el.getAttribute("data-color") || null }) }];
  },
  renderHTML({ node }) {
    return [
      "p",
      { "data-highlight-block": "", "data-color": node.attrs.color },
      ["span", highlightAttributes(node.attrs.color), 0],
    ];
  },
  markdownTokenName: "highlightBlock",
  markdownTokenizer: {
    name: "highlightBlock",
    level: "block",
    start: (src) => lineStartIndex(src, /<highlight(?:=#[0-9A-Fa-f]{3,8})?>[ \t]*\n/),
    tokenize: (src) => {
      const match = src.match(/^<highlight(?:=(#[0-9A-Fa-f]{3,8}))?>[ \t]*\n((?:(?![ \t]*\n)[^\n]*\n)*?)<\/highlight>[ \t]*(?:\n|$)/);
      if (!match) return undefined;
      return { type: "highlightBlock", raw: match[0], color: match[1] || null, text: match[2].replace(/\n$/, "") };
    },
  },
  parseMarkdown: (token, helpers) =>
    helpers.createNode("highlightBlock", { color: token.color }, token.text ? [helpers.createTextNode(token.text)] : []),
  renderMarkdown: (node, helpers) => {
    const color = node.attrs?.color;
    return `<highlight${color ? `=${color}` : ""}>\n${helpers.renderChildren(node.content || [])}\n</highlight>`;
  },
});

// ---------------------------------------------------------------------------
// 줄바꿈: <br>은 원래 표기를 기억했다가 그대로 쓴다. 바로 뒤 줄바꿈 문자도 함께 묶어
// 편집 화면에서 줄이 두 번 바뀌어 보이지 않게 한다.

export const BookHardBreak = HardBreak.extend({
  addAttributes() {
    return { markup: { default: null, rendered: false, parseHTML: () => null } };
  },
  renderMarkdown: (node) => node.attrs?.markup || "  \n",
});

export const HtmlBreakMarkdown = Extension.create({
  name: "htmlBreak",
  markdownTokenName: "htmlBreak",
  markdownTokenizer: {
    name: "htmlBreak",
    level: "inline",
    start: (src) => src.search(/<br\s*\/?>/i),
    tokenize: (src) => {
      const match = src.match(/^<br\s*\/?>\n?/i);
      return match ? { type: "htmlBreak", raw: match[0] } : undefined;
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("hardBreak", { markup: token.raw }),
});

// ---------------------------------------------------------------------------
// 한글에 붙은 굵게: CommonMark는 "**터미널(terminal)**에서"처럼 닫는 ** 앞이 문장부호이고 뒤가 글자이면
// 굵게로 보지 않는다. 위니북스 공개 화면(preprocessBookMarkdown)은 **…**를 미리 <strong>으로 바꾸므로
// 교재 편집기도 같은 규칙(한 줄 안의 가장 짧은 **…**)으로 굵게를 읽는다. 저장 표기는 **…** 그대로다.
export const BookStrong = Extension.create({
  name: "bookStrong",
  markdownTokenName: "bookStrong",
  markdownTokenizer: {
    name: "bookStrong",
    level: "inline",
    start: (src) => src.indexOf("**"),
    tokenize: (src, _tokens, helper) => {
      const match = src.match(/^\*\*(?!\*)([^\n]+?)\*\*(?!\*)/);
      if (!match) return undefined;
      return { type: "bookStrong", raw: match[0], tokens: helper.inlineTokens(match[1]) };
    },
  },
  parseMarkdown: (token, helpers) => helpers.applyMark("bold", helpers.parseInline(token.tokens || [])),
});

// 위룸의 한글에 붙은 굵게 ("**(긴급)**회의", "**담당:**김"). 교재 규칙(BookStrong)과 같되, 안쪽에 링크·코드·HTML이 있거나
// 여는 ** 뒤·닫는 ** 앞이 빈칸이면 맡지 않고 일반 규칙에 둔다. 교재 규칙대로 읽으면 "교재 **[이름](/book/x/)**를"은
// [**이름**](…)로 쓰여 뜻이 달라 보였고, "**굵게(`**`)를 …**해야"는 코드 속 **에서 끊겼고, "x ** 2 + y ** 2"는 굵게가 되어
// 그 문단이 원문 블록이 되었다 (10/28 검토). 이런 글은 오늘 전처럼 일반 규칙으로 읽는다.
// 앞에서 맡지 않은 **…**의 닫는 **에서 다시 열지 않는다: 같은 줄 앞 글에 **가 홀수 번 있으면 지금 **는 닫는 쪽이다
// ("**`a`**로 **b**"에서 "**로 **"를 굵게로 읽지 않게).
const SITE_STRONG = /^\*\*(?![\s*])([^\n]*?[^\s\\])\*\*(?!\*)/;
const openStars = (tokens) => ((tokens || []).map((token) => token.raw || "").join("").match(/\*\*/g) || []).length % 2 === 1;
export const SiteStrong = Extension.create({
  name: "siteStrong",
  markdownTokenName: "bookStrong",
  markdownTokenizer: {
    name: "bookStrong",
    level: "inline",
    start: (src) => src.indexOf("**"),
    tokenize: (src, tokens, helper) => {
      const match = SITE_STRONG.exec(src);
      if (!match || /`|\]\(|<[a-z/!]/i.test(match[1]) || openStars(tokens)) return undefined;
      return { type: "bookStrong", raw: match[0], tokens: helper.inlineTokens(match[1]) };
    },
  },
  parseMarkdown: (token, helpers) => helpers.applyMark("bold", helpers.parseInline(token.tokens || [])),
});

// <br>만 있는 줄(앞뒤가 빈 줄)은 줄바꿈 하나만 든 문단으로 읽는다. 편집기는 줄바꿈만 든 문단을 이렇게 쓴다
// (editorExtensions.js SafeParagraph). 전에는 마크다운에서 HTML 블록이라 원문 블록이 되었다.
const LONE_BREAK_LINE = /^(<br\s*\/?>)[ \t]*(?:\n(?=[ \t]*(?:\n|$))|$)/i;
export const HtmlBreakLine = Extension.create({
  name: "htmlBreakLine",
  markdownTokenName: "htmlBreakLine",
  markdownTokenizer: {
    name: "htmlBreakLine",
    level: "block",
    // 빈 줄 다음 줄에서만 찾는다 (문단 글 가운데의 <br> 줄에서 문단을 끊지 않게)
    start: (src) => {
      const match = /\n[ \t]*\n(?=<br\s*\/?>[ \t]*(?:\n[ \t]*(?:\n|$)|$))/i.exec(src);
      return match ? match.index + match[0].length : -1;
    },
    tokenize: (src) => {
      const match = LONE_BREAK_LINE.exec(src);
      return match ? { type: "htmlBreakLine", raw: match[0], markup: match[1] } : undefined;
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("paragraph", undefined, [helpers.createNode("hardBreak", { markup: token.markup })]),
});

/** 모든 편집기에 넣는 확장 (<br> 줄바꿈) */
export const lineBreakExtensions = [BookHardBreak, HtmlBreakMarkdown, HtmlBreakLine];

/**
 * 위룸 블록 (교재가 아닌 편집기에서 directives를 켰을 때): 홈페이지 블록(상자 :::hero 소개·한 줄 지시문 링크 버튼·하위 페이지 카드),
 * 일정 블록, 토글(:::toggle[…])·임베드(::embed{src})·위니버시티 콘텐츠 카드(::content). 콜아웃은 상자(:::div{.callout})라 따로 노드가 없다.
 * 편집기와 변환기·협업 서버(weroom server/markdown.mjs)에 같은 목록이 들어가야 한다 — 모르는 노드는 Yjs 저장이 깨진다.
 * 토글은 상자보다 앞에 둔다: 둘 다 ":::"로 시작한다 (상자는 제목 [ ]이 있으면 읽지 않지만 순서로도 분명히 한다).
 */
/** 문서에서 주소(#…)가 가리키는 제목을 화면 가운데로 굴린다 (목차를 만들 때와 같은 이름 규칙, headingSlug.js) */
const scrollToHeading = (editor, fragment) => {
  const headings = [];
  editor.state.doc.descendants((node, pos) => {
    if (node.type.name === "heading") headings.push({ node, pos });
    return node.type.name !== "heading";
  });
  const index = findHeading(headings.map((item) => item.node.textContent), fragment);
  if (index < 0) return;
  const element = editor.view.nodeDOM(headings[index].pos);
  if (element?.scrollIntoView) element.scrollIntoView({ block: "center" });
};

// 목차는 링크 목록을 담지만 편집·선택·이동은 통째로 한다. 마크다운에서도 :::toc로 경계를 보존한다.
export const TableOfContentsBlock = Node.create({
  name: "tableOfContentsBlock",
  group: "block",
  content: "bulletList",
  atom: true,
  isolating: true,
  defining: true,
  parseHTML() {
    return [{ tag: "nav[data-table-of-contents]" }];
  },
  renderHTML() {
    return ["nav", { "data-table-of-contents": "", class: "directive-toc", "aria-label": "목차" }, 0];
  },
  addNodeView() {
    return ({ node, editor }) => {
      const dom = document.createElement("nav");
      dom.className = "directive-toc";
      dom.setAttribute("data-table-of-contents", "");
      dom.setAttribute("aria-label", "목차");
      dom.contentEditable = "false";
      const render = (current) => dom.replaceChildren(DOMSerializer.fromSchema(editor.schema).serializeFragment(current.content));
      render(node);
      // 목차 링크를 누르면 편집 화면의 그 제목으로 굴린다. 그냥 두면 고칠 수 없는 칸 안의 링크라 브라우저가 따라가
      // 주소 끝에 #제목만 붙고 화면은 그대로였다. 다른 주소는 편집 중에 열지 않는다 (편집기의 다른 링크와 같다, 10/26 점검)
      dom.addEventListener("click", (event) => {
        const anchor = event.target?.closest?.("a[href]");
        if (!anchor || !dom.contains(anchor)) return;
        event.preventDefault();
        const href = anchor.getAttribute("href") || "";
        if (href.startsWith("#")) scrollToHeading(editor, href);
      });
      return {
        dom,
        update(next) {
          if (next.type !== node.type) return false;
          render(next);
          return true;
        },
      };
    };
  },
  markdownTokenName: "tableOfContentsBlock",
  markdownTokenizer: {
    name: "tableOfContentsBlock",
    level: "block",
    start: (src) => lineStartIndex(src, / {0,3}:{3,}toc(?:\s|$)/),
    tokenize: (src, _tokens, helper) => {
      const head = readDirectiveHead(src, 3);
      if (!head || head.name !== "toc" || head.label !== null || head.attrs) return undefined;
      const end = findContainerEnd(src, head.headEnd, head.fence.length);
      if (!end) return undefined;
      const strip = new RegExp(`^ {0,${head.indent}}`, "gm");
      const tokens = helper.blockTokens(src.slice(head.headEnd, end.bodyEnd).replace(strip, "")).filter((token) => token.type !== "space");
      if (tokens.length !== 1 || tokens[0].type !== "list" || tokens[0].ordered) return undefined;
      return { type: "tableOfContentsBlock", raw: src.slice(0, end.end), tokens };
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("tableOfContentsBlock", null, helpers.parseBlockChildren(token.tokens)),
  renderMarkdown: (node, helpers) => `:::toc\n${helpers.renderChildren(node.content || [], "\n\n")}\n:::`,
});

export const siteBlockExtensions = [
  ToggleSummary,
  ToggleBlock,
  ToggleKeys,
  DirectiveContainer,
  DirectiveLeaf,
  SubpagesBlock,
  CalendarBlock,
  DbBlock,
  EmbedBlock,
  ContentCardBlock,
  TableOfContentsBlock,
  // 상자(DirectiveContainer)가 페이지 블록만 든 :::subpages를 읽지 않으므로 뒤에 두어도 이 블록이 읽는다 (스키마 순서는 그대로)
  SubpageCards,
  // 그림 줄(:::images). 상자(DirectiveContainer)가 그림만 든 :::images를 읽지 않는다
  ImageRow,
  // 한글에 붙은 굵게("**(긴급)**회의", "**담당:**김"). 위룸 공개 화면도 교재처럼 preprocessBookMarkdown으로 굵게 그린다.
  // 전에는 저장은 그렇게 되는데 다시 열면 ** 기호가 글자로 보이고 굵게가 풀렸다. 노드가 아니라 스키마는 그대로다.
  // 링크·코드가 든 것, 빈칸에 둘러싸인 **는 맡지 않는다 (SiteStrong).
  SiteStrong,
  // 교재 문법 가운데 위룸에서도 고치는 것 (2026-11-12). 위룸 공개 화면도 교재와 같은 preprocessBookMarkdown·지시문 변환을 거친다.
  // 전에는 원문 블록이거나(형광펜 <highlight>, 그림 ::img) 글자 그대로 보였다(상자 안 "::img{…}" 문단).
  // ::img{src width alt}: 그림 (교재 :::figure 안의 그림)
  DirectiveImage,
  // <highlight>…</highlight> 글자 서식과 <highlight> 줄 · 문장 · </highlight> 줄 형광펜 문단
  BookHighlight,
  HighlightBlock,
];

/** 교재 편집기·변환기에만 넣는 위니북스 문법 확장 */
export const bookSyntaxExtensions = [
  DirectiveContainer,
  DirectiveLeaf,
  DirectiveImage,
  // 접는 블록 <details><summary>: 위룸 토글과 같은 블록으로 보이고 교재 문법으로 저장한다 (2026-12-03, DetailsToggleBlock)
  ToggleSummary,
  DetailsToggleBlock,
  ToggleKeys,
  // 그림 줄(:::images): 그림을 2·3장 나란히 (2026-12-03 요청 "교안 편집에서 사진 2열·3열이 안 된다, 위룸은 되는데").
  // 교재 공개 화면은 renderBookMarkdown이 div.directive-images로 그리고 BookMarkdown.scss가 나란히 둔다
  ImageRow,
  BookHighlight,
  BookColor,
  HighlightBlock,
  BookStrong,
];
