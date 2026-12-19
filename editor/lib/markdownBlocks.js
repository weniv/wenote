// 마크다운 ↔ Tiptap 문서 변환 (원문 보존 우선)
//
// 요구사항 2.4-6·7: 불러와 다시 저장할 때 특수 문법·코드·링크·이미지가 사라지거나 의미가 바뀌면 안 되고,
// 지원하지 않는 문법을 조용히 지우면 안 된다.
//
// 방식
// 1. remark로 문서를 최상위 블록 단위로 나눈다(원문 위치 정보 사용).
// 2. 문단·제목·목록·인용·코드·표·구분선처럼 Tiptap이 다루는 블록만 위지위그 노드로 바꾼다.
//    바꾼 뒤 다시 마크다운으로 만들었을 때 의미(mdast)가 원문과 같을 때만 채택한다.
//    위니북스 문법(지시문 :::/::, <highlight>, <br> 등)은 bookSyntax.js의 노드·서식으로 바꾼다.
// 3. 그 밖의 블록(지원하지 않는 HTML·지시문, 각주, frontmatter, 변환 시 달라지는 블록)은 "원문 블록" 노드로
//    원문 문자열을 그대로 보관한다. 편집기에서는 원문 그대로 고칠 수 있고, 저장하면 한 글자도 바뀌지 않는다.
// 4. 마지막으로 문서 전체를 다시 직렬화해 원문과 의미가 같은지 확인하고, 다르면 해당 블록을 원문 블록으로
//    돌린다. 끝까지 맞지 않으면 문서 전체를 원문 블록 하나로 연다.
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkDirective from "remark-directive";
import remarkFrontmatter from "remark-frontmatter";

import { formatTableWidthsComment, parseTableWidthsComment } from "./tableWidths";
import { isFontStyleOpenTag } from "./inlineStyles";
import { isMemoHtml, isMemoStoreHtml } from "./memos";
import { isFloatingImageHtml } from "./floatingImages";
import { INLINE_TAG_HTML } from "./inlineTags";
import { isHtmlImage, isSizedImageHtml } from "./imageSize";
import { mergeSpelling, mergeTableRows } from "./spellingMerge";
import { separateAdjacentLists } from "./listRuns";
import { readDetailsBlock } from "./bookSyntax";

const mdastProcessor = unified().use(remarkParse).use(remarkGfm).use(remarkDirective).use(remarkFrontmatter, ["yaml"]);
// 교재·위룸 변환기(manager.loneTilde): 편집기가 홑 물결(1~3)을 글자로 읽으므로 뜻을 견줄 때도 홑 물결 취소선을 읽지 않는다.
// 견주는 쪽만 바꾼다. 변환기 없이 부르는 parseMdast(붙여넣기 escapeLoneTildes 등)는 GFM 그대로 ~하나~를 취소선으로 찾는다.
const loneTildeProcessor = unified().use(remarkParse).use(remarkGfm, { singleTilde: false }).use(remarkDirective).use(remarkFrontmatter, ["yaml"]);

const SAFE_BLOCK_TYPES = new Set([
  "heading",
  "paragraph",
  "list",
  "blockquote",
  "code",
  "thematicBreak",
  "table",
  "containerDirective",
  "leafDirective",
]);
const UNSAFE_NODE_TYPES = new Set([
  "html",
  "textDirective",
  "footnoteReference",
  "footnoteDefinition",
  "imageReference",
  "linkReference",
  "definition",
]);

export const parseMdast = (markdown, manager = null) => (manager?.loneTilde ? loneTildeProcessor : mdastProcessor).parse(markdown);

/**
 * 표의 칸 수를 제목 행에 맞춘다. GFM은 칸이 모자란 행에 빈 칸을 넣고 넘치는 칸은 버리므로 뜻이 같다.
 * 맞추지 않으면 칸이 모자란 행이 하나만 있어도(손으로 쓴 표에 흔하다) 편집기가 빈 칸을 채워 쓴 표와 달라 보여
 * 표 전체가 원문 블록이 된다.
 */
const normalizeTableRows = (node) => {
  const width = node.children?.[0]?.children?.length || 0;
  const rows = node.children.map((row) => {
    const cells = row.children.slice(0, width);
    while (cells.length < width) cells.push({ type: "tableCell", children: [] });
    return { ...row, children: cells };
  });
  return { ...node, children: rows };
};

/**
 * 이름만 있는 텍스트 지시문(":8000", "16:9"의 ":9")을 글자로 되돌리고 이웃 글자와 잇는다.
 * 공개 화면도 이런 지시문을 글자로 되돌린다. 주소 자동 링크(http://127.0.0.1:8000)를 [주소](주소)로 쓰면
 * 링크 글의 ":8000"이 지시문으로 읽혀, 뜻이 같은데도 달라 보여 그 문단·목록·표가 원문 블록이 되었다
 * (localhost·포트가 든 주소가 흔한 기술 문서에서 많았다).
 */
const plainDirectivesToText = (node) => {
  let changed = false;
  const children = [];
  for (const child of node.children) {
    const isPlain =
      child?.type === "textDirective" && !child.children?.length && (!child.attributes || !Object.keys(child.attributes).length);
    const next = isPlain ? { type: "text", value: `:${child.name}` } : child;
    if (isPlain) changed = true;
    const last = children.at(-1);
    if (next?.type === "text" && last?.type === "text" && (isPlain || changed)) {
      children[children.length - 1] = { type: "text", value: last.value + next.value };
      changed = true;
    } else children.push(next);
  }
  return changed ? { ...node, children } : node;
};

/**
 * 글자 서식 여럿이 같은 글을 감쌀 때 어느 쪽이 바깥인지는 화면에 차이가 없다
 * (**_글_** = _**글**_ = ***글***, **[링크](주소)** = [**링크**](주소), ~~**글**~~ = **~~글~~**).
 * 편집기는 이들을 같은 글자 서식으로 들고 있다가 정해진 차례로 쓰므로, 다른 차례로 쓴 원고는 뜻이 같은데도
 * 달라 보여 원문 블록이 되었다. 비교할 때는 링크 → 취소선 → 기울임 → 굵게 차례(바깥 → 안)로 맞춘다.
 */
const WRAPPER_ORDER = ["link", "delete", "emphasis", "strong"];
const canonicalNesting = (node) => {
  if (!WRAPPER_ORDER.includes(node.type)) return node;
  // 하나만 감싼 서식이 이어진 사슬 (같은 서식이 두 번 나오면 거기서 멈춘다)
  const chain = [node];
  for (;;) {
    const last = chain.at(-1);
    const child = last.children?.length === 1 ? last.children[0] : null;
    if (!child || !WRAPPER_ORDER.includes(child.type) || chain.some((item) => item.type === child.type)) break;
    chain.push(child);
  }
  if (chain.length < 2) return node;
  const sorted = [...chain].sort((a, b) => WRAPPER_ORDER.indexOf(a.type) - WRAPPER_ORDER.indexOf(b.type));
  return sorted.reduceRight((children, wrapper) => [{ ...wrapper, children }], chain.at(-1).children)[0];
};

// <strong>·<em>·<del>은 편집기가 굵게·기울임·취소선으로 읽는다. 쓸 때는 기호가 서식으로 읽히는 곳이면 ** * ~~ 로 쓰므로
// (문장부호로 시작하는 서식 앞에 글자가 붙은 곳만 태그, editorExtensions.js tagUnflankedEmphasis) 뜻을 견줄 때는 같은 서식 노드로 본다.
const EMPHASIS_HTML_TYPES = { strong: "strong", em: "emphasis", del: "delete" };
const emphasisFromHtml = (children) => {
  if (!children.some((child) => child?.type === "html" && /^<(?:strong|em|del)>$/.test(child.value))) return children;
  const out = [];
  for (let index = 0; index < children.length; index += 1) {
    const child = children[index];
    const tag = child?.type === "html" ? /^<(strong|em|del)>$/.exec(child.value)?.[1] : null;
    const close = tag ? children.findIndex((other, at) => at > index && other?.type === "html" && other.value === `</${tag}>`) : -1;
    if (close < 0) {
      out.push(child);
      continue;
    }
    out.push({ type: EMPHASIS_HTML_TYPES[tag], children: emphasisFromHtml(children.slice(index + 1, close)) });
    index = close;
  }
  return out;
};

const stripPositions = (node) =>
  JSON.stringify(node, (key, value) => {
    if (key === "position") return undefined;
    if (!Array.isArray(value?.children)) return value;
    const nested = canonicalNesting({ ...value, children: emphasisFromHtml(value.children) });
    const normalized = nested.children.some((child) => child?.type === "textDirective") ? plainDirectivesToText(nested) : nested;
    return normalized.type === "table" ? normalizeTableRows(normalized) : normalized;
  });

/** 두 마크다운이 같은 의미(같은 mdast)인지 비교한다. 공백·목록 기호 같은 표기 차이는 무시된다. */
export const isSameMarkdown = (a, b, manager = null) => stripPositions(parseMdast(a, manager)) === stripPositions(parseMdast(b, manager));

// 편집기가 서식으로 읽고 쓰는 HTML 태그 (bookSyntax.js: 형광펜·글자색·줄바꿈)
const EDITABLE_HTML = /^<(?:\/?highlight(?:=#[0-9A-Fa-f]{3,8})?|\/?color(?:=#[0-9A-Fa-f]{3,8})?|br\s*\/?)>$/i;
// 공개 화면이 글자로 되돌리는 텍스트 지시문("16:9"의 ":9" 등)은 평범한 글자다 (renderBookMarkdown과 같은 목록)
const TEXT_DIRECTIVE_TAGS = new Set(["a", "span", "img", "mark", "kbd", "abbr", "sub", "sup", "br"]);

// 형광펜 단락(<highlight> 줄 · 내용 · </highlight> 줄) — bookSyntax.js의 HighlightBlock
const HIGHLIGHT_BLOCK_HTML = /^<highlight(?:=#[0-9A-Fa-f]{3,8})?>[ \t]*\n[^]*\n<\/highlight>$/;

const isUnsafeNode = (node) => {
  if (node.type === "html") {
    const html = node.value.trim();
    // 글자 서식(<span style="font-family…; font-size…">…</span>)은 편집기가 읽고 쓴다 (inlineStyles.js)
    if (html === "</span>" || isFontStyleOpenTag(html) || isMemoHtml(html) || isMemoStoreHtml(html)) return false;
    // 떠 있는 그림(도장 등) 한 줄은 편집기가 읽고 쓴다 (floatingImages.js)
    if (isFloatingImageHtml(html)) return false;
    // 크기를 정한 그림 한 줄은 편집기가 읽고 쓴다 (imageSize.js)
    if (isSizedImageHtml(html) || isHtmlImage(html)) return false;
    // 키보드 키·아래·위 첨자 태그는 편집기가 서식으로 읽고 쓴다 (inlineTags.js)
    if (INLINE_TAG_HTML.test(html)) return false;
    return !EDITABLE_HTML.test(html) && !HIGHLIGHT_BLOCK_HTML.test(html);
  }
  if (node.type === "textDirective") return TEXT_DIRECTIVE_TAGS.has(node.name);
  return UNSAFE_NODE_TYPES.has(node.type);
};

const containsUnsafe = (node) => isUnsafeNode(node) || (node.children || []).some(containsUnsafe);

const describeBlock = (node) => {
  if (node.type === "containerDirective" || node.type === "leafDirective") return `지시문 ${node.name}`;
  if (node.type === "html") return "HTML";
  if (node.type === "yaml") return "frontmatter";
  if (node.type === "footnoteDefinition") return "각주";
  if (node.type === "code") return `코드 ${node.lang || ""}`.trim();
  return node.type;
};

/**
 * 교재 <details> 블록(bookSyntax.js readDetailsBlock)이 index번 mdast에서 시작하면 그 블록이 차지하는 mdast 수, 아니면 0.
 * remark는 <details>·<summary> 줄, 안쪽 문단·목록, </details> 줄을 따로 읽는다. 닫는 줄에서 끝나는 mdast가 있어야 묶는다.
 */
const detailsSpan = (markdown, children, index, start) => {
  const first = children[index];
  if (first.type !== "html" || !/^<details[\s>]/i.test(first.value)) return 0;
  const block = readDetailsBlock(markdown.slice(start));
  if (!block) return 0;
  const end = start + block.raw.replace(/\r?\n$/, "").length;
  for (let last = index; last < children.length; last += 1) {
    const at = children[last].position.end.offset;
    if (at === end) return last - index + 1;
    if (at > end) return 0;
  }
  return 0;
};

// tree: 문서 전체를 읽은 mdast (markdownToEditorDoc이 한 번 읽은 것을 같이 쓴다)
// details: 교재 변환기 — <details> 여는 줄부터 닫는 줄까지를 블록 하나로 묶는다 (토글 블록 하나가 된다, 2026-12-03)
const splitBlocks = (markdown, tree = parseMdast(markdown), { details = false } = {}) => {
  const blocks = [];
  let skipUntil = -1;
  tree.children.forEach((node, index) => {
    if (index <= skipUntil) return;
    // 들여쓴 블록(목록 밖 들여쓴 코드 펜스 등)의 의미를 잃지 않도록 줄 시작부터 자른다
    let start = node.position.start.offset;
    while (start > 0 && markdown[start - 1] !== "\n") start -= 1;
    const span = details ? detailsSpan(markdown, tree.children, index, start) : 0;
    if (span > 1) {
      const end = tree.children[index + span - 1].position.end.offset;
      blocks.push({ node, start, end, source: markdown.slice(start, end), childCount: span, details: true });
      skipUntil = index + span - 1;
      return;
    }
    const block ={ node, start, end: node.position.end.offset, source: markdown.slice(start, node.position.end.offset), childCount: 1 };
    // 표 바로 윗줄의 칸 너비 메모(<!-- wenote:table ... -->)는 표와 한 블록으로 읽는다 (tableWidths.js)
    const prev = blocks.at(-1);
    const widths = prev?.node.type === "html" && node.type === "table" ? parseTableWidthsComment(prev.node.value) : null;
    const isAttached =
      widths &&
      prev.childCount === 1 &&
      widths.length === node.children[0]?.children.length &&
      prev.node.value === formatTableWidthsComment(widths) &&
      /^\r?\n$/.test(markdown.slice(prev.end, start));
    if (!isAttached) {
      blocks.push(block);
      return;
    }
    blocks[blocks.length - 1] = {
      node,
      start: prev.start,
      end: block.end,
      source: markdown.slice(prev.start, block.end),
      tableSource: block.source,
      widths,
      childCount: 2,
    };
  });
  return blocks;
};

const rawNode = (source, kind) => ({ type: "rawMarkdown", attrs: { source, kind } });

/**
 * 할 일과 보통 항목이 섞인 목록: 변환기는 글머리 목록과 할 일 목록으로 나눠 읽는다. 마크다운에서는 목록 하나이므로
 * 할 일 목록 하나로 합치고 보통 항목은 체크 상자 없는 할 일 항목(plain)으로 둔다 (editorExtensions.js MixedTaskItem).
 */
const mergeMixedTaskList = (json, node) => {
  if (node.type !== "list" || node.ordered || !node.children.some((item) => typeof item.checked === "boolean")) return null;
  const parts = json?.content || [];
  if (parts.length < 2 || !parts.every((part) => part.type === "bulletList" || part.type === "taskList")) return null;
  const items = parts.flatMap((part) =>
    (part.content || []).map((item) =>
      part.type === "taskList" ? item : { type: "taskItem", attrs: { checked: false, plain: true }, content: item.content }
    )
  );
  if (items.length !== node.children.length) return null;
  return { type: "doc", content: [{ type: "taskList", attrs: { loose: Boolean(node.spread) }, content: items }] };
};

const isEmptyParagraph = (node) => node?.type === "paragraph" && !node.content?.length;
// 빈 문단의 표기 (앞뒤 빈칸·줄바꿈 허용. trim()은 \u00a0도 지우므로 쓰지 않는다)
const EMPTY_PARAGRAPH_SOURCE = /^[ \t\r\n]*(?:&nbsp;|\u00a0)[ \t\r\n]*$/;

/*
 * 블록 바꾸기 기억 (2026-11-10)
 * 블록 하나를 바꾸는 일(convertBlock: 변환기로 읽고 → 다시 쓰고 → 원문과 뜻이 같은지 두 번 읽어 견준다)이 문서 불러오기 시간의
 * 절반쯤이다(1,000블록 5만 8천 자 문서 622ms 중 280ms). 함께 쓰는 문서는 저장될 때마다 화면과 협업 서버가 저장본 전체를
 * 다시 읽어 대응표를 만드는데, 그때 바뀐 블록은 한두 개뿐이다. 같은 블록(같은 원문·같은 뜻)은 바꾼 결과를 기억해 두고 다시 쓴다.
 * 결과는 변환기(manager)·블록 원문·블록의 뜻(mdast, 자리 정보 뺌)만으로 정해진다. 같은 원문도 문서의 다른 곳에 따라
 * 뜻이 달라질 수 있어(링크 정의가 있으면 "[이름]"이 참조 링크) 뜻을 열쇠에 함께 넣는다.
 * 기억한 것은 JSON 글로 두고 꺼낼 때마다 새 객체로 만든다 (돌려준 문서를 누가 고쳐도 기억이 바뀌지 않게).
 */
// 기억해 두는 블록 수(entries)와 열쇠·결과 글자 수의 합(chars) 상한. 넘으면 오래 안 쓴 것부터 버린다 (시험에서 줄여 본다)
export const convertCacheLimits = { entries: 20000, chars: 8_000_000 };
const convertCaches = new WeakMap();
const convertCacheOf = (manager) => {
  let cache = convertCaches.get(manager);
  if (!cache) {
    cache = { map: new Map(), chars: 0 };
    convertCaches.set(manager, cache);
  }
  return cache;
};
const NOT_CONVERTIBLE = "";
const rememberConverted = (cache, key, value) => {
  const size = key.length + value.length;
  // 아주 큰 블록 하나가 기억을 다 차지하지 않게 한다
  if (size > convertCacheLimits.chars / 8) return;
  cache.map.set(key, value);
  cache.chars += size;
  // Map은 넣은 차례로 돈다: 맨 앞이 가장 오래 안 쓴 것 (꺼낼 때 다시 넣어 뒤로 보낸다)
  for (const [oldKey, oldValue] of cache.map) {
    if (cache.map.size <= convertCacheLimits.entries && cache.chars <= convertCacheLimits.chars) break;
    cache.map.delete(oldKey);
    cache.chars -= oldKey.length + oldValue.length;
  }
};
/** 시험용: 기억한 블록 수 (변환기마다) */
export const convertCacheSize = (manager) => convertCaches.get(manager)?.map.size ?? 0;
/** 시험용: 기억을 비운다 */
export const clearConvertCache = (manager) => convertCaches.delete(manager);

// 블록 하나를 편집기 노드로 바꾼다. 바꿀 수 없으면 null. nodeKey(블록의 뜻: stripPositions(node))를 주면 결과를 기억한다
const convertBlock = (block, manager, nodeKey = null) => {
  if (nodeKey == null) return convertBlockNow(block, manager);
  const cache = convertCacheOf(manager);
  const key = `${block.childCount}\u0000${nodeKey}\u0000${block.source}`;
  const hit = cache.map.get(key);
  if (hit !== undefined) {
    cache.map.delete(key);
    cache.map.set(key, hit);
    return hit === NOT_CONVERTIBLE ? null : JSON.parse(hit);
  }
  const content = convertBlockNow(block, manager);
  rememberConverted(cache, key, content ? JSON.stringify(content) : NOT_CONVERTIBLE);
  return content;
};

const convertBlockNow = ({ node, source, tableSource, widths, details }, manager) => {
  const isSafeType = SAFE_BLOCK_TYPES.has(node.type) || node.type === "html";
  // 묶은 <details> 블록은 여는 줄이 HTML이어도, 토글 블록 하나로 읽히고 아래에서 뜻이 같다고 볼 때만 바꾼다
  if (!details && (!isSafeType || containsUnsafe(node))) return null;
  try {
    let json = manager.parse(tableSource ?? source);
    if (details && json?.content?.[0]?.type !== "toggleBlock") return null;
    json = mergeMixedTaskList(json, node) || json;
    if (widths && json?.content?.[0]?.type === "table") json.content[0].attrs = { ...json.content[0].attrs, colWidths: widths };
    // 블록 하나가 노드 여러 개로 나뉘면 저장할 때 원문 표기를 재사용할 수 없으므로 원문 블록으로 둔다
    if (json?.content?.length !== 1) return null;
    // 위룸: &nbsp;(또는 그 글자)만 든 문단은 빈 문단이다. 위룸 편집기가 빈 문단을 이렇게 쓴다 (editorExtensions.js SafeParagraph).
    // 혼자 쓰면 변환기가 빈 문서로 보고 ""를 돌려주므로 따로 받는다. 전에는 원문 블록이 되었다.
    // 다른 편집기는 빈 문단을 빈 줄로 쓰므로 전처럼 원문 블록으로 둔다 (빈 문단으로 읽으면 저장할 때 빠진다).
    if (manager.site && isEmptyParagraph(json.content[0]) && EMPTY_PARAGRAPH_SOURCE.test(source)) return json.content;
    if (isSameMarkdown(source, manager.serialize(json), manager)) return json.content;
  } catch {
    // 원문 블록으로 둔다
  }
  return null;
};

// converted: 블록마다 convertBlock 결과를 모아 두는 곳. 문서 전체 검사를 다시 할 때(아래 attempt) 블록마다 다시 바꾸지 않는다.
// blockKeys: 블록마다 그 뜻(stripPositions). 주면 바꾼 결과를 기억해 다음에 같은 블록을 만나면 다시 쓴다 (convertBlock)
const buildDoc = (blocks, manager, forcedRaw, converted = [], blockKeys = null) => {
  const content = [];
  const sources = [];
  blocks.forEach((block, index) => {
    const { node, source } = block;
    if (!forcedRaw.has(index) && converted[index] === undefined) converted[index] = convertBlock(block, manager, blockKeys?.[index] ?? null);
    const nodes = (!forcedRaw.has(index) && converted[index]) || [rawNode(source, describeBlock(node))];
    content.push(...nodes);
    // 블록 하나가 노드 하나로 바뀐 경우에만 원문을 그대로 재사용할 수 있다
    nodes.forEach(() => sources.push(nodes.length === 1 ? index : null));
  });
  if (!content.length) return { doc: { type: "doc", content: [{ type: "paragraph" }] }, sources: [null] };
  return { doc: { type: "doc", content }, sources };
};

/**
 * 문서 전체를 이어 쓴 결과에서 원문과 뜻이 달라진 블록들을 한 번에 찾는다 (블록마다 다시 검사하지 않게).
 * 블록을 하나씩 직렬화해 빈 줄로 이은 것이 문서 전체 직렬화와 같을 때만 쓸 수 있다. 쓸 수 없으면 null.
 * 이어진 블록들이 함께 달라졌으면(앞 블록이 다음 블록을 삼킨 경우 등) 맨 앞 블록만 돌려준다.
 */
const findMismatchedBlocks = (doc, blocks, serialized, output, original, blockOfChild, pieceOf) => {
  if (doc.content.length !== blocks.length) return null;
  const starts = [];
  let offset = 0;
  for (const node of doc.content) {
    starts.push(offset);
    offset += pieceOf(node).length + 2;
  }
  if (offset - 2 !== serialized.length || doc.content.map(pieceOf).join("\n\n") !== serialized) return null;
  const outputByBlock = blocks.map(() => []);
  for (const child of output) {
    const at = child.position?.start?.offset;
    if (!Number.isInteger(at)) return null;
    let low = 0;
    let high = starts.length - 1;
    while (low < high) {
      const middle = (low + high + 1) >> 1;
      if (starts[middle] <= at) low = middle;
      else high = middle - 1;
    }
    outputByBlock[low].push(stripPositions(child));
  }
  const originalByBlock = blocks.map(() => []);
  original.forEach((key, index) => originalByBlock[blockOfChild[index]].push(key));
  const mismatched = [];
  let previous = false;
  blocks.forEach((_, index) => {
    const same =
      outputByBlock[index].length === originalByBlock[index].length &&
      outputByBlock[index].every((key, i) => key === originalByBlock[index][i]);
    if (!same && !previous) mismatched.push(index);
    previous = !same;
  });
  return mismatched.length ? mismatched : null;
};

/**
 * 마크다운을 Tiptap 문서(JSON)로 바꾼다.
 * @param {string} markdown
 * @param {import("@tiptap/markdown").MarkdownManager} manager 편집기와 같은 확장으로 만든 변환기
 * @returns {{ doc: object, rawCount: number, isWholeRaw: boolean, baseline: object|null }}
 */
export const markdownToEditorDoc = (markdown, manager) => {
  const source = markdown || "";
  if (!source.trim()) {
    const doc = { type: "doc", content: [{ type: "paragraph" }] };
    return {
      doc,
      rawCount: 0,
      isWholeRaw: false,
      baseline: createBaseline(doc, [0], [{ start: 0, end: source.length, source }], source),
    };
  }
  // 문서 전체는 한 번만 읽는다 (전에는 블록 나누기와 뜻 견주기에 따로 두 번 읽었다)
  const tree = parseMdast(source, manager);
  const blocks = splitBlocks(source, tree, { details: Boolean(manager?.details) });
  const forcedRaw = new Set();
  const original = tree.children.map(stripPositions);
  // 메모와 표를 한 블록으로 읽었으므로 mdast 번호를 블록 번호로 바꾼다
  const blockOfChild = blocks.flatMap((block, blockIndex) => Array(block.childCount).fill(blockIndex));
  // 블록마다 그 뜻 (메모와 한 블록이 된 표는 표의 뜻: 블록의 마지막 mdast)
  let childEnd = 0;
  const blockKeys = blocks.map((block) => original[(childEnd += block.childCount) - 1]);
  const converted = [];
  const pieces = new WeakMap();
  const pieceOf = (node) => {
    if (!pieces.has(node)) pieces.set(node, manager.serialize({ type: "doc", content: [node] }));
    return pieces.get(node);
  };

  for (let attempt = 0; attempt < 30; attempt += 1) {
    const { doc, sources } = buildDoc(blocks, manager, forcedRaw, converted, blockKeys);
    const serialized = manager.serialize(doc);
    const output = parseMdast(serialized, manager).children;
    let diffIndex = -1;
    for (let i = 0; i < Math.max(original.length, output.length); i += 1) {
      if (!original[i] || !output[i] || original[i] !== stripPositions(output[i])) {
        diffIndex = i;
        break;
      }
    }
    if (diffIndex === -1) {
      // 문서 머리 정보(frontmatter)는 속성 목록으로 보이고 원래 위지위그로 고치는 것이 아니므로 알림에 세지 않는다
      const rawCount = doc.content.filter((node) => node.type === "rawMarkdown" && node.attrs.kind !== "frontmatter").length;
      return { doc, rawCount, isWholeRaw: false, baseline: createBaseline(doc, sources, blocks, source) };
    }
    const mismatched = findMismatchedBlocks(doc, blocks, serialized, output, original, blockOfChild, pieceOf) || [
      blockOfChild[Math.min(diffIndex, blockOfChild.length - 1)],
    ];
    let changed = false;
    for (const index of mismatched) {
      if (!forcedRaw.has(index) || (index > 0 && !forcedRaw.has(index - 1))) {
        forcedRaw.add(index);
        if (index > 0) forcedRaw.add(index - 1);
        changed = true;
      } else if (index + 1 < blocks.length && !forcedRaw.has(index + 1)) {
        // 다음 블록과 붙어 의미가 바뀌는 경우(번호 기호가 다른 목록 두 개가 하나로 합쳐지는 등) 다음 블록도 원문으로 둔다
        forcedRaw.add(index + 1);
        changed = true;
      }
    }
    if (!changed) break;
  }
  const wholeDoc = { type: "doc", content: [rawNode(source, "문서 전체")] };
  const wholeBlock = [{ start: 0, end: source.length, source }];
  return { doc: wholeDoc, rawCount: 1, isWholeRaw: true, baseline: createBaseline(wholeDoc, [0], wholeBlock, source) };
};

// 불러올 때의 최상위 노드 → 원문 대응표. 저장할 때 고치지 않은 블록은 원문 표기(블록 사이 공백 포함) 그대로 쓴다.
const createBaseline = (doc, blockIndexes, blocks, original) => {
  const map = new Map();
  doc.content.forEach((node, index) => {
    const blockIndex = blockIndexes[index];
    if (blockIndex == null) return;
    const key = JSON.stringify(node);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(blockIndex);
  });
  const gaps = blocks.map((block, index) => (index < blocks.length - 1 ? original.slice(block.end, blocks[index + 1].start) : ""));
  return {
    map,
    blockIndexes,
    sources: blocks.map((block) => block.source),
    gaps,
    prefix: blocks.length ? original.slice(0, blocks[0].start) : "",
    suffix: blocks.length ? original.slice(blocks[blocks.length - 1].end) : "",
    lastIndex: blocks.length - 1,
  };
};

// 편집기가 문서 끝에 자동으로 붙이는 빈 문단(trailing node)은 저장 내용에 영향이 없으므로 비교에서 뺀다
const withoutTrailingEmptyParagraphs = (content) => {
  let end = content.length;
  while (end > 1 && content[end - 1].type === "paragraph" && !content[end - 1].content?.length) end -= 1;
  return content.slice(0, end);
};

/**
 * 편집기에 불러온 직후의 문서(JSON)로 대응표의 키를 다시 만든다.
 * 편집기는 기본 속성값(표 칸의 colspan, 목록의 start 등)을 채워 넣으므로, 변환 직후 JSON을 키로 쓰면
 * 고치지 않은 블록도 "바뀐 블록"으로 보여 표기가 새로 직렬화된다.
 * @param {object|null} baseline markdownToEditorDoc이 돌려준 baseline
 * @param {object} editorDoc 편집기의 getJSON() 결과
 */
export const rekeyBaseline = (baseline, editorDoc) => {
  if (!baseline || !editorDoc?.content) return baseline;
  const content = withoutTrailingEmptyParagraphs(editorDoc.content);
  if (content.length !== baseline.blockIndexes.length) return baseline;
  const map = new Map();
  content.forEach((node, index) => {
    const blockIndex = baseline.blockIndexes[index];
    if (blockIndex == null) return;
    const key = JSON.stringify(node);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(blockIndex);
  });
  return { ...baseline, map };
};

/**
 * 마크다운을 편집기에 불러온 직후와 같은 문서(JSON)와 대응표로 만든다. 편집기 화면 없이 쓴다
 * (함께 쓰는 문서: 서버가 첫 문서를 만들 때, 저장할 때 직전 저장본으로 대응표를 만들 때).
 * 편집기가 채우는 기본 속성값은 스키마로 채우고, 끝이 문단이 아니면 편집기처럼 빈 문단을 붙인다.
 * @param {string} markdown
 * @param {import("@tiptap/markdown").MarkdownManager} manager
 * @param {import("@tiptap/pm/model").Schema} schema 편집기와 같은 확장으로 만든 스키마
 */
export const markdownToLoadedDoc = (markdown, manager, schema) => {
  const result = markdownToEditorDoc(markdown, manager);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  if (doc.content.at(-1)?.type !== "paragraph") doc.content.push({ type: "paragraph" });
  return { ...result, doc, baseline: rekeyBaseline(result.baseline, doc) };
};

// 가운데(앞뒤가 같은 부분을 뺀 나머지)가 이보다 크면 순서 맞추기(LCS)를 하지 않는다 (입력마다 부르므로)
const MAX_ALIGN_CELLS = 250000;

/**
 * 지금 블록마다 불러올 때의 블록 번호를 찾는다 (고치지 않은 블록이면 그 번호, 아니면 null).
 * 같은 내용의 블록이 여러 개일 때 앞쪽 하나를 고치면 뒤쪽이 앞 자리를 가져가 빈 줄·파일 끝이 어긋나므로,
 * 1) 앞뒤로 같은 부분을 그대로 잇고 2) 가운데는 순서를 지키는 가장 긴 짝(LCS)으로 잇고
 * 3) 남은 블록(끌어 옮긴 블록 등)은 같은 내용의 남은 원래 블록에 잇는다.
 * @param {string[]} keys 지금 블록의 JSON
 */
const matchBlocks = (keys, baseline) => {
  const originalKeys = [];
  for (const [key, list] of baseline.map) for (const index of list) originalKeys[index] = key;
  const matched = new Array(keys.length).fill(null);
  const used = new Set();
  const pair = (current, original) => {
    matched[current] = original;
    used.add(original);
  };
  let start = 0;
  while (start < keys.length && start < originalKeys.length && keys[start] === originalKeys[start]) pair(start, start++);
  let endKey = keys.length - 1;
  let endOriginal = originalKeys.length - 1;
  while (endKey >= start && endOriginal >= start && keys[endKey] === originalKeys[endOriginal]) pair(endKey--, endOriginal--);
  const rows = endKey - start + 1;
  const cols = endOriginal - start + 1;
  if (rows > 0 && cols > 0 && rows * cols <= MAX_ALIGN_CELLS) {
    // lengths[i][j]: keys[start+i..], originalKeys[start+j..]의 가장 긴 공통 순서 길이
    const lengths = Array.from({ length: rows + 1 }, () => new Uint32Array(cols + 1));
    for (let i = rows - 1; i >= 0; i -= 1) {
      for (let j = cols - 1; j >= 0; j -= 1) {
        lengths[i][j] =
          keys[start + i] === originalKeys[start + j] ? lengths[i + 1][j + 1] + 1 : Math.max(lengths[i + 1][j], lengths[i][j + 1]);
      }
    }
    for (let i = 0, j = 0; i < rows && j < cols; ) {
      if (keys[start + i] === originalKeys[start + j]) {
        pair(start + i, start + j);
        i += 1;
        j += 1;
      } else if (lengths[i + 1][j] >= lengths[i][j + 1]) i += 1;
      else j += 1;
    }
  }
  const queues = new Map([...baseline.map.entries()].map(([key, list]) => [key, list.filter((index) => !used.has(index))]));
  keys.forEach((key, index) => {
    if (matched[index] != null) return;
    const queue = queues.get(key);
    if (queue?.length) matched[index] = queue.shift();
  });
  return matched;
};

// 불러올 때의 블록마다 { 노드 JSON, 그 노드를 변환기가 쓴 마크다운 } (고친 블록에 원래 표기를 되살릴 때 쓴다)
const originalSpellings = new WeakMap();
const originalSpellingOf = (baseline, blockIndex, manager) => {
  let list = originalSpellings.get(baseline.map);
  if (!list) {
    list = [];
    for (const [key, indexes] of baseline.map) for (const index of indexes) list[index] = { key };
    originalSpellings.set(baseline.map, list);
  }
  const entry = list[blockIndex];
  if (!entry) return null;
  if (entry.serialized === undefined) {
    try {
      entry.serialized = manager.serialize({ type: "doc", content: [JSON.parse(entry.key)] });
    } catch {
      entry.serialized = null;
    }
  }
  return entry.serialized;
};

/**
 * 고친 블록을 마크다운으로 쓴다. 원래 자리(blockIndex)를 알면 사용자가 고친 곳만 바꾸고 나머지는 원래 표기를 지킨다
 * (목록 기호·들여쓰기·밑줄 제목·\ 없는 괄호 등, spellingMerge.js). 뜻이 달라지면 변환기가 쓴 것을 그대로 쓴다.
 */
/**
 * 블록 하나를 변환기로 쓴다. 표 직렬화는 앞뒤에 줄바꿈을 붙인다. 블록 사이 빈 줄은 따로 넣으므로 떼어 낸다
 * (빈 줄이 두 번 생기지 않게).
 * 빈칸 글자(&nbsp;·전각 빈칸)만 든 문단은 혼자 쓰면 변환기가 빈 문서로 보고 ""를 돌려준다. 그러면 이어 쓴 글에서
 * 그 문단이 빠져 뜻이 달라지고 문서 전체를 다시 쓰게 된다(한글·웹에서 붙여 넣은 빈 줄에 흔하다). 앞에 문단을 하나 두고 써서 떼어 낸다.
 */
const serializeBlock = (node, manager) => {
  // 위룸: 빈 문단은 문서 안에서 &nbsp;로 쓴다 (SafeParagraph). 혼자 쓰면 변환기가 빈 문서로 보고 ""를 돌려준다.
  if (manager?.site && isEmptyParagraph(node)) return "&nbsp;";
  const piece = manager.serialize({ type: "doc", content: [node] }).replace(/^\n+|\n+$/g, "");
  if (piece || node.type !== "paragraph" || !node.content?.length) return piece;
  const marker = "wenote-block-start";
  const joined = manager.serialize({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: marker }] }, node] });
  return joined.startsWith(`${marker}\n\n`) ? joined.slice(marker.length + 2).replace(/\n+$/, "") : piece;
};

const serializeEditedBlock = (node, blockIndex, manager, baseline) => {
  const theirs = serializeBlock(node, manager);
  if (blockIndex == null || node.type === "rawMarkdown") return theirs;
  const base = originalSpellingOf(baseline, blockIndex, manager);
  const ours = baseline.sources[blockIndex];
  if (ours == null) return theirs;
  // 뜻이 원래 블록과 같으면 원래 표기 그대로. 마크다운으로 정확히 못 쓰는 블록(제목 끝 빈칸 등)은 다시 읽은 블록과
  // 짝이 맞지 않아 저장할 때마다 '고친 블록'이 되는데, 그때마다 빈칸 차이를 원래 표기에 덧붙여 빈칸이 쌓였다.
  if (isSameMarkdown(ours, theirs, manager)) return ours;
  if (base == null) return theirs;
  const accept = (merged) => isSameMarkdown(merged, theirs, manager);
  return (
    (node.type === "table" && mergeTableRows(base, ours, theirs, accept)) ||
    mergeSpelling(base, ours, theirs, accept) ||
    (node.type === "list" && mergeListItems(base, ours, theirs, manager)) ||
    theirs
  );
};

// 목록의 맨 앞 칸에서 시작하는 항목 줄 (들여 쓴 하위 항목은 위 항목에 속한다)
const LIST_ITEM_START = /^ {0,3}(?:[-*+]|\d{1,9}[.)])(?:[ \t]|$)/;
const splitListItems = (text) => {
  const chunks = [];
  for (const line of text.split(/(?<=\n)/)) {
    if (!chunks.length || LIST_ITEM_START.test(line)) chunks.push(line);
    else chunks[chunks.length - 1] += line;
  }
  return chunks;
};

/**
 * 목록 전체를 한꺼번에 원래 표기로 맞추지 못할 때(고친 항목의 표기가 이웃과 얽힘) 항목마다 따로 맞춘다.
 * 고치지 않은 항목은 원래 표기 그대로, 고친 항목은 맞추지 못하면 그 항목만 변환기 표기를 쓴다.
 * 항목 수가 셋 다 같지 않거나 이은 결과의 뜻이 변환기가 쓴 것과 다르면 null.
 */
const mergeListItems = (base, ours, theirs, manager) => {
  const [baseItems, oursItems, theirsItems] = [base, ours, theirs].map(splitListItems);
  if (baseItems.length < 2 || baseItems.length !== oursItems.length || baseItems.length !== theirsItems.length) return null;
  const merged = theirsItems.map((theirsItem, index) => {
    if (baseItems[index] === theirsItem) return oursItems[index];
    const accept = (candidate) => isSameMarkdown(candidate, theirsItem, manager);
    return mergeSpelling(baseItems[index], oursItems[index], theirsItem, accept) || theirsItem;
  });
  const joined = merged.join("");
  return isSameMarkdown(joined, theirs, manager) ? joined : null;
};

// 이보다 긴 문서는 고친 블록 둘레만 다시 읽어 뜻을 견준다. 입력을 멈출 때마다(ContentEditor) 문서 전체를
// 두 번 읽으면 100KB 문서에서 0.2~0.5초씩 멈춘다.
const LOCAL_CHECK_LENGTH = 20000;

/**
 * 고친 블록(과 원래 공백이 아닌 자리)마다 앞뒤 블록 하나씩을 붙인 구간에서, 원래 표기로 이은 글이
 * 변환기가 쓴 글과 뜻이 같은지 본다. 고치지 않은 블록과 그 사이 공백은 불러올 때 문서 전체로 확인했으므로
 * 달라질 수 있는 곳은 고친 곳 둘레뿐이다. 문서 전체에 영향을 줄 수 있는 원문 블록(링크 정의 등)을 고쳤거나
 * 앞 블록에 따라 쓰는 법이 달라지는 빈 문단이 끼어 있으면 false (문서 전체를 견준다).
 */
const isSameAroundEdits = (nodes, matched, positions, pieces, gaps, manager) => {
  const touched = [];
  for (let index = 0; index < nodes.length; index += 1) {
    if (matched[index] == null && nodes[index].type === "rawMarkdown") return false;
    const sameGap = index === 0 ? positions[0] === 0 : positions[index - 1] != null && positions[index] === positions[index - 1] + 1;
    if (matched[index] == null || !sameGap) touched.push(index);
  }
  // 고친 블록 없이 블록만 지웠으면(마지막 블록 등) 문서 전체를 견준다
  if (!touched.length) return false;
  const windows = [];
  for (const index of touched) {
    const from = Math.max(0, index - 1);
    const to = Math.min(nodes.length - 1, index + 1);
    const previous = windows.at(-1);
    if (previous && from <= previous[1] + 1) previous[1] = Math.max(previous[1], to);
    else windows.push([from, to]);
  }
  for (const [from, to] of windows) {
    let mine = "";
    let canonical = "";
    for (let index = from; index <= to; index += 1) {
      const node = nodes[index];
      if (node.type === "paragraph" && !node.content?.length) return false;
      if (index > from) {
        mine += gaps[index];
        canonical += "\n\n";
      }
      mine += pieces[index];
      canonical += serializeBlock(node, manager);
    }
    if (!isSameMarkdown(mine, canonical, manager)) return false;
  }
  return true;
};

/**
 * Tiptap 문서(JSON)를 마크다운으로 바꾼다. 원문 블록은 보관한 원문을 그대로 쓴다.
 * baseline이 있으면 불러온 뒤 고치지 않은 블록은 원문 표기 그대로 두고, 고친 블록만 새로 직렬화한다
 * (한 줄 수정으로 문서 전체의 표기가 바뀌지 않게). 조합 결과의 의미가 전체 직렬화와 다르면 전체 직렬화를 쓴다.
 */
export const editorDocToMarkdown = (editorDoc, manager, baseline = null) => {
  // 넣고 비워 둔 원문 블록은 빈 줄만 남기므로 저장하지 않는다
  const kept = editorDoc?.content?.filter((node) => node.type !== "rawMarkdown" || node.attrs?.source?.trim());
  // 메모 내용(memos.js)은 편집 화면에 보이지 않아 그 뒤에 글을 이어 쓸 수 있다. 저장할 때는 늘 맨 끝에 둔다.
  const content = kept && [
    ...withoutTrailingEmptyParagraphs(kept.filter((node) => node.type !== "memoStore")),
    ...kept.filter((node) => node.type === "memoStore"),
  ];
  const doc = content ? { ...editorDoc, content: content.length ? content : kept } : editorDoc;
  if (!baseline || !doc?.content?.length) return manager.serialize(doc);
  const matched = matchBlocks(
    doc.content.map((node) => JSON.stringify(node)),
    baseline
  );
  // 고친 블록 하나가 원래 자리를 그대로 차지한 경우(앞뒤 블록이 원래 순서) 그 자리의 원래 공백을 쓰도록 위치를 추론한다
  const last = doc.content.length - 1;
  // 이어진 고친 블록(짝 없는 블록의 연속)도 앞뒤 짝 사이의 원래 블록 수와 같으면 순서대로 원래 자리로 짝짓는다
  const positions = matched.slice();
  for (let from = 0; from <= last; from += 1) {
    if (matched[from] != null) continue;
    let to = from;
    while (to < last && matched[to + 1] == null) to += 1;
    const before = from > 0 ? matched[from - 1] : -1;
    const after = to < last ? matched[to + 1] : baseline.lastIndex + 1;
    if (after - before - 1 === to - from + 1) for (let index = from; index <= to; index += 1) positions[index] = before + 1 + (index - from);
    from = to;
  }
  // 바로 이어진 같은 종류 목록은 기호를 바꿔 쓴다 (listRuns.js). 고친 블록도 앞 블록에 맞춰 써야 한다.
  const nodes = separateAdjacentLists(doc.content);
  const pieces = [];
  const gaps = [];
  const head = positions[0] === 0 ? baseline.prefix : "";
  let composed = head;
  nodes.forEach((node, index) => {
    let gap = "";
    if (index > 0) {
      const prev = positions[index - 1];
      const current = positions[index];
      gap = prev != null && current === prev + 1 ? baseline.gaps[prev] : "\n\n";
    }
    let piece = matched[index] != null ? baseline.sources[matched[index]] : serializeEditedBlock(node, positions[index], manager, baseline);
    // 빈칸뿐인 조각(빈 제목 등)은 빈 줄만 늘린다. 다시 읽으면 앞뒤 공백에 섞여, 저장할 때마다 그 위에 또 붙었다.
    // (trim()은 \u00a0도 지우므로 쓰지 않는다. &nbsp; 글자만 든 문단은 지키는 조각이다)
    if (manager?.site && matched[index] == null && /^[ \t\r\n]*$/.test(piece)) {
      piece = "";
      gap = "";
    }
    gaps.push(gap);
    pieces.push(piece);
    composed += gap + piece;
  });
  // 파일 끝 공백(마지막 줄바꿈)은 마지막 블록을 고치거나 지워도 원래대로 둔다
  const tail = positions[last] === baseline.lastIndex || !baseline.suffix.trim() ? baseline.suffix : "";
  composed += tail;
  // 고친 것이 없으면 불러온 원문 그대로다 (불러올 때 원문과 편집기 문서의 뜻이 같음을 확인했다)
  if (matched.length === baseline.lastIndex + 1 && matched.every((value, index) => value === index)) return composed;
  if (composed.length >= LOCAL_CHECK_LENGTH && isSameAroundEdits(nodes, matched, positions, pieces, gaps, manager)) return composed;
  const serialized = manager.serialize(doc);
  if (isSameMarkdown(composed, serialized, manager)) return composed;
  return repairComposed(nodes, pieces, gaps, head, tail, serialized, manager) ?? serialized;
};

// 고친 곳 때문에 이웃 블록과 붙어 뜻이 바뀔 때 다시 쓰는 블록 수의 상한 (넘으면 문서 전체를 변환기로 쓴다)
const MAX_REPAIRS = 8;

/**
 * 원래 표기로 이은 글이 이웃 블록과 붙어 뜻이 달라졌을 때(예: 사이 문단을 지워 들여쓴 코드 두 개가 하나로 합쳐짐)
 * 문서 전체를 다시 쓰는 대신, 처음 달라진 자리의 블록만 변환기 표기로 바꿔 가며 다시 맞춰 본다.
 * 다른 블록은 원래 표기 그대로 둔다. 맞추지 못하면 null.
 */
const repairComposed = (nodes, pieces, gaps, head, tail, serialized, manager) => {
  const want = parseMdast(serialized, manager).children.map(stripPositions);
  const current = [...pieces];
  const canonical = new Set();
  for (let attempt = 0; attempt < MAX_REPAIRS; attempt += 1) {
    const starts = [];
    let text = head;
    current.forEach((piece, index) => {
      text += gaps[index];
      starts.push(text.length);
      text += piece;
    });
    text += tail;
    const got = parseMdast(text, manager).children;
    const diff = Array.from({ length: Math.max(got.length, want.length) }, (_, i) => i).find(
      (i) => !got[i] || !want[i] || stripPositions(got[i]) !== want[i]
    );
    if (diff === undefined) return text;
    // 처음 달라진 mdast 블록이 시작하는 조각. 이미 변환기 표기면 다음 조각을 바꾼다
    const at = got[diff]?.position?.start?.offset ?? text.length;
    let index = 0;
    while (index + 1 < starts.length && starts[index + 1] <= at) index += 1;
    while (index < current.length && canonical.has(index)) index += 1;
    if (index >= current.length) return null;
    canonical.add(index);
    current[index] = serializeBlock(nodes[index], manager);
  }
  return null;
};

/** 원문 블록이 HTML 주석 하나뿐이면 그 글(앞뒤 빈칸 뺌), 아니면 null (RawMarkdownView가 주석을 옅게 보여 줄 때 쓴다) */
export const htmlCommentText = (source) => {
  const match = /^<!--([\s\S]*?)-->$/.exec(String(source ?? "").trim());
  return match && !match[1].includes("-->") ? match[1].trim() : null;
};
