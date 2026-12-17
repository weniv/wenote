// 글자 서식: 고른 글자의 글꼴·크기 (한글처럼 툴바에서 고른다)
//
// 마크다운에는 글꼴·크기 문법이 없어 HTML로 적는다. 저장 표기는 하나로 정해 둔다.
//   <span style="font-family: 'Batang', serif; font-size: 14pt">글자</span>
// 이 모양(글꼴·크기만, 이 순서)의 <span>만 글자 서식으로 읽는다. 다른 속성이 붙은 <span>은 원문 블록으로 둔다.
// GitHub 등 다른 곳에서는 서식이 빠지고 글자만 보일 수 있다.
import { Mark, mergeAttributes } from "@tiptap/core";

const SPAN = /^<span style="([^"<>]*)">([\s\S]*?)<\/span>/;

// 속성 값 안의 큰따옴표는 style="…"를 끊으므로 작은따옴표로 바꾼다
const normalizeFamily = (family) => (family || "").replace(/"/g, "'").replace(/\s*,\s*/g, ", ").trim();
const normalizeSize = (size) => {
  const match = /^(\d+(?:\.\d+)?)\s*pt$/.exec((size || "").trim());
  return match ? `${Number(match[1])}pt` : null;
};

/** 저장할 style 값. 서식이 없으면 빈 문자열 */
export const fontStyleText = ({ fontFamily, fontSize }) =>
  [fontFamily && `font-family: ${normalizeFamily(fontFamily)}`, fontSize && `font-size: ${normalizeSize(fontSize)}`]
    .filter(Boolean)
    .join("; ");

/** style 값을 읽는다. 글꼴·크기 말고 다른 것이 있거나 저장 표기와 다르면 null (원문 블록으로 둔다) */
export const parseFontStyle = (style) => {
  const attrs = { fontFamily: null, fontSize: null };
  for (const part of style.split(";")) {
    if (!part.trim()) continue;
    const index = part.indexOf(":");
    if (index < 0) return null;
    const name = part.slice(0, index).trim().toLowerCase();
    const value = part.slice(index + 1).trim();
    if (name === "font-family" && value) attrs.fontFamily = value;
    else if (name === "font-size" && normalizeSize(value)) attrs.fontSize = normalizeSize(value);
    else return null;
  }
  if (!attrs.fontFamily && !attrs.fontSize) return null;
  return fontStyleText(attrs) === style ? attrs : null;
};

/** 마크다운 원문의 <span …>이 글자 서식 표기인지 (markdownBlocks.js가 원문 블록으로 둘지 정할 때 쓴다) */
export const isFontStyleOpenTag = (html) => {
  const match = /^<span style="([^"<>]*)">$/.exec(html);
  return Boolean(match && parseFontStyle(match[1]));
};

export const FontStyle = Mark.create({
  name: "fontStyle",
  addAttributes() {
    return {
      fontFamily: { default: null },
      fontSize: { default: null },
    };
  },
  parseHTML() {
    return [
      {
        tag: "span[data-font-style]",
        getAttrs: (el) => ({ fontFamily: el.style.fontFamily || null, fontSize: normalizeSize(el.style.fontSize) }),
      },
    ];
  },
  renderHTML({ mark, HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-font-style": "", style: fontStyleText(mark.attrs) || undefined }), 0];
  },
  markdownTokenName: "fontStyle",
  markdownTokenizer: {
    name: "fontStyle",
    level: "inline",
    start: (src) => src.indexOf("<span style="),
    tokenize: (src, _tokens, helper) => {
      const match = SPAN.exec(src);
      const attrs = match && parseFontStyle(match[1]);
      if (!attrs) return undefined;
      return { type: "fontStyle", raw: match[0], attrs, tokens: helper.inlineTokens(match[2]) };
    },
  },
  parseMarkdown: (token, helpers) => helpers.applyMark("fontStyle", helpers.parseInline(token.tokens || []), token.attrs),
  renderMarkdown: (node, helpers) => {
    const style = fontStyleText(node.attrs || {});
    const inner = helpers.renderChildren(node);
    return style ? `<span style="${style}">${inner}</span>` : inner;
  },
  addCommands() {
    return {
      /** 고른 글자의 글꼴·크기를 바꾼다. null이면 그 서식을 뺀다. 둘 다 없으면 서식을 지운다. */
      setFontStyle:
        (attrs) =>
        ({ editor, chain }) => {
          const next = { ...editor.getAttributes("fontStyle"), ...attrs };
          if (!next.fontFamily && !next.fontSize) return chain().unsetMark("fontStyle", { extendEmptyMarkRange: true }).run();
          return chain().setMark("fontStyle", { fontFamily: next.fontFamily || null, fontSize: next.fontSize || null }).run();
        },
    };
  },
});
