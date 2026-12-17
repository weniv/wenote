// HTML 파일 ↔ 블록 편집기(마크다운)
//
// 단순한 HTML(제목·문단·목록·인용·코드·표·이미지 정도)은 마크다운으로 바꿔 블록 편집기(ContentEditor)로 연다.
// <body>의 최상위 블록마다 원문 HTML과 바꾼 마크다운을 짝지어 두고, 저장할 때 마크다운 블록이 그대로면
// 원문 HTML을 그대로 쓰고 고친 블록만 다시 HTML로 만든다. <head>와 블록 사이 공백·들여쓰기도 그대로 둔다.
//
// CSS·스크립트가 있거나 마크다운으로 옮기면 모양이 달라지는 HTML(보고서·제안서 등)은 "문서 모양 그대로"로 연다
// (classifyHtml). wenote가 내보낸 HTML은 마크다운으로 옮길 수 없는 블록(Mermaid 그림 등)을 원문 블록으로 둔다.
import { unified } from "unified";
import { fromHtml } from "hast-util-from-html";
import rehypeRemark from "rehype-remark";
import rehypeRaw from "rehype-raw";
import rehypeStringify from "rehype-stringify";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import remarkStringify from "remark-stringify";
import { headingSlug, headingSlugs } from "../../../editor/lib/headingSlug.js";

export const WENOTE_GENERATOR = "wenote";

// 마크다운으로 옮겨도 모양이 같은 요소와 속성 (hast 속성 이름)
const SIMPLE_ELEMENTS = {
  h1: [], h2: [], h3: [], h4: [], h5: [], h6: [],
  p: [], br: [], hr: [], blockquote: [],
  ul: ["className"], ol: ["start", "className"], li: ["className"],
  pre: [], code: ["className"],
  em: [], i: [], strong: [], b: [], del: [], s: [],
  a: ["href", "title"],
  img: ["src", "alt", "title"],
  table: [], thead: [], tbody: [], tr: [], th: ["align"], td: ["align"],
  input: ["type", "checked", "disabled"],
};
// GFM이 만드는 클래스만 허용한다
const SIMPLE_CLASS = /^(language-[\w+#.-]+|contains-task-list|task-list-item)$/;
const BLOCK_ELEMENTS = new Set(["h1", "h2", "h3", "h4", "h5", "h6", "p", "hr", "blockquote", "ul", "ol", "pre", "table", "div", "figure", "section", "article", "aside", "header", "footer", "nav", "main", "details", "dl", "address", "form", "fieldset", "center"]);

const isWhitespace = (node) => node.type === "text" && !node.value.trim();

const HEADING = /^h[1-6]$/;
const textOfNode = (node) => (node.type === "text" ? node.value : (node.children || []).map(textOfNode).join(""));
/** 제목의 id가 글로 다시 만들 수 있는 주소 이름(내보내기·GitHub 규칙, 같은 이름 번호 포함)인지 */
const isGeneratedHeadingId = (node, id) => {
  const slug = headingSlug(textOfNode(node));
  return typeof id === "string" && (id === slug || (id.startsWith(`${slug}-`) && /^\d+$/.test(id.slice(slug.length + 1))));
};

const isSimple = (node) => {
  if (node.type === "text") return true;
  if (node.type !== "element") return false;
  const allowed = SIMPLE_ELEMENTS[node.tagName];
  if (!allowed) return false;
  for (const [key, value] of Object.entries(node.properties || {})) {
    // 제목의 id는 내보낼 때 다시 만드는 주소 이름이면 블록으로 연다 (목차 링크용, wenote가 내보낸 HTML)
    if (key === "id" && HEADING.test(node.tagName) && isGeneratedHeadingId(node, value)) continue;
    if (!allowed.includes(key)) return false;
    if (key === "className" && !value.every((name) => SIMPLE_CLASS.test(name))) return false;
    if (key === "type" && value !== "checkbox") return false;
  }
  return node.children.every(isSimple);
};

const isWenoteHtml = (tree) => {
  const head = findChild(tree, "head");
  return !!head?.children.some(
    (node) => node.type === "element" && node.tagName === "meta" && node.properties.name === "generator" && String(node.properties.content).startsWith(WENOTE_GENERATOR)
  );
};

const findChild = (node, tagName) => {
  if (node.type === "element" && node.tagName === tagName) return node;
  for (const child of node.children || []) {
    const found = findChild(child, tagName);
    if (found) return found;
  }
  return null;
};

// 머리(head)에 이런 것이 있으면 문서 고유 모양이 있는 것이다
const headHasStyling = (head) =>
  !!head?.children.some(
    (node) =>
      node.type === "element" &&
      (["style", "script", "base"].includes(node.tagName) || (node.tagName === "link" && (node.properties.rel || []).includes("stylesheet")))
  );

// ── 블록 나누기 ───────────────────────────────────────────────────────

const toMarkdownProcessor = unified()
  .use(rehypeRemark)
  .use(remarkGfm)
  .use(remarkStringify, { bullet: "-", emphasis: "*", strong: "*", fences: true, rule: "-", listItemIndent: "one" });

const hastToMarkdown = (nodes) => {
  const tree = toMarkdownProcessor.runSync({ type: "root", children: structuredClone(nodes) });
  return toMarkdownProcessor.stringify(tree).trim();
};

const toHtmlProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeRaw)
  .use(rehypeStringify);

export const markdownToHtmlFragment = (markdown) => String(toHtmlProcessor.processSync(markdown)).trim();

const markdownParser = unified().use(remarkParse).use(remarkGfm);

/** <body> 안을 블록으로 나눈다. 글자·인라인 요소가 이어진 것은 문단 하나로 묶는다. */
const splitBlocks = (body) => {
  const groups = [];
  let inline = null;
  for (const node of body.children) {
    if (isWhitespace(node)) {
      if (inline) inline.push(node);
      continue;
    }
    const isBlock = node.type === "comment" || (node.type === "element" && BLOCK_ELEMENTS.has(node.tagName));
    if (isBlock) {
      if (inline) groups.push(inline);
      inline = null;
      groups.push([node]);
    } else {
      inline ||= [];
      inline.push(node);
    }
  }
  if (inline) groups.push(inline);
  // 묶음 끝의 공백은 블록 사이 공백이다
  return groups.map((nodes) => {
    while (nodes.length && isWhitespace(nodes[nodes.length - 1])) nodes.pop();
    return nodes;
  });
};

/**
 * HTML을 블록 편집기로 열 수 있는지 보고, 열 수 있으면 블록으로 나눈다.
 * @returns {{ mode: "blocks", markdown: string, layout: object } | { mode: "page" }}
 */
export const htmlToBlocks = (source) => {
  const tree = fromHtml(source);
  const head = findChild(tree, "head");
  const body = findChild(tree, "body");
  const wenote = isWenoteHtml(tree);
  if (!body || (!wenote && headHasStyling(head))) return { mode: "page" };
  if (!wenote && !isSimpleAttributes(body)) return { mode: "page" };
  const container = wenote ? contentContainer(body) : body;

  const blocks = [];
  for (const nodes of splitBlocks(container)) {
    const start = nodes[0].position?.start?.offset;
    const end = nodes[nodes.length - 1].position?.end?.offset;
    if (!Number.isInteger(start) || !Number.isInteger(end)) return { mode: "page" };
    const html = source.slice(start, end);
    let markdown;
    if (nodes.every(isSimple)) {
      markdown = hastToMarkdown(nodes);
    } else if (wenote && !/\n[ \t]*\n/.test(html)) {
      // 마크다운으로 옮길 수 없는 블록은 원문 HTML 블록으로 둔다 (빈 줄이 없어야 한 블록으로 읽힌다)
      markdown = html.trim();
    } else {
      return { mode: "page" };
    }
    if (markdown) blocks.push({ start, end, markdown });
  }
  // 이어 붙인 마크다운을 다시 읽어도 같은 블록으로 나뉘어야 고친 블록만 찾을 수 있다
  const markdown = blocks.map((block) => block.markdown).join("\n\n");
  if (markdownBlocksOf(markdown).length !== blocks.length) return { mode: "page" };
  // wenote가 내보낸 HTML은 고쳐 쓴 제목에도 주소 이름(id)을 달아 목차 링크가 계속 동작하게 한다
  return { mode: "blocks", markdown, layout: { source, blocks, insertAt: contentEndOffset(source, container), headingIds: wenote } };
};

const isSimpleAttributes = (body) => Object.keys(body.properties || {}).length === 0;

// wenote가 내보낸 HTML은 본문을 편집 화면과 같은 서식 틀(.mdRenderer > .wmde-markdown)로 감싼다. 그 안을 블록으로 나눈다.
const WRAPPER_CLASSES = ["mdRenderer", "wmde-markdown"];
const contentContainer = (body) => {
  let container = body;
  for (;;) {
    const elements = container.children.filter((node) => !isWhitespace(node));
    const [only] = elements;
    if (elements.length !== 1 || only.type !== "element" || only.tagName !== "div") return container;
    if (!(only.properties.className || []).some((name) => WRAPPER_CLASSES.includes(name))) return container;
    container = only;
  }
};

const contentEndOffset = (source, container) => {
  const end = container.position?.end?.offset;
  if (!Number.isInteger(end)) return source.length;
  const closing = source.slice(0, end).match(new RegExp(`</${container.tagName}\\s*>$`, "i"));
  return closing ? end - closing[0].length : end;
};

const markdownBlocksOf = (markdown) =>
  markdownParser.parse(markdown).children.map((node) => markdown.slice(node.position.start.offset, node.position.end.offset));

/**
 * 블록 편집기의 마크다운을 HTML 파일 내용으로 되돌린다. 바뀌지 않은 블록은 원문 HTML을 그대로 쓴다.
 * @param {string} markdown
 * @param {object} layout htmlToBlocks의 layout
 */
export const blocksToHtml = (markdown, { source, blocks, insertAt, headingIds }) => {
  const tree = markdownParser.parse(markdown);
  const pieces = tree.children.map((node) => markdown.slice(node.position.start.offset, node.position.end.offset));
  const ids = headingIds ? headingIdsOf(tree) : null;
  const used = new Set();
  let previous = -1;
  const output = pieces.map((piece, position) => {
    // 뒤쪽에서 먼저 찾아 순서를 지키고, 없으면 옮긴 블록인지 앞쪽에서 찾는다
    let index = blocks.findIndex((block, i) => i > previous && !used.has(i) && block.markdown === piece);
    if (index < 0) index = blocks.findIndex((block, i) => !used.has(i) && block.markdown === piece);
    if (index < 0) return { html: withHeadingId(markdownToHtmlFragment(piece), ids?.get(tree.children[position])) };
    used.add(index);
    previous = index;
    return { html: source.slice(blocks[index].start, blocks[index].end), index };
  });

  if (!blocks.length) {
    const inner = output.map((item) => item.html).join("\n");
    return source.slice(0, insertAt) + (inner ? `${inner}\n` : "") + source.slice(insertAt);
  }
  const defaultGap = gapBefore(source, blocks, 0).match(/\n[ \t]*$/)?.[0] || "\n";
  let html = source.slice(0, blocks[0].start);
  output.forEach((item, position) => {
    if (position > 0) {
      const before = output[position - 1];
      // 원래 이어져 있던 두 블록은 원래 사이 공백을 쓴다
      html += before.index !== undefined && item.index === before.index + 1 ? gapBefore(source, blocks, item.index) : defaultGap;
    }
    html += item.html;
  });
  return html + source.slice(blocks[blocks.length - 1].end);
};

// 편집기의 제목 글(textContent)과 같게: 글자·인라인 코드만 (그림 설명·HTML 조각은 빼고)
const mdastText = (node) => (node.type === "text" || node.type === "inlineCode" ? node.value : node.type === "image" || node.type === "html" ? "" : (node.children || []).map(mdastText).join(""));

/** 마크다운의 모든 제목 → 주소 이름 (내보내기·편집기 목차와 같은 순서·같은 번호) */
const headingIdsOf = (tree) => {
  const headings = [];
  const visit = (node) => {
    if (node.type === "heading") headings.push(node);
    else (node.children || []).forEach(visit);
  };
  visit(tree);
  const slugs = headingSlugs(headings.map(mdastText));
  return new Map(headings.map((node, index) => [node, slugs[index]]));
};

const escapeAttribute = (value) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;");
const withHeadingId = (html, id) => (id ? html.replace(/^<h([1-6])>/, (_match, level) => `<h${level} id="${escapeAttribute(id)}">`) : html);

const gapBefore = (source, blocks, index) => source.slice(index ? blocks[index - 1].end : 0, blocks[index].start);
