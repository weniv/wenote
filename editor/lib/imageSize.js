// 그림 크기 (본문 폭에 대한 %)
//
// 보통 그림(글자처럼 흐르는 블록 그림)의 폭을 본문 폭의 %로 정한다. 마크다운의 그림 문법(![설명](주소))에는 크기가 없어
// 크기를 정한 그림만 HTML 한 줄로 쓴다. %로 적어 화면 폭이 다른 곳(블로그·교재·A4 PDF)에서도 같은 비율로 보인다.
// GitHub·위니버시티 공개 화면도 <img width>를 그대로 그린다.
//   <img src="images/그림.png" alt="설명" width="50%">
//   <img src="images/그림.png" alt="설명" title="제목" width="50%">
// wenote가 쓴 모양 그대로인 줄만 크기 있는 그림으로 읽는다. px 폭으로 쓴 HTML 그림 줄은 아래 HtmlImageMarkdown이 읽고,
// 다른 속성(class·style 등)이 든 HTML은 원문 블록으로 지킨다.
// 크기를 지우면(원래 크기) 다시 ![설명](주소)로 쓴다.
import { Extension } from "@tiptap/core";
import { NodeSelection } from "@tiptap/pm/state";
import { lineStartIndex } from "./blockStart";

export const MIN_IMAGE_WIDTH = 10;
export const MAX_IMAGE_WIDTH = 100;
/** 그림 메뉴의 크기 단추 */
export const IMAGE_WIDTH_PRESETS = [25, 50, 75, 100];

const escapeAttribute = (value) => String(value ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unescapeAttribute = (value) =>
  value.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** 저장할 폭(정수 %, 10~100). 없거나 읽을 수 없으면 null (원래 크기) */
export const normalizeImageWidth = (value) => {
  if (value === null || value === undefined || value === "") return null;
  const number = Math.round(Number.parseFloat(String(value)));
  if (!Number.isFinite(number)) return null;
  return Math.min(MAX_IMAGE_WIDTH, Math.max(MIN_IMAGE_WIDTH, number));
};

/** "50%" 같은 값만 읽는다 (px 폭은 화면마다 달라 읽지 않는다) */
export const percentOf = (value) => {
  const match = /^\s*(\d+(?:\.\d+)?)\s*%\s*$/.exec(String(value ?? ""));
  return match ? normalizeImageWidth(match[1]) : null;
};

/** 크기 있는 그림 한 줄 */
export const formatSizedImage = ({ src, alt, title, width }) =>
  `<img src="${escapeAttribute(src || "")}" alt="${escapeAttribute(alt || "")}"${title ? ` title="${escapeAttribute(title)}"` : ""} width="${normalizeImageWidth(width)}%">`;

const LINE = /^<img src="([^"]*)" alt="([^"]*)"(?: title="([^"]*)")? width="(\d+)%">$/;

/**
 * 크기 있는 그림 한 줄을 읽는다. wenote가 쓴 모양 그대로인 것만 읽는다.
 * @returns {{ src: string, alt: string, title: string|null, width: number }|null}
 */
export const parseSizedImage = (html) => {
  const match = LINE.exec(String(html ?? "").trim());
  if (!match) return null;
  const attrs = {
    src: unescapeAttribute(match[1]),
    alt: unescapeAttribute(match[2]),
    title: match[3] === undefined ? null : unescapeAttribute(match[3]),
    width: normalizeImageWidth(match[4]),
  };
  if (!attrs.src || formatSizedImage(attrs) !== match[0]) return null;
  return attrs;
};

export const isSizedImageHtml = (html) => parseSizedImage(html) !== null;

// HTML로 쓴 그림 한 줄 (GitHub에 끌어 넣은 그림, 손으로 px 폭을 정한 그림)
//   <img src="images/a.png" alt="설명" width="300" />
//   <img width="404" alt="스크린샷" src="https://github.com/…">
// src·alt·title·width·height(px 숫자)만 있는 한 줄은 블록 그림으로 읽는다. 고치지 않으면 원래 줄을 한 글자도 바꾸지 않고,
// 설명·캡션을 고치거나 크기를 지우면 같은 줄에서 그 속성만 바꾼다 (속성 순서·끝의 " /"는 그대로).
// %로 크기를 다시 정하면 위의 크기 있는 그림 줄이 된다.
const HTML_IMAGE = /^<img((?:\s+[a-z]+="[^"<>\n]*")+)(\s*\/?)>$/;
const HTML_IMAGE_ATTR = /(\s+)([a-z]+)="([^"<>\n]*)"/g;
const HTML_IMAGE_NAMES = ["src", "alt", "title", "width", "height"];
// &amp; &quot; &lt; &gt; 말고 다른 문자 참조(&#39; 등)가 든 값은 읽은 글자와 원래 줄이 달라 원문 블록으로 둔다
const OTHER_ENTITY = /&(?!(?:amp|quot|lt|gt);)#?[a-z0-9]+;/i;
const pixelOf = (value) => (value === undefined ? null : /^[1-9]\d{0,4}$/.test(value) ? Number(value) : Number.NaN);

/** HTML 그림 줄의 속성들 [{ space, name, raw }] (raw는 이스케이프된 그대로). 읽을 수 없으면 null */
const htmlImageParts = (html) => {
  const match = HTML_IMAGE.exec(String(html ?? ""));
  if (!match) return null;
  const parts = [...match[1].matchAll(HTML_IMAGE_ATTR)].map(([, space, name, raw]) => ({ space, name, raw }));
  return { parts, end: match[2] };
};

/**
 * HTML 그림 한 줄을 읽는다.
 * @returns {{ src: string, alt: string|null, title: string|null, pixelWidth: number|null, pixelHeight: number|null }|null}
 */
export const parseHtmlImage = (html) => {
  const parsed = htmlImageParts(html);
  if (!parsed) return null;
  const values = {};
  for (const { name, raw } of parsed.parts) {
    if (!HTML_IMAGE_NAMES.includes(name) || name in values || OTHER_ENTITY.test(raw)) return null;
    values[name] = unescapeAttribute(raw);
  }
  const pixelWidth = pixelOf(values.width);
  const pixelHeight = pixelOf(values.height);
  if (!values.src || Number.isNaN(pixelWidth) || Number.isNaN(pixelHeight)) return null;
  return { src: values.src, alt: values.alt ?? null, title: values.title ?? null, pixelWidth, pixelHeight };
};

export const isHtmlImage = (html) => parseHtmlImage(html) !== null;

/**
 * 그림을 HTML 한 줄로 쓴다. html(읽은 원래 줄)을 주면 바뀐 속성만 고치고 나머지는 원래 글자 그대로 둔다.
 * 비운 설명(alt="")은 원래 줄에 있었을 때만 남긴다.
 */
export const formatHtmlImage = (html, { src, alt, title, pixelWidth, pixelHeight }) => {
  const parsed = htmlImageParts(html) || { parts: [], end: " /" };
  const wanted = {
    src: src || "",
    alt: alt ?? null,
    title: title || null,
    width: pixelWidth ? String(pixelWidth) : null,
    height: pixelHeight ? String(pixelHeight) : null,
  };
  const seen = new Set();
  let out = "<img";
  for (const { space, name, raw } of parsed.parts) {
    seen.add(name);
    const value = wanted[name];
    if (value === null || value === undefined) continue;
    out += unescapeAttribute(raw) === value ? `${space}${name}="${raw}"` : `${space}${name}="${escapeAttribute(value)}"`;
  }
  for (const name of HTML_IMAGE_NAMES) {
    const value = wanted[name];
    if (seen.has(name) || value === null || (name === "alt" && value === "")) continue;
    out += ` ${name}="${escapeAttribute(value)}"`;
  }
  return `${out}${parsed.end}>`;
};

/** HTML 그림 줄을 블록 그림(image)으로 읽는 변환기 규칙. 원래 줄은 html 속성에 둔다 (BookImage가 쓸 때 쓴다) */
export const HtmlImageMarkdown = Extension.create({
  name: "htmlImage",
  markdownTokenName: "htmlImage",
  markdownTokenizer: {
    name: "htmlImage",
    level: "block",
    start: (src) => lineStartIndex(src, /<img\s/),
    tokenize: (src) => {
      const match = /^(<img\s[^\n]*>)[ \t]*(?:\n|$)/.exec(src);
      const attrs = match && parseHtmlImage(match[1]);
      return attrs ? { type: "htmlImage", raw: match[0], attrs: { ...attrs, html: match[1] } } : undefined;
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("image", token.attrs),
});

/** 크기 있는 그림 줄을 블록 그림(image)으로 읽는 변환기 규칙 */
export const SizedImageMarkdown = Extension.create({
  name: "sizedImage",
  markdownTokenName: "sizedImage",
  markdownTokenizer: {
    name: "sizedImage",
    level: "block",
    start: (src) => lineStartIndex(src, /<img src="[^\n]*width="\d+%">/),
    tokenize: (src) => {
      const match = /^(<img [^\n]*>)[ \t]*(?:\n|$)/.exec(src);
      const attrs = match && parseSizedImage(match[1]);
      return attrs ? { type: "sizedImage", raw: match[0], attrs } : undefined;
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("image", token.attrs),
});

/**
 * 표 칸 안의 크기 있는 그림·HTML 그림(<img … width>)을 그림(image)으로 읽는 글자 규칙. 칸에 그림 하나뿐이면
 * 칸 안 블록 그림이 된다 (editorExtensions.js normalizeParsedDoc). 편집기는 칸 안 블록 그림을 이 모양으로 쓰는데,
 * 전에는 다시 읽을 때 글자로 읽혀 표 전체가 원문 블록이 되었다.
 * 문단 안 등 다른 자리에서는 전처럼 원문 블록으로 남는다 (글 안 그림은 크기를 들고 있지 않아 뜻이 달라진다).
 */
export const CellImageMarkdown = Extension.create({
  name: "cellImage",
  markdownTokenName: "cellImage",
  markdownTokenizer: {
    name: "cellImage",
    level: "inline",
    start: (src) => src.search(/<img\s/),
    tokenize: (src) => {
      const match = /^<img\s[^<>\n]*>/.exec(src);
      if (!match) return undefined;
      const sized = parseSizedImage(match[0]);
      const html = sized ? null : parseHtmlImage(match[0]);
      if (!sized && !html) return undefined;
      return { type: "cellImage", raw: match[0], attrs: sized || { ...html, html: match[0] } };
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("image", token.attrs),
});

/**
 * 블록 그림의 폭을 바꾼다. width가 null이면 원래 크기. 그림은 고른 채로 둔다.
 * @returns {boolean} 바꿨는지
 */
export const setImageWidth = (editor, pos, width) => {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || node.type.name !== "image") return false;
  const next = normalizeImageWidth(width);
  const hasPixels = Boolean(node.attrs.pixelWidth || node.attrs.pixelHeight);
  if ((node.attrs.width ?? null) === next && !hasPixels) return false;
  // %로 정하거나 원래 크기로 되돌리면 HTML 그림 줄의 px 폭·높이는 지운다
  const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, width: next, pixelWidth: null, pixelHeight: null });
  tr.setSelection(NodeSelection.create(tr.doc, pos));
  editor.view.dispatch(tr);
  return true;
};

const isImageWithTitle = (node) => node?.type === "element" && node.tagName === "img" && String(node.properties?.title ?? "").trim() !== "";
const figureOf = (img) => ({
  type: "element",
  tagName: "figure",
  properties: {},
  children: [img, { type: "element", tagName: "figcaption", properties: {}, children: [{ type: "text", value: String(img.properties.title).trim() }] }],
});

/**
 * 미리보기·내보내기용 rehype 플러그인: 제목(title)이 있는 홀로 선 그림을 <figure>·<figcaption>으로 감싼다.
 * 편집 화면(BookImage)·위니버시티 교재 공개 화면과 같은 모양이다. 문단에 그림 하나뿐인 경우와 그림 HTML 한 줄(크기를 정한 그림)을 감싼다.
 */
export const rehypeImageCaptions = () => (tree) => {
  const visit = (node) => {
    (node.children || []).forEach((child, index) => {
      if (child.type !== "element") return;
      if (child.tagName === "p") {
        const meaningful = child.children.filter((item) => !(item.type === "text" && !item.value.trim()));
        if (meaningful.length === 1 && isImageWithTitle(meaningful[0])) {
          node.children[index] = figureOf(meaningful[0]);
          return;
        }
      } else if (isImageWithTitle(child) && (node.type === "root" || node.tagName === "li" || node.tagName === "blockquote")) {
        node.children[index] = figureOf(child);
        return;
      }
      if (child.tagName !== "figure") visit(child);
    });
  };
  visit(tree);
};
