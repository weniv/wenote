// 공통 편집기(교재·기술 블로그·게시판) Tiptap 확장 구성 — 무료 오픈소스(MIT) 확장만 사용한다
import { Extension, Node, getSchema, mergeAttributes, textblockTypeInputRule } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import StarterKit from "@tiptap/starter-kit";
import Paragraph from "@tiptap/extension-paragraph";
import Heading from "@tiptap/extension-heading";
import Code from "@tiptap/extension-code";
import CodeBlock from "@tiptap/extension-code-block";
import { BulletList, ListItem, OrderedList, TaskItem, TaskList, getListMarker } from "@tiptap/extension-list";
import { TableKit } from "@tiptap/extension-table";
import Image from "@tiptap/extension-image";
import { Placeholder } from "@tiptap/extensions";
import { MarkdownManager } from "@tiptap/markdown";
import { Marked } from "marked";
import { KoreanLink } from "./koreanLinks";
import { resolveAssetUrl } from "./host";
import { bookSyntaxExtensions, lineBreakExtensions, siteBlockExtensions, tightGap } from "./bookSyntax";
import { parseMdast } from "./markdownBlocks";
import { CodeLanguageEnter } from "./codeLanguageEnter";
import { NoteLinkTrigger } from "./noteLinks";
import { MentionTrigger } from "./mentions";
import { SlashCommand } from "./slashCommand";
import { CalloutIcons } from "./calloutIcons";
import { PageLinks } from "./pageLinks";
import { Search } from "./search";
import { BlockFlash } from "./blockLinks";
import { BlockKeys } from "./blockKeys";
import { BlockSelection } from "./blockSelection";
import { FileLinks } from "./fileLinks";
import { CodeIndent } from "./codeIndent";
import { BlockIndent, ListTabIntoPrevious } from "./blockIndent";
import { StopCodeOnEnter } from "./markBoundaries";
import { FontRepaint } from "./fontRepaint";
import { CodeHighlight } from "./codeHighlight";
import { SoftBreaks } from "./softBreaks";
import { MarkdownInput, QuoteInput, TaskInputUndo } from "./markdownInput";
import { TableColumnResize, TableWidthCleanup, WidthTable, docHasTable } from "./tableWidths";
import { FontStyle } from "./inlineStyles";
import { memoExtensions } from "./memos";
import { FloatingImage } from "./floatingImages";
import { inlineTagExtensions, RoomHighlightKey } from "./inlineTags";
import { LinkedImage } from "./linkedImages";
import { CellImageMarkdown, HtmlImageMarkdown, SizedImageMarkdown, formatHtmlImage, formatSizedImage, normalizeImageWidth, percentOf } from "./imageSize";
import { separateListRuns } from "./listRuns";
import { ListRejoin } from "./listRejoin";
import { ListEnterChildren } from "./listEnterChildren";
import { CellBlockGuard } from "./tableCellGuard";

// 원문 블록: 위지위그로 옮기면 의미가 바뀌는 마크다운(지시문·HTML·각주 등)을 원문 그대로 보관한다.
export const RawMarkdown = Node.create({
  name: "rawMarkdown",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      source: { default: "" },
      kind: { default: "원문" },
    };
  },
  parseHTML() {
    return [{ tag: "div[data-raw-markdown]", getAttrs: (el) => ({ source: el.textContent || "" }) }];
  },
  renderHTML({ HTMLAttributes, node }) {
    return ["div", mergeAttributes(HTMLAttributes, { "data-raw-markdown": "" }), node.attrs.source];
  },
  renderMarkdown(node) {
    return node.attrs.source;
  },
  // 원문 블록을 고른 채 Enter: 원문 입력란을 연다 (RawMarkdownView가 받는다). 키보드만으로도 원문을 고칠 수 있다.
  addKeyboardShortcuts() {
    return {
      Enter: () => {
        const { selection } = this.editor.state;
        if (!this.editor.isEditable || selection.node?.type !== this.type) return false;
        this.editor.emit("wenote:raw-edit", { pos: selection.from });
        return true;
      },
    };
  },
});

/** [ ]의 짝이 맞는가 (이스케이프한 \[ \]는 세지 않는다) */
const balancedBrackets = (text) => {
  let depth = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === "\\") i += 1;
    else if (text[i] === "[") depth += 1;
    else if (text[i] === "]" && (depth -= 1) < 0) return false;
  }
  return depth === 0;
};

/** 괄호 짝이 맞지 않는 주소 (그대로 쓰면 ")"에서 주소가 끊긴다) */
const unbalancedParens = (text) => {
  let depth = 0;
  for (const char of text) {
    if (char === "(") depth += 1;
    else if (char === ")" && (depth -= 1) < 0) return true;
  }
  return depth !== 0;
};

/**
 * 그림 주소를 마크다운 주소 자리에 쓸 글. 빈칸·<·>·짝 안 맞는 괄호가 있으면 <…>로 감싸고 안의 \·<·>는 \로 막는다.
 * 그대로 쓰면 "![a](a b.png)"처럼 그림이 아닌 글자 문단으로 읽혔다(크기를 정했다가 원래 크기로 돌린 그림 등).
 */
export const markdownDestination = (src) => {
  const value = String(src ?? "");
  if (!/[\s<>]/.test(value) && !unbalancedParens(value)) return value;
  return `<${value.replace(/[\\<>]/g, "\\$&")}>`;
};

/**
 * 그림 마크다운에 쓸 { alt, src, title } (Image.renderMarkdown에 넘긴다).
 * 설명(alt)은 읽을 때 마크다운 원문 그대로 들어오므로([링크](주소)·*기울임*이 든 설명도 있다) 짝이 맞지 않는 [ ]가 있을 때만
 * 이스케이프하고(속성 창에서 "[저장소" 같은 설명을 친 경우), 끝의 \가 홀수 개면 하나 더 붙인다("![a\](b.png)"로 ]가 막혀 깨지지 않게).
 * 캡션의 "·\는 이스케이프한다 (그대로 쓰면 그림 문법이 끊긴다).
 */
const imageMarkdownAttrs = (attrs) => {
  const rawAlt = String(attrs?.alt ?? "");
  const alt = (balancedBrackets(rawAlt) ? rawAlt : rawAlt.replace(/(?<!\\)[[\]]/g, "\\$&")).replace(/\\+$/, (run) => (run.length % 2 ? `${run}\\` : run));
  const title = String(attrs?.title ?? "").replace(/["\\]/g, "\\$&");
  return { ...attrs, alt, title, src: markdownDestination(attrs?.src) };
};

// 원고의 /images/... 경로는 그대로 저장하고, 편집 화면에서만 실제 주소로 보여준다
// 폭(width)은 본문 폭에 대한 %다. 정하면 <img … width="50%"> 한 줄로 저장한다 (imageSize.js).
export const BookImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      // 붙여 넣은 그림의 px 폭·높이는 화면마다 달라 받지 않는다. % 폭만 받는다 (wenote에서 복사한 그림 등).
      width: {
        default: null,
        parseHTML: (el) => percentOf(el.style.width) ?? percentOf(el.getAttribute("width")),
        renderHTML: () => ({}),
      },
      height: { default: null, parseHTML: () => null, renderHTML: () => ({}) },
      // HTML 그림 줄(<img src … width="300" />)로 읽은 그림: px 폭·높이와 원래 줄 (imageSize.js의 HtmlImageMarkdown).
      // 마크다운을 읽을 때만 채운다. 붙여 넣은 그림은 위처럼 px를 받지 않는다.
      pixelWidth: { default: null, parseHTML: () => null, renderHTML: () => ({}) },
      pixelHeight: { default: null, parseHTML: () => null, renderHTML: () => ({}) },
      html: { default: null, parseHTML: () => null, renderHTML: () => ({}) },
    };
  },
  // 제목(title)이 있는 그림은 캡션으로 보인다: 위니버시티 교재 공개 화면이 ![설명](주소 "캡션")을
  // <figure><img><figcaption>캡션</figcaption></figure>로 그리는 것과 같게 편집 화면도 그린다.
  parseHTML() {
    return [
      {
        tag: "figure[data-image-caption]",
        priority: 55,
        getAttrs: (el) => {
          const img = el.querySelector("img");
          if (!img) return false;
          return {
            src: img.getAttribute("src"),
            alt: img.getAttribute("alt"),
            title: el.querySelector("figcaption")?.textContent || img.getAttribute("title"),
            width: percentOf(img.style.width) ?? percentOf(img.getAttribute("width")),
          };
        },
      },
      ...(this.parent?.() || []),
    ];
  },
  renderHTML({ node, HTMLAttributes }) {
    const width = normalizeImageWidth(node.attrs.width);
    const { pixelWidth, pixelHeight } = node.attrs;
    const style = width
      ? `width: ${width}%`
      : [pixelWidth && `width: ${pixelWidth}px`, pixelHeight && `height: ${pixelHeight}px`].filter(Boolean).join("; ");
    const img = ["img", mergeAttributes(HTMLAttributes, { src: resolveAssetUrl(HTMLAttributes.src), ...(style ? { style } : {}) })];
    const caption = String(node.attrs.title || "").trim();
    return caption ? ["figure", { "data-image-caption": "" }, img, ["figcaption", {}, caption]] : img;
  },
  renderMarkdown(node, helpers, context) {
    const width = normalizeImageWidth(node.attrs?.width);
    if (width && node.attrs?.src) return formatSizedImage({ ...node.attrs, width });
    // HTML 그림 줄로 읽은 그림은 HTML 줄로 남긴다 (고치지 않았으면 원래 줄 그대로)
    if (node.attrs?.src && (node.attrs.html || node.attrs.pixelWidth || node.attrs.pixelHeight)) {
      return formatHtmlImage(node.attrs.html, node.attrs);
    }
    return this.parent?.({ ...node, attrs: imageMarkdownAttrs(node.attrs) }, helpers, context);
  },
  // ![설명](주소)를 치면 그림으로 바꾸는 규칙은 markdownInput.js가 맡는다 (기본 규칙은 ")"와 빈 줄을 남긴다)
  addInputRules: () => [],
  // 그림을 고른 채 Alt+Enter: 그림 속성 창(대체 글·캡션·크기)을 연다. 마우스 없이도 대체 글을 쓸 수 있게 한다 (ImagePropertiesDialog.jsx).
  // Enter는 전처럼 그림 아래에 새 줄을 만든다.
  addKeyboardShortcuts() {
    return {
      "Alt-Enter": () => {
        const { selection } = this.editor.state;
        if (!this.editor.isEditable || !["image", "inlineImage"].includes(selection.node?.type.name)) return false;
        this.editor.emit("wenote:image-properties", { pos: selection.from });
        return true;
      },
    };
  },
});

// 글자와 같은 문단·표 칸에 있는 이미지(설명 줄 다음 줄의 이미지, 줄을 바꿔 이어 쓴 이미지 여러 개, 표 칸의 이미지).
// 이미지만 있는 문단은 블록 이미지(BookImage)로 읽고, 나머지는 이 노드로 문단 안에 둔다 (normalizeParsedDoc).
// 붙여넣은 <img>는 블록 이미지가 받도록 편집기에서 만든 표시(data-inline-image)가 있을 때만 읽는다.
export const InlineImage = Node.create({
  name: "inlineImage",
  group: "inline",
  inline: true,
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      src: { default: null },
      alt: { default: null },
      title: { default: null },
    };
  },
  parseHTML() {
    return [
      {
        tag: "img[data-inline-image]",
        // 블록 이미지의 img[src] 규칙보다 먼저 맞춰 본다
        priority: 60,
        getAttrs: (el) => ({
          src: el.getAttribute("data-src") || el.getAttribute("src"),
          alt: el.getAttribute("alt"),
          title: el.getAttribute("title"),
        }),
      },
    ];
  },
  renderHTML({ node }) {
    const { src, alt, title } = node.attrs;
    return ["img", { "data-inline-image": "", "data-src": src, src: resolveAssetUrl(src), alt, title }];
  },
  renderMarkdown: (node) => Image.config.renderMarkdown({ ...node, attrs: imageMarkdownAttrs(node.attrs) }),
});

// 인라인 코드도 굵게·형광펜·기울임과 함께 쓸 수 있게 한다 (**`package.json`**, <highlight>`/`</highlight>).
// 기본값("_")은 다른 서식을 모두 막아 이런 문장이 원문 블록이 된다.
const BookCode = Code.extend({ excludes: "code" });

// 코드 사이의 물결(범위 "`<h1>`~`<h6>`")을 글자로 읽는다. marked(GFM)는 ~와 `가 이어진 것을 한 덩어리 글자로 읽어서
// 뒤 코드가 글자가 되었고 그 문단·표는 원문 블록이 되었다 (CommonMark·공개 화면은 코드 ~ 코드).
// 코드 바로 뒤의 홑 물결만 맡는다 (~~취소선~~은 그대로).
const RangeTilde = Extension.create({
  name: "rangeTilde",
  markdownTokenizer: {
    name: "rangeTilde",
    level: "inline",
    start: (src) => src.search(/`~(?!~)`/) + 1 || -1,
    tokenize: (src, tokens) =>
      /^~(?![~\s])/.test(src) && src[1] === "`" && tokens?.at(-1)?.type === "codespan" ? { type: "text", raw: "~", text: "~" } : undefined,
  },
});

// 교재·위룸 편집기: 홑 물결은 모두 글자(범위 "1~3시간, 5~6명")로 읽는다. 취소선은 ~~두 개~~만.
// 교재 공개 화면(서비스 FE renderBookMarkdown)·위룸 읽기 화면(readMarkdown)은 remark-gfm singleTilde: false라 물결 그대로인데,
// 편집기만 ~한 개~를 취소선으로 그어 "3시간, 5"에 줄이 쳐졌다. 일반(wenote) 편집기는 GFM 그대로 RangeTilde만 쓴다.
// 코드 뒤 물결(`a`~`b`)도 이것으로 글자가 된다. 이름이 같아 둘 중 하나만 들어간다.
const LoneTilde = Extension.create({
  name: "rangeTilde",
  markdownTokenizer: {
    name: "rangeTilde",
    level: "inline",
    start: (src) => src.search(/(?<!~)~(?!~)/),
    tokenize: (src) => (/^~(?!~)/.test(src) ? { type: "text", raw: "~", text: "~" } : undefined),
  },
});

// <strong>·<em>·<del> 태그도 굵게·기울임·취소선으로 읽는다. 문장부호로 시작하거나 끝나는 서식을 글자에 바로 붙여 쓰면
// (예: 가나**(추정)**) 마크다운 기호(**)가 서식으로 읽히지 않아서, 그런 서식만 이 태그로 쓴다 (tagUnflankedEmphasis).
const HtmlEmphasis = Extension.create({
  name: "htmlEmphasis",
  markdownTokenizer: {
    name: "htmlEmphasis",
    level: "inline",
    start: (src) => src.search(/<(?:strong|em|del)>/),
    tokenize: (src, _tokens, helper) => {
      const match = /^<(strong|em|del)>((?:(?!<\1>)[\s\S])*?)<\/\1>/.exec(src);
      if (!match || !match[2]) return undefined;
      return { type: match[1], raw: match[0], text: match[2], tokens: helper.inlineTokens(match[2]) };
    },
  },
});

// 문단 맨 앞에서 ``` 세 번째 백틱을 치는 즉시 코드 블록으로 바꾼다 (언어는 블록 위 버튼으로 고른다).
// 빈 코드 블록에서 Backspace를 누르면 다시 문단이 된다. ~~~ 규칙은 기본 확장 것을 그대로 쓴다.
export const CODE_FENCE_INPUT = /^```$/;

const BookCodeBlock = CodeBlock.extend({
  // 1~3칸 들여 쓴 울타리("   ```js")도 코드 블록으로 읽는다. 기본 규칙은 줄 맨 앞의 ```·~~~만 받아서,
  // 교재에서 들여 쓴 코드(목록 다음의 "   ```javascript-exec")가 원문 블록이 되었다. 안의 줄 들여쓰기는 marked가 울타리만큼 덜어 낸다.
  // (들여 쓴 ~~~ 울타리는 marked가 안의 들여쓰기를 덜지 않아 뜻이 달라지므로 전처럼 원문 블록으로 둔다)
  parseMarkdown: (token, helpers) => CodeBlock.config.parseMarkdown({ ...token, raw: (token.raw || "").replace(/^ {1,3}(?=```)/, "") }, helpers),
  // 코드 안에 ``` 줄이 있으면(마크다운·프롬프트 예시) 그보다 긴 울타리(````)로 감싼다.
  // Tiptap은 늘 ```로 감싸서 안의 ``` 줄에서 코드가 끝나 버렸고, 그런 코드는 원문 블록이 되었다.
  renderMarkdown: (node, helpers) => {
    const language = node.attrs?.language || "";
    const text = node.content ? helpers.renderChildren(node.content) : "";
    const longest = Math.max(0, ...[...text.matchAll(/^ {0,3}(`{3,})/gm)].map((match) => match[1].length));
    const fence = "`".repeat(Math.max(3, longest + 1));
    return node.content ? `${fence}${language}\n${text}\n${fence}` : `${fence}${language}\n\n${fence}`;
  },
  addInputRules() {
    return [textblockTypeInputRule({ find: CODE_FENCE_INPUT, type: this.type }), ...(this.parent?.() || [])];
  },
  // 코드 블록 안에서 Ctrl+A(Mac은 Cmd+A)는 그 코드만 고른다. 이미 코드 전체를 골랐으면 한 번 더 눌러 문서 전체를 고른다.
  addKeyboardShortcuts() {
    const parent = this.parent?.() || {};
    return {
      ...parent,
      "Mod-a": () => {
        const { selection } = this.editor.state;
        const { $from, $to } = selection;
        if ($from.parent.type !== this.type || !$from.sameParent($to)) return false;
        const start = $from.start();
        const end = $from.end();
        if (selection.from === start && selection.to === end) return false;
        this.editor.view.dispatch(this.editor.state.tr.setSelection(TextSelection.create(this.editor.state.doc, start, end)));
        return true;
      },
    };
  },
  // 커서가 든 코드 블록에 data-cursor-inside를 단다. 쪽 윤곽은 Mermaid 코드 블록을 인쇄처럼 그림만 보이다가
  // 커서가 들어가면 코드를 펼친다 (desktop.css).
  addProseMirrorPlugins() {
    const type = this.type;
    return [
      ...(this.parent?.() || []),
      new Plugin({
        key: new PluginKey("codeBlockCursor"),
        props: {
          decorations: ({ doc, selection }) => {
            const { $from } = selection;
            for (let depth = $from.depth; depth > 0; depth -= 1) {
              if ($from.node(depth).type !== type) continue;
              const pos = $from.before(depth);
              return DecorationSet.create(doc, [Decoration.node(pos, pos + $from.node(depth).nodeSize, { "data-cursor-inside": "" })]);
            }
            return null;
          },
        },
      }),
    ];
  },
});

const HEADING_LEVELS = [1, 2, 3, 4, 5, 6];

// 제목은 공개 화면과 같은 태그로 그린다. 교재는 화면 제목(h1) 아래로 한 단계씩 내린다(# → h2, renderBookMarkdown과 같음).
// 실제 단계는 data-level에 남겨 편집기 안에서 복사·붙여넣기해도 단계가 바뀌지 않게 한다.
const createHeading = (headingOffset) =>
  Heading.extend({
    parseHTML() {
      return HEADING_LEVELS.map((level) => ({
        tag: `h${level}`,
        getAttrs: (el) => ({ level: Number(el.getAttribute("data-level")) || level }),
      }));
    },
    renderHTML({ node, HTMLAttributes }) {
      const tagLevel = Math.min(node.attrs.level + headingOffset, 6);
      return [`h${tagLevel}`, mergeAttributes(HTMLAttributes, { "data-level": node.attrs.level }), 0];
    },
    // 제목 끝 빈칸은 마크다운에서 사라지므로 쓰지 않고, 끝의 " #"·" ##"는 닫는 기호로 읽혀 사라지므로 \#으로 쓴다 ("# C #" → 제목 "C").
    // 전에는 제목 끝 빈칸이 저장할 때마다 하나씩 늘었고(다시 읽은 제목과 짝이 맞지 않아), 끝의 #은 다시 열면 없어졌다.
    renderMarkdown(node, helpers, context) {
      const markdown = (this.parent?.(node, helpers, context) ?? "").replace(/[ \t]+$/, "");
      return markdown.replace(/^(#{1,6} (?:.*[ \t])?)(#+)$/, "$1\\$2");
    },
  }).configure({ levels: HEADING_LEVELS });

// 느슨한 목록은 빈 줄을 지키며 저장한다. Tiptap 기본 직렬화는 항목과 항목 안 블록을 붙여 써서
// 원문과 의미(mdast spread)가 달라지고, 그 블록이 원문 블록이 되어 버린다.
// 판정은 공개 화면 렌더러와 같은 remark로 한다 (번호 목록은 Tiptap 자체 토크나이저라 marked의 loose 값이 없다).
const listSpreadOf = (token) => {
  const raw = (token.raw || "").replace(/\n+$/, "");
  if (!/\n[ \t]*\n/.test(raw)) return null;
  const indent = Math.min(...raw.split("\n").filter((line) => line.trim()).map((line) => line.match(/^ */)[0].length));
  const list = parseMdast(raw.replace(new RegExp(`^ {0,${indent}}`, "gm"), "")).children[0];
  return list?.type === "list" ? list : null;
};

const withLooseSpacing = (List) =>
  List.extend({
    addAttributes() {
      return { ...this.parent?.(), loose: { default: false, rendered: false, parseHTML: () => false } };
    },
    parseMarkdown(token, helpers) {
      const result = this.parent?.(token, helpers);
      const list = result && !Array.isArray(result) ? listSpreadOf(token) : null;
      if (!list) return result;
      const content = (result.content || []).map((item, index) =>
        list.children[index]?.spread ? { ...item, attrs: { ...item.attrs, spread: true } } : item
      );
      return { ...result, attrs: { ...result.attrs, loose: Boolean(list.spread) }, content };
    },
    renderMarkdown(node, helpers) {
      if (!node.content) return "";
      return helpers.renderChildren(node.content, node.attrs?.loose ? "\n\n" : "\n");
    },
  });

// 글머리 기호(-, *, +)를 목록마다 기억한다. 기호가 다른 목록이 붙어 있으면(`- a` 다음 `* b`) 마크다운에서는 다른 목록이라,
// 모두 "-"로 쓰면 하나로 합쳐져 뜻이 바뀐다. 전에는 그래서 두 목록이 모두 원문 블록이 되어 편집 화면에서 고칠 수 없었다.
// 새로 만든 목록과 붙여 넣은 목록은 "-"다.
const BULLET_MARKERS = new Set(["-", "*", "+"]);
const bulletMarkerOf = (token) => {
  const marker = (token.raw || "").trimStart()[0];
  return BULLET_MARKERS.has(marker) ? marker : "-";
};

const withBulletMarker = (List) =>
  List.extend({
    addAttributes() {
      return { ...this.parent?.(), marker: { default: "-", rendered: false, parseHTML: () => "-" } };
    },
    parseMarkdown(token, helpers) {
      const result = this.parent?.(token, helpers);
      if (!result || Array.isArray(result)) return result;
      const marker = bulletMarkerOf(token);
      return marker === "-" ? result : { ...result, attrs: { ...result.attrs, marker } };
    },
  });

// 번호 뒤 기호(1. 또는 1))도 같은 까닭으로 목록마다 기억한다 (`1. a` 다음 `1) b`는 다른 목록이다)
const orderedDelimiterOf = (token) => {
  const match = /^\s*(?:\d{1,9}|[a-zA-Z]{1,2})([.)])/.exec(token.raw || "");
  return match?.[1] === ")" ? ")" : ".";
};

const withOrderedDelimiter = (List) =>
  List.extend({
    addAttributes() {
      // 편집 화면도 "1)"로 보이게 data-delimiter를 단다 (ContentEditor.scss). 편집기 안 복사·붙여넣기에서도 기호를 지킨다.
      return {
        ...this.parent?.(),
        delimiter: {
          default: ".",
          parseHTML: (el) => (el.getAttribute("data-delimiter") === ")" ? ")" : "."),
          renderHTML: (attrs) => (attrs.delimiter === ")" ? { "data-delimiter": ")" } : {}),
        },
      };
    },
    parseMarkdown(token, helpers) {
      const result = this.parent?.(token, helpers);
      if (!result || Array.isArray(result)) return result;
      return orderedDelimiterOf(token) === ")" ? { ...result, attrs: { ...result.attrs, delimiter: ")" } } : result;
    },
  });

// 번호 목록은 글머리 목록처럼 marked의 목록 읽기(CommonMark)를 쓴다. Tiptap의 번호 목록 전용 읽기는
// 항목 안 코드 블록에 빈칸을 하나 더 넣고("   npm i" → " npm i"), 4칸 들여쓴 하위 목록을 한 단계 더 깊게 읽어
// "1. 설치\n   ```bash …```" 같은 흔한 따라 하기 문서의 번호 목록이 원문 블록이 되었다. a.·i. 같은 기호는
// CommonMark에서 목록이 아니므로(공개 화면도 글로 그린다) 읽지 않는 편이 맞다.
// 항목은 글머리 목록과 같은 길(ListItem.parseMarkdown)로 읽는다 (Tiptap 번호 목록의 항목 읽기는 marked 항목의 글 서식을 읽지 않는다).
const MarkedOrderedList = OrderedList.extend({
  markdownTokenizer: null,
  parseMarkdown: (token, helpers) => {
    if (token.type !== "list" || !token.ordered) return [];
    const start = typeof token.start === "number" ? token.start : 1;
    const content = token.items ? helpers.parseChildren(token.items) : [];
    return start === 1 ? { type: "orderedList", content } : { type: "orderedList", attrs: { start }, content };
  },
});

/** 번호 목록 항목의 "1. "을 목록이 기억한 기호로 ("1) "). 0번부터 시작하는 목록의 번호도 맞춘다. */
const withDelimiter = (markdown, context) => {
  if (context?.parentType !== "orderedList") return markdown;
  const attrs = context?.meta?.parentAttrs || {};
  // Tiptap 기본은 시작 번호 0을 1로 본다 (start || 1)
  const numbered = attrs.start === 0 ? markdown.replace(/^(\d+)\. /, (_, number) => `${Number(number) - 1}. `) : markdown;
  return attrs.delimiter === ")" ? numbered.replace(/^([0-9a-zA-Z]+)\. /, "$1) ") : numbered;
};

/** 글머리 목록 항목의 기호 (목록이 기억한 것, 없으면 "-") */
const bulletOf = (context) => {
  const marker = context?.meta?.parentAttrs?.marker;
  return BULLET_MARKERS.has(marker) ? marker : "-";
};

const LIST_TYPES = new Set(["bulletList", "orderedList", "taskList"]);

// 항목 안 블록 사이에 빈 줄이 있던 항목(spread)은 모든 블록 사이를 빈 줄로 띄운다.
// 그 밖에는 Tiptap 기본(renderNestedMarkdownContent: 문단 앞에서만 빈 줄)을 따른다.
const SpreadListItem = ListItem.extend({
  addAttributes() {
    return { ...this.parent?.(), spread: { default: false, rendered: false, parseHTML: () => false } };
  },
  renderMarkdown(node, helpers, context) {
    const isBullet = context?.parentType === "bulletList";
    const children = Array.isArray(node.content) ? node.content : [];
    // 빈 줄 없는(tight) 항목에 코드 블록·인용처럼 목록이 아닌 블록이 있으면 Tiptap 기본은 그 앞뒤에 빈 줄을 넣어
    // 느슨한 항목이 된다(뜻이 바뀌어 "1. 제목 + 코드 + 설명" 목록이 원문 블록이 되었다). 이런 항목은 줄바꿈 하나로 잇는다.
    const tightBlocks = !node.attrs?.spread && children.slice(1).some((child) => !LIST_TYPES.has(child.type));
    // 빈 첫 줄로 시작하는 항목("1)" 다음 줄에 코드, "- ::a[버튼]"): 읽을 때 앞에 빈 문단을 넣었다 (normalizeParsedDoc).
    // 기호 뒤에 빈칸 없이 다음 블록을 바로 아래 줄에 잇는다. 빈 줄을 하나 더 두면 항목이 거기서 끝난다.
    const emptyHead = children.length > 1 && children[0].type === "paragraph" && !children[0].content?.length;
    if ((!node.attrs?.spread && !tightBlocks && !emptyHead) || !children.length) {
      const markdown = this.parent?.(node, helpers, context) ?? "";
      const bullet = isBullet ? bulletOf(context) : "-";
      // Tiptap 기본은 늘 "- "(번호 목록은 "1. ")로 시작한다. 목록이 기억한 기호로 바꾼다.
      return bullet !== "-" && markdown.startsWith("- ") ? `${bullet}${markdown.slice(1)}` : withDelimiter(markdown, context);
    }
    const parentAttrs = context?.meta?.parentAttrs || {};
    const isOrdered = context?.parentType === "orderedList";
    const prefix = isOrdered ? getListMarker(parentAttrs.type, (parentAttrs.start ?? 1) - 1 + (context.index || 0), parentAttrs.delimiter === ")" ? ") " : ". ") : `${isBullet ? bulletOf(context) : "-"} `;
    const pad = isOrdered ? " ".repeat(Math.max(prefix.length, helpers.indent("").length)) : helpers.indent("");
    const [first, ...rest] = children;
    // 표는 앞뒤에 빈 줄을 붙여 나온다. 그대로 이으면 빈 줄 없던 항목("- 설명\n  | 표 |")에 빈 줄이 끼어 느슨한 항목이 된다
    const plain = rest.map((child, index) => (helpers.renderChild?.(child, index + 1) ?? helpers.renderChildren([child])).replace(/^\n+|\n+$/g, ""));
    const blocks = plain.map((text) =>
      text
        .split("\n")
        .map((line) => (line ? pad + line : line))
        .join("\n")
    );
    if (emptyHead && node.attrs?.spread) return [`${prefix.trimEnd()}\n${blocks[0]}`, ...blocks.slice(1)].join("\n\n");
    if (!tightBlocks && !emptyHead) return [`${prefix}${helpers.renderChildren([first])}`, ...blocks].join("\n\n");
    // 문단 다음 문단만은 빈 줄이 있어야 둘로 읽힌다
    // 이어 써도 다시 읽어 같은 블록일 때만 줄바꿈 하나로 잇는다 (bookSyntax.js tightGap)
    const firstText = emptyHead ? "" : helpers.renderChildren([first]);
    let markdown = emptyHead ? prefix.trimEnd() : `${prefix}${firstText}`;
    rest.forEach((child, index) => {
      const previous = index === 0 ? first : rest[index - 1];
      const gap = emptyHead && index === 0 ? "\n" : tightGap(previous, child, index === 0 ? firstText : plain[index - 1], plain[index]);
      markdown += gap + blocks[index];
    });
    return markdown;
  },
});

/**
 * 문단 글자가 줄 머리에서 다른 블록 문법으로 읽히지 않게 막는다 (저장했다가 다시 열면 뜻이 바뀌는 것).
 * 예: "2026. 10. 6. 회의"(번호 목록), "- 하이픈"(글머리 목록), "# 해시"(제목), "---"(구분선), "==="(제목 밑줄).
 * 자동 서식을 Backspace로 되돌리거나 붙여 넣으면 이런 문단이 생긴다.
 */
export const escapeBlockStart = (line) =>
  line
    .replace(/^(\s*)(\d{1,9})([.)])(?=\s|$)/, "$1$2\\$3")
    .replace(/^(\s*)([-+*])(?=\s|$)/, "$1\\$2")
    .replace(/^(\s*)(#{1,6})(?=\s|$)/, "$1\\$2")
    .replace(/^(\s*)([-*_])(?=(?:\s*\2){2,}\s*$)/, "$1\\$2")
    .replace(/^(\s*)(=+\s*)$/, "$1\\$2");

// 표 칸 안 문단은 블록 문법으로 읽히지 않으므로 그대로 둔다
const TABLE_CELL_TYPES = new Set(["tableCell", "tableHeader"]);

/**
 * 문단 맨 앞·맨 끝의 줄바꿈과 줄바꿈 바로 앞의 줄바꿈은 기본 표기(줄 끝 빈칸 둘)로 쓰면 빈 줄이 되어 사라진다
 * (다시 열면 없어지고, 저장할 때마다 빈칸이 쌓였다). 그 자리는 편집기가 읽는 <br>로 쓴다. 원래 표기(markup)가 있으면
 * 그대로 두되, 맨 앞 <br> 뒤의 줄바꿈 문자는 뗀다 (<br>만 있는 줄은 HTML 블록이 되어 다음 줄까지 삼킨다).
 */
const withEdgeBreaks = (node) => {
  const content = node.content;
  if (!content?.some((child) => child.type === "hardBreak")) return node;
  let changed = false;
  const next = content.map((child, index) => {
    if (child.type !== "hardBreak") return child;
    const markup = child.attrs?.markup || null;
    const atEdge = index === content.length - 1 || content[index + 1]?.type === "hardBreak";
    const wanted = index === 0 ? (markup || "<br>").replace(/\n+$/, "") : atEdge && !markup ? "<br>" : markup;
    if (wanted === markup) return child;
    changed = true;
    return { ...child, attrs: { ...child.attrs, markup: wanted } };
  });
  return changed ? { ...node, content: next } : node;
};

const SafeParagraph = Paragraph.extend({
  // emptyAsNbsp: 위룸만 켠다. 블로그·게시판·교재는 Tiptap 기본(빈 문단 하나는 빈 줄)을 그대로 쓴다.
  addOptions() {
    return { ...this.parent?.(), emptyAsNbsp: false };
  },
  renderMarkdown(node, helpers, context) {
    // 위룸: 문서 바로 아래의 빈 문단은 늘 &nbsp;로 쓴다. Tiptap 기본은 연달아 둘째부터만 &nbsp;이고 첫째는 빈 글("")이라
    // 다시 열면 빈 문단 하나가 사라졌다(위룸 되살리기·복제). &nbsp; 문단은 빈 문단으로 읽는다 (Paragraph.parseMarkdown).
    if (this.options?.emptyAsNbsp && !node?.content?.length && context?.parentType === "doc") return "&nbsp;";
    const markdown = this.parent?.(withEdgeBreaks(node), helpers, context) ?? "";
    if (!markdown || markdown === "&nbsp;" || TABLE_CELL_TYPES.has(context?.parentType)) return markdown;
    // 줄바꿈(hardBreak) 뒤의 줄도 블록 문법으로 읽힐 수 있다 (목록은 문단을 끊고 시작한다)
    // 첫 줄 앞의 네 칸 이상 공백은 코드 블록이 된다. 문단 앞 공백은 화면에 보이지 않으므로 지운다.
    return markdown
      .replace(/^(?: {4,}|\t)[ \t]*/, "")
      .split("\n")
      .map(escapeBlockStart)
      .join("\n");
  },
});

// 할 일과 보통 항목이 섞인 목록("- 만들 파일: …" 다음 "- [ ] 1단계"처럼 Claude가 쓰는 계획 문서에 흔하다)은
// 마크다운에서 목록 하나인데, 편집기는 글머리 목록과 할 일 목록 둘로 읽어 원문 블록이 되었다.
// 할 일 목록 하나로 읽고 보통 항목은 체크 상자 없는 할 일 항목(plain)으로 둔다 (markdownBlocks.js mergeMixedTaskList).
// plain 항목은 "- 글"로 쓰고, 화면에서는 체크 상자 대신 글머리 점을 보인다 (ContentEditor.scss).
const MixedTaskItem = TaskItem.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      plain: {
        default: false,
        // 새 항목(Enter)은 체크 상자가 있는 할 일 항목으로 만든다
        keepOnSplit: false,
        parseHTML: (el) => el.hasAttribute("data-plain"),
        renderHTML: (attrs) => (attrs.plain ? { "data-plain": "" } : {}),
      },
    };
  },
  renderMarkdown(node, helpers, context) {
    const markdown = this.parent?.(node, helpers, context) ?? "";
    // 체크 상자 뒤 빈칸은 하나로. 글이 빈칸으로 시작하면("- [ ]  일", Ctrl+Backspace 뒤 흔하다) 공개 화면 변환기(remark)는
    // 그 빈칸을 글로 읽어 편집기와 뜻이 달라 보였고, 다시 열면 할 일 목록 전체가 원문 블록이 되었다.
    const single = markdown.replace(/^(- \[[ xX]\])[ \t]{2,}/, "$1 ");
    const plain = node.attrs?.plain ? single.replace(/^- \[[ xX]\] /, "- ") : single;
    // 앞 목록과 떼어 쓸 때 정한 기호 (listRuns.js). 할 일 목록은 기호를 기억하지 않으므로 쓸 때만 들어온다.
    const marker = context?.meta?.parentAttrs?.marker;
    return BULLET_MARKERS.has(marker) && marker !== "-" && plain.startsWith("- ") ? `${marker}${plain.slice(1)}` : plain;
  },
});

// Ctrl+Enter(Mac은 Cmd+Enter): 커서가 든 할 일 항목을 체크하거나 푼다. 마우스로 상자를 누르지 않아도 된다.
// 줄바꿈(HardBreak)도 Mod-Enter를 쓰므로 우선순위를 높여 할 일 항목 안에서만 먼저 받는다 (밖에서는 줄바꿈 그대로).
const TaskToggleKey = Extension.create({
  name: "taskToggleKey",
  priority: 1000,
  addKeyboardShortcuts() {
    return { "Mod-Enter": () => toggleTaskItem(this.editor.state, (tr) => this.editor.view.dispatch(tr)) };
  },
});

/**
 * 커서(또는 선택)가 든 할 일 항목의 체크를 바꾼다. 보통 항목(체크 상자 없음)·할 일 밖이면 false.
 * 선택이 여러 항목에 걸치면 모두 같은 상태로 맞춘다 (하나라도 안 했으면 모두 체크).
 */
export const toggleTaskItem = (state, dispatch) => {
  const type = state.schema.nodes.taskItem;
  if (!type) return false;
  const items = [];
  const { from, to } = state.selection;
  state.doc.nodesBetween(from, to, (node, pos) => {
    if (node.type === type && !node.attrs.plain) items.push({ node, pos });
  });
  // 커서가 든 항목 (선택이 항목 안 글에만 걸치면 nodesBetween에 바깥 항목이 들어오지 않을 수 있다)
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type === type) {
      if (!node.attrs.plain && !items.some((item) => item.pos === $from.before(depth))) items.unshift({ node, pos: $from.before(depth) });
      break;
    }
  }
  if (!items.length) return false;
  const checked = !items.every((item) => item.node.attrs.checked);
  if (dispatch) {
    const tr = state.tr;
    items.forEach(({ node, pos }) => tr.setNodeMarkup(pos, undefined, { ...node.attrs, checked }));
    dispatch(tr);
  }
  return true;
};

/** 할 일 항목 체크 상자의 이름. 체크 여부는 상자 상태로 읽히므로 이름에는 할 일 글만 둔다. */
export const taskCheckboxLabel = (node) => {
  const text = (node?.textContent || "").trim();
  return `할 일: ${text ? (text.length > 80 ? `${text.slice(0, 80)}…` : text) : "빈 항목"}`;
};

// book: 교재 편집기. 위니북스 문법(지시문·형광펜·한글에 붙은 굵게)을 읽고, 제목을 공개 화면처럼 한 단계 내려 그린다.
// undoRedo: false이면 기본 되돌리기를 뺀다. 여러 사람이 함께 고칠 때는 내가 한 것만 되돌리는 협업 되돌리기를 쓴다.
// directives: 교재가 아닌 편집기에서 홈페이지 블록(소개 상자·링크 버튼·하위 페이지 카드)을 쓴다 (위룸). 교재는 이미 지시문을 다 쓴다.
// 취소선 Ctrl+Shift+X (Mac은 Cmd+Shift+X). Tiptap 기본 Mod-Shift-s는 그대로 둔다: 데스크톱·웹판은 그 키를 '다른 이름으로 저장'이
// 먼저 가져가고, 메뉴가 그 키를 잡지 않는 곳(위룸)은 전처럼 쓴다.
const StrikeShortcut = Extension.create({
  name: "strikeShortcut",
  addKeyboardShortcuts() {
    return { "Mod-Shift-x": () => this.editor.isEditable && this.editor.commands.toggleStrike() };
  },
});

const baseExtensions = ({ book = false, directives = false, undoRedo = true } = {}) => [
  StarterKit.configure({
    ...(undoRedo ? {} : { undoRedo: false }),
    // 마크다운에는 밑줄이 없다 (Tiptap은 ++글자++로 써서 공개 화면·GitHub에서 그대로 보인다). Ctrl+U는 아무것도 하지 않는다.
    underline: false,
    paragraph: false,
    heading: false,
    hardBreak: false,
    bulletList: false,
    orderedList: false,
    listItem: false,
    codeBlock: false,
    code: false,
    // 링크는 아래 KoreanLink로 바꿔 끼운다 (주소 앞뒤에 붙은 한글을 링크에 넣지 않는다, koreanLinks.js)
    link: false,
    // 문서 끝 숨은 메모(memoStore) 뒤에는 빈 문단을 붙이지 않는다. 그 뒤 줄에서 Backspace를 누르면 메모 덩어리가 통째로
    // 지워졌다. 끝 빈 문단은 메모 덩어리 앞에 둔다 (memos.js 지킴이).
    trailingNode: { notAfter: ["paragraph", "memoStore"] },
    // 글자·그림을 끌 때 놓을 자리: 기본은 글자색 1px 줄(구분선처럼 보였다). 블록 끌기 막대와 같은 파란 막대로 (ContentEditor.scss)
    dropcursor: { color: false, width: 4, class: "content-editor-dropcursor" },
  }),
  KoreanLink.configure({ openOnClick: false, autolink: false, HTMLAttributes: { rel: "noopener noreferrer", target: null } }),
  SafeParagraph.configure({ emptyAsNbsp: directives && !book }),
  createHeading(book ? 1 : 0),
  withBulletMarker(withLooseSpacing(BulletList)),
  withOrderedDelimiter(withLooseSpacing(MarkedOrderedList)),
  SpreadListItem,
  withLooseSpacing(TaskList),
  // 화면 읽기 프로그램이 읽는 체크 상자 이름 (기본값은 영어 "Task item checkbox for …")
  MixedTaskItem.configure({ nested: true, a11y: { checkboxLabel: taskCheckboxLabel } }),
  BookCode,
  book || directives ? LoneTilde : RangeTilde,
  HtmlEmphasis,
  BookCodeBlock,
  // 표는 칸 너비(숨은 메모)를 들고 다니는 WidthTable로 바꿔 끼운다 (tableWidths.js)
  TableKit.configure({ table: false }),
  WidthTable.configure({ resizable: false }),
  BookImage.configure({ inline: false, allowBase64: false }),
  // 크기 있는 그림 줄(<img … width="50%">)을 블록 그림으로 읽는다 (imageSize.js)
  SizedImageMarkdown,
  HtmlImageMarkdown,
  // 표 칸 안의 크기 있는 그림 (imageSize.js)
  CellImageMarkdown,
  // 글자 서식(글꼴·크기): <span style="…">로 저장한다 (inlineStyles.js)
  FontStyle,
  // 키보드 키·아래 첨자·위 첨자: <kbd>·<sub>·<sup>로 저장한다 (inlineTags.js)
  ...inlineTagExtensions,
  // 메모: 고른 글자에 <span data-memo>, 내용은 문서 끝 숨은 메모 (memos.js)
  ...memoExtensions,
  InlineImage,
  // 링크 걸린 그림(README 배지 [![…](…)](…)) (linkedImages.js)
  LinkedImage,
  FloatingImage,
  ...lineBreakExtensions,
  ...(book ? bookSyntaxExtensions : directives ? siteBlockExtensions : []),
  RawMarkdown,
];

// 마크다운 표는 첫 행만 제목 행이다. 제목 행 삭제, 칸 붙여넣기 등으로 어긋난 칸 종류를 저장될 모양에 맞춘다
// (첫 행 → tableHeader, 나머지 → tableCell). 맞추지 않으면 다시 열었을 때 제목 행이 달라 보인다.
const MarkdownTableCells = Extension.create({
  name: "markdownTableCells",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        appendTransaction: (transactions, _oldState, state) => {
          if (!transactions.some((tr) => tr.docChanged)) return null;
          const { tableHeader, tableCell } = state.schema.nodes;
          // 표가 없는 문서는 훑지 않는다 (글자마다 문서 전체를 훑던 것, tableWidths.js docHasTable)
          if (!tableHeader || !tableCell || !docHasTable(state.doc)) return null;
          let tr = null;
          state.doc.descendants((node, pos) => {
            if (node.type.name !== "table") return !node.isTextblock;
            node.forEach((row, rowOffset, rowIndex) => {
              row.forEach((cell, cellOffset) => {
                const type = rowIndex === 0 ? tableHeader : tableCell;
                if (cell.type === type) return;
                tr = tr || state.tr;
                tr.setNodeMarkup(pos + 1 + rowOffset + 1 + cellOffset, type, cell.attrs);
              });
            });
            return false;
          });
          return tr;
        },
      }),
    ];
  },
});

/**
 * 편집기 인스턴스용 확장
 * @param {{ placeholder?: string, rawMarkdownView?: any, codeBlockView?: any, book?: boolean, tableWidths?: boolean }} [options]
 *   tableWidths: 표 칸 경계를 끌어 너비를 정한다 (마크다운에 숨은 메모로 남긴다). 메모를 남길 수 없는 곳(HTML 문서)에서는 끈다.
 */
// 밑줄은 쓰지 않는다 (StarterKit underline: false). 브라우저 기본 동작으로 잠깐 밑줄이 그어지지 않게 Ctrl+U를 막는다.
const NoUnderline = Extension.create({
  name: "noUnderline",
  addKeyboardShortcuts: () => ({ "Mod-u": () => true }),
});

// openFile: { open(file), canOpen(file) } 주면 첨부 파일 카드 중 canOpen이 참인 것에 "열기" 단추를 단다 (fileLinks.js)
// openLink(href): 주면 문서 링크 블록(다른 .md 문서로 가는 링크 한 줄)을 누르거나 Ctrl+링크를 누르면 연다 (pageLinks.js)
// isPageLink(href): 문서 링크 블록으로 볼 주소인지 (없으면 .md 문서)
//   위룸은 다른 링크도 그냥 누르면 연다 (마우스만, 고치기는 마우스를 올리면 뜨는 링크 말풍선으로. SelectionMenu hoverLinks)
// lockPageLinks: 문서 링크 블록 글자를 본문에서 못 고치게 잠근다 (이름은 블록 메뉴 '이름 바꾸기'로, pageLinks.js)
// floatingImageView: 떠 있는 그림(도장 등)을 끌어 옮기고 크기를 바꾸는 노드 뷰 (components/floatingImageView.js)
// arrows: 치는 대로 바뀌는 화살표 (markdownInput.js). 끄면 링크·그림 입력 규칙만 남는다
export const createEditorExtensions = ({ placeholder, rawMarkdownView, codeBlockView, floatingImageView, book = false, directives = false, tableWidths = true, arrows = true, openLink = null, isPageLink = null, lockPageLinks = false, openFile = null, undoRedo = true, tabStop = null, editorShortcuts = false } = {}) => [
  ...baseExtensions({ book, directives, undoRedo }).map((extension) => {
    if (extension.name === "rawMarkdown" && rawMarkdownView) return extension.extend({ addNodeView: () => rawMarkdownView });
    if (extension.name === "codeBlock" && codeBlockView) return extension.extend({ addNodeView: () => codeBlockView });
    if (extension.name === "floatingImage" && floatingImageView) return extension.extend({ addNodeView: () => floatingImageView });
    return extension;
  }),
  SlashCommand,
  // 위룸 콜아웃 아이콘을 눌러 종류 바꾸기 (calloutIcons.js)
  ...(directives && !book ? [CalloutIcons] : []),
  Search,
  BlockFlash,
  ...(openLink ? [PageLinks.configure({ open: openLink, isPage: isPageLink, lock: lockPageLinks, clickOpen: directives && !book })] : []),
  NoUnderline,
  // 글꼴 조각이 도착하면 편집기를 다시 그린다 (제목에 친 한글이 눌러야 보이던 것, fontRepaint.js)
  FontRepaint,
  BlockKeys,
  // 블록 통째로 고르기·지우기 (핸들 누르기, 여백에서 끌기)
  BlockSelection,
  // 여러 블록을 고른 채 Tab·Shift+Tab: 목록 항목은 함께 들여쓰고, 제목은 한 단계씩 내리고 올린다 (blockIndent.js)
  // 들여쓸 것이 없는 Tab도 받는다 (Esc 다음 Tab은 편집기 밖으로). tabStop을 주지 않으면 위룸만 (블로그·게시판·교재는 전처럼)
  BlockIndent.configure({ tabStop: tabStop ?? (directives && !book) }),
  // 목록 첫 항목의 Tab: 바로 위가 다른 목록이면 그 마지막 항목 아래로 (blockIndent.js sinkIntoPreviousList)
  ListTabIntoPrevious,
  // 위룸: 사이 블록을 지워 같은 종류 목록 둘이 맞붙으면 하나로 잇는다 (listRejoin.js). 블로그·게시판·교재는 전처럼
  ...(directives && !book ? [ListRejoin] : []),
  // 위룸: 하위 항목이 있는 목록 항목 끝 Enter는 새 항목을 첫 하위 항목으로 (listEnterChildren.js)
  ...(directives && !book ? [ListEnterChildren] : []),
  // 글 편집기에서 손에 익은 키: 취소선 Ctrl+Shift+X, ```js + Enter로 언어 정하기. 쓰는 곳이 켤 때만 (기본은 전과 같다)
  ...(editorShortcuts ? [StrikeShortcut, CodeLanguageEnter] : []),
  // [[ 로 노트 링크 고르기: 쓰는 곳이 고르는 창을 줄 때만 (ContentEditor noteLinkTrigger, noteLinks.js)
  NoteLinkTrigger,
  // @ 로 사람 멘션: 쓰는 곳이 사람 목록을 줄 때만 (ContentEditor mentions, mentions.js)
  MentionTrigger,
  // "📎 이름" 첨부 파일 줄을 파일 카드 + 다운로드 단추로 (fileLinks.js)
  openFile ? FileLinks.configure(openFile) : FileLinks,
  // 코드 블록 안 Tab·Shift+Tab·Enter 들여쓰기 (codeIndent.js)
  CodeIndent,
  // 줄 끝 인라인 코드·키 뒤 Enter는 새 줄에 그 서식을 넘기지 않는다 (markBoundaries.js)
  StopCodeOnEnter,
  MarkdownInput.configure({ arrows }),
  // 위룸: 줄 맨 앞 '" '·"| "는 새 인용, "> "는 토글 (markdownInput.js). Ctrl+Shift+H 형광펜 (inlineTags.js)
  ...(directives && !book ? [QuoteInput, RoomHighlightKey] : []),
  // "- [ ] "로 바꾼 바로 뒤 Backspace의 커서 (markdownInput.js)
  TaskInputUndo,
  // 할 일 항목에서 Ctrl+Enter로 체크·풀기
  TaskToggleKey,
  CodeHighlight,
  // 문단 안 줄바꿈 문자는 미리보기·PDF처럼 띄어쓰기로 보인다 (원문은 그대로)
  SoftBreaks,
  MarkdownTableCells,
  // 표 칸 안에는 글 줄·그림만: 칸 안 자동 서식(- ## 1. ```)을 막고 붙여 넣은 블록은 줄로 편다 (tableCellGuard.js)
  CellBlockGuard,
  // 위룸: 칸 경계를 두 번 누르면 그 칸을 글 폭에 맞춘다 (엑셀처럼). 다른 곳은 칸 너비를 처음 모양으로 되돌린다
  ...(tableWidths ? [TableColumnResize.configure({ autoFit: directives && !book })] : []),
  TableWidthCleanup.configure({ allowed: tableWidths }),
  // 빈 제목에는 단계를, 빈 문서에는 안내 문구를, 커서가 있는 빈 줄에는 슬래시 메뉴 안내를 보여준다.
  // 제목을 먼저 본다: 빈 문서에서 "# "을 치면 빈 제목 하나만 남아 문서가 여전히 비어 있다.
  // 위룸은 빈 제목의 '제목 1'을 커서가 떠나도 흐리게 남긴다 (11/18). 그래서 모든 빈 줄에 표시를 달고
  // 커서가 없는 빈 줄은 글을 비운다 (슬래시 안내는 커서 줄에만). 화면 서식은 ContentEditor.scss .site-blocks.
  Placeholder.configure({
    showOnlyCurrent: !(directives && !book),
    placeholder: ({ editor, node, hasAnchor }) => {
      if (node.type.name === "heading") return `제목 ${node.attrs.level}`;
      // 빈 링크 버튼은 파란 상자만 보여 무엇을 쓸지 모른다
      if (node.type.name === "directiveLeaf" && /btn-link/.test(node.attrs.attrs || "")) return "단추 글자 (예: 참여 신청하기)";
      if (editor.isEmpty) return placeholder || "내용을 입력하세요";
      if (!hasAnchor) return "";
      return node.type.name === "paragraph" ? "\"/\"를 눌러 블록 넣기" : "";
    },
  }),
];

const sharedManagers = new Map();
const LIST_ITEM_TYPES = new Set(["listItem", "taskItem"]);
const isSizedImageNode = (node) =>
  node?.type === "image" && Boolean(node.attrs?.width || node.attrs?.pixelWidth || node.attrs?.pixelHeight || node.attrs?.html);

/**
 * 마크다운 변환기가 만든 JSON을 편집기 스키마에 맞게 고친다. 저장했을 때 같은 마크다운이 나오는 표현만 바꾼다.
 * - 글자와 함께 있는 이미지(문단·표 칸 안) → inlineImage
 * - 목록 항목 바로 아래 글자(하위 목록이 바로 이어지는 항목의 글자) → 문단으로 감싼다. 빈 항목("1.")에는 빈 문단을 둔다.
 * 그래도 맞지 않는 구조(목록 항목이 코드 블록으로 시작하는 등)는 호출부에서 원문 블록으로 보존한다.
 */
export const normalizeParsedDoc = (node, schema) => {
  const type = schema.nodes[node?.type];
  if (!type || !Array.isArray(node.content)) return node;
  // 표 칸에 크기 있는 그림 하나뿐이면 칸 안 블록 그림으로 둔다 (편집기가 그렇게 쓴다, imageSize.js CellImageMarkdown).
  // 글 안 그림(inlineImage)은 크기를 들고 있지 않다.
  const isCell = TABLE_CELL_TYPES.has(node.type);
  let content = node.content.map((child) =>
    isCell && child.type === "paragraph" && child.content?.length === 1 && isSizedImageNode(child.content[0])
      ? child.content[0]
      : normalizeParsedDoc(child, schema)
  );
  if (type.inlineContent) content = content.map((child) => (child.type === "image" ? { ...child, type: "inlineImage" } : child));
  if (LIST_ITEM_TYPES.has(node.type)) {
    const grouped = [];
    content.forEach((child) => {
      if (!schema.nodes[child.type]?.isInline) grouped.push(child);
      else if (grouped.at(-1)?.inlineRun) grouped.at(-1).content.push(child);
      else grouped.push({ type: "paragraph", content: [child], inlineRun: true });
    });
    content = grouped.map((child) => {
      const next = { ...child };
      delete next.inlineRun;
      return next;
    });
    if (!content.length) content = [{ type: "paragraph" }];
    // 항목은 문단으로 시작해야 한다. 빈 첫 줄로 시작하는 항목("1)" 다음 줄에 코드, "- ::a[버튼]")은 앞에 빈 문단을 둔다.
    // 쓸 때 빈 문단은 기호만 남긴다 (SpreadListItem). 전에는 스키마 오류로 원문 블록이 되었다.
    else if (content[0].type !== "paragraph") content = [{ type: "paragraph" }, ...content];
  }
  return { ...node, content };
};

/**
 * 기호만 있는 목록 줄("1) ", "- ")의 끝 빈칸을 뗀 글 (marked에 넘길 때만 쓴다).
 * marked는 기호 뒤에 빈칸만 있고 줄이 끝나면 목록으로 읽지 않는다(CommonMark·공개 화면은 빈 첫 줄로 시작하는 항목).
 * 빈칸을 떼도 뜻은 같다. 코드 울타리 안은 건드리지 않는다.
 */
export const trimBareMarkers = (markdown) => {
  if (typeof markdown !== "string" || !/^[ \t>]*(?:[-*+]|\d{1,9}[.)])[ \t]+$/m.test(markdown)) return markdown;
  let fence = null;
  return markdown
    .split("\n")
    .map((line) => {
      const marker = line.match(/^[ \t>]*(`{3,}|~{3,})/);
      if (fence) {
        if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length) fence = null;
        return line;
      }
      if (marker) {
        fence = marker[1];
        return line;
      }
      return line.replace(/^([ \t>]*(?:[-*+]|\d{1,9}[.)]))[ \t]+$/, "$1");
    })
    .join("\n");
};

// JSON 왕복만으로는 스키마에 맞지 않는 노드(문단 안 블록 이미지 등)를 찾지 못한다.
// 편집기에 넣기 전에 기본 속성과 텍스트 병합까지 적용하고, 유효하지 않으면 호출부에서 원문으로 보존한다.
class EditorMarkdownManager extends MarkdownManager {
  constructor(extensions, { site = false, loneTilde = false, details = false } = {}) {
    // marked는 전역 하나를 같이 쓰면 교재 문법 규칙이 일반 변환기에도 붙는다. 변환기마다 따로 둔다.
    super({ extensions, marked: new Marked() });
    this.editorSchema = getSchema(extensions);
    // 위룸 변환기 (빈 문단을 &nbsp;로 쓰고 읽는다. markdownBlocks.js도 이 값을 본다)
    this.site = site;
    // 교재·위룸 변환기 (홑 물결을 글자로 읽는다, LoneTilde. markdownBlocks.js가 뜻을 견줄 때 이 값을 본다)
    this.loneTilde = loneTilde;
    // 교재 변환기: <details> 여는 줄부터 닫는 줄까지를 블록 하나로 읽는다 (markdownBlocks.js splitBlocks, bookSyntax.js DetailsToggleBlock)
    this.details = details;
  }

  // 앞뒤 글자 사이에 ** 로 감싼 글이 이 변환기에서 서식으로 읽히는지 (tagUnflankedEmphasis의 확인)
  readsEmphasis(type, prev, text, next) {
    const key = `${type}\u0000${prev}\u0000${text}\u0000${next}`;
    const cache = (this.emphasisReads ||= new Map());
    if (!cache.has(key)) {
      const delimiter = { bold: "**", italic: "*", strike: "~~" }[type];
      let found = false;
      try {
        const doc = super.parse(`${prev}${delimiter}${text}${delimiter}${next}`);
        found = JSON.stringify(doc).includes(`"type":"${type}"`);
      } catch {
        found = false;
      }
      if (cache.size > 500) cache.clear();
      cache.set(key, found);
    }
    return cache.get(key);
  }

  // tagUnflankedEmphasis가 표시한 서식(attrs.html)은 마크다운 기호 대신 HTML 태그로 쓴다
  getMarkOpening(markType, mark, openingMode, markText) {
    const tag = mark?.attrs?.html && EMPHASIS_TAGS[markType];
    return tag ? `<${tag}>` : super.getMarkOpening(markType, mark, openingMode, markText);
  }

  getMarkClosing(markType, mark, openingMode, markText) {
    const tag = mark?.attrs?.html && EMPHASIS_TAGS[markType];
    return tag ? `</${tag}>` : super.getMarkClosing(markType, mark, openingMode, markText);
  }

  parse(markdown) {
    const doc = this.editorSchema.nodeFromJSON(normalizeParsedDoc(super.parse(trimBareMarkers(markdown)), this.editorSchema));
    doc.check();
    return doc.toJSON();
  }

  // 링크를 걸지 않은 맨 주소(https://…, www.…) 안의 _·~·*는 \로 막지 않는다. 마크다운(GFM)은 맨 주소를 링크로 읽는데,
  // 막으면 \까지 주소에 들어가 공개 화면의 링크가 깨지고(…/1a\_b/edit) 다시 열면 그 문단이 원문 블록이 되었다.
  // 주소 끝의 문장부호(. , : ! ? * _ ~)는 GFM도 주소에 넣지 않으므로 전처럼 막는다. 링크·코드 글자는 전처럼.
  encodeTextForMarkdown(text, node, parentNode) {
    const encoded = this.encodeTextWithUrls(text, node, parentNode);
    // 코드 글자는 변환기가 그대로 두므로(글자 &gt;도 그대로) 건드리지 않는다
    const inCode = (parentNode?.type != null && this.codeTypes.has(parentNode.type)) || (node?.marks || []).some((mark) => this.codeTypes.has(typeof mark === "string" ? mark : mark.type));
    return inCode ? encoded : this.plainGreaterThan(encoded, node);
  }

  // 글 속 > 는 줄 머리(인용)가 아니면 &gt;로 쓰지 않는다. Tiptap은 늘 &gt;로 써서, 고친 블록의 고치지 않은 줄(a > b)까지 글자가 바뀌었다.
  // 줄 머리의 >는 인용 기호로 읽히므로 그대로 이스케이프하고, < 는 HTML 태그로 읽힐 수 있어 계속 &lt;로 쓴다.
  plainGreaterThan(encoded, node) {
    // CommonMark는 줄 머리에서 공백 0~3칸(탭 포함) 뒤의 >도 인용으로 읽으므로, 줄 머리에서 공백·탭만 지난 자리도 이스케이프한다
    // (&gt; 하나마다 앞 글 전체를 훑지 않도록, 마지막 줄바꿈 뒤만 본다)
    // 노드 앞에 다른 글 노드(굵게·코드·링크 등)가 있으면, 줄바꿈 없이 공백만 지난 자리는 줄 머리가 아니다
    return encoded.replace(/&gt;/g, (match, at) => {
      const lineStart = encoded.lastIndexOf("\n", at - 1) + 1;
      if (lineStart === 0 && node?.midLine) return ">";
      const head = encoded.slice(lineStart, at);
      return /^[ \t]*$/.test(head) ? match : ">";
    });
  }

  encodeTextWithUrls(text, node, parentNode) {
    const encoded = super.encodeTextForMarkdown(text, node, parentNode);
    if (encoded === text || !BARE_URL_HINT.test(text) || node?.marks?.some((mark) => (mark?.type ?? mark) === "link")) return encoded;
    let out = "";
    let last = 0;
    for (const match of text.matchAll(BARE_URL)) {
      out += super.encodeTextForMarkdown(text.slice(last, match.index), node, parentNode);
      out += super.encodeTextForMarkdown(match[0], node, parentNode).replace(/\\([_~*])/g, "$1");
      last = match.index + match[0].length;
    }
    return out + super.encodeTextForMarkdown(text.slice(last), node, parentNode);
  }

  // 인라인 코드 앞뒤 빈칸("`Bearer `")은 코드 안에 둔다. Tiptap은 글자 서식이 열리고 닫히는 자리의 빈칸을 모두 서식 밖으로 빼서
  // "`Bearer` "가 되어 뜻이 바뀌었다(굵게·기울임은 빈칸으로 끝날 수 없으니 빼는 것이 맞다). 코드 글자의 앞뒤 빈칸만
  // 잠시 다른 글자로 바꿔 두고 쓴 뒤 되돌린다. 문서에 그 글자가 이미 있으면(거의 없다) 바꾸지 않는다.
  serialize(content) {
    return separateEmptyNestedItems(this.serializeBlocks(content));
  }

  serializeBlocks(content) {
    const json = typeof content?.toJSON === "function" ? content.toJSON() : content;
    let changed = false;
    const hold = (node) => {
      if (node?.type === "text" && node.marks?.some((mark) => mark.type === "code") && /^\s|\s$/.test(node.text || "")) {
        changed = true;
        return { ...node, text: node.text.replace(/^\s+|\s+$/g, (run) => [...run].map((char) => HELD_SPACES.get(char) ?? char).join("")) };
      }
      return Array.isArray(node?.content) ? { ...node, content: node.content.map(hold) } : node;
    };
    // 바로 이어진 같은 종류 목록은 기호를 바꿔 쓴다 (listRuns.js).
    // 위룸: 문서 끝의 빈 문단(편집기가 늘 붙이는 것)은 쓰지 않는다. 문서 안 빈 문단은 &nbsp;로 쓰므로(SafeParagraph) 끝에 남으면 글이 된다.
    const separated = markMidLine(tagUnflankedEmphasis(splitCodeRuns(separateListRuns(this.site ? withoutTrailingEmptyParagraphs(json) : json)), (type, prev, text, next) => this.readsEmphasis(type, prev, text, next)));
    const serialized = JSON.stringify(separated ?? null);
    if (!serialized || [...HELD_SPACES.values()].some((char) => serialized.includes(char))) return super.serialize(separated);
    const held = hold(separated);
    if (!changed) return super.serialize(separated);
    let markdown = super.serialize(held);
    HELD_SPACES.forEach((char, space) => {
      markdown = markdown.replaceAll(char, space);
    });
    return markdown;
  }
}

// 줄 한가운데서 시작하는 글 노드(앞 형제가 있고 hardBreak가 아닌 것)에 표시를 단다. plainGreaterThan이 줄 머리 판정에 쓴다.
const markMidLine = (json) => {
  if (!Array.isArray(json?.content)) return json;
  return {
    ...json,
    content: json.content.map((child, index, all) => {
      const next = markMidLine(child);
      return child?.type === "text" && index > 0 && all[index - 1]?.type !== "hardBreak" ? { ...next, midLine: true } : next;
    }),
  };
};

// 비운 중첩 목록 항목("- a\n  - ")은 앞 문단에 붙으면 빈 항목이 문단을 제목으로 만드는 밑줄(setext)로 읽힌다.
// 그런 빈 항목 앞에는 빈 줄을 둔다. 코드 울타리 안은 건드리지 않는다.
const EMPTY_ITEM_LINE = /^( *)(?:[-*+]|\d{1,9}[.)])[ \t]*$/;
const ITEM_LINE = /^( *)(?:[-*+]|\d{1,9}[.)])[ \t]/;
const separateEmptyNestedItems = (markdown) => {
  if (typeof markdown !== "string" || !/^ *(?:[-*+]|\d{1,9}[.)])[ \t]*$/m.test(markdown)) return markdown;
  const lines = markdown.split("\n");
  const out = [];
  let fence = null;
  for (const line of lines) {
    // 목록 안 울타리는 4칸 이상 들여쓸 수 있다. 닫는 울타리는 여는 것과 같은 문자이고 길이가 같거나 길어야 한다
    const mark = /^ *(`{3,}|~{3,})/.exec(line);
    if (mark) {
      if (!fence) fence = { char: mark[1][0], size: mark[1].length };
      else if (mark[1][0] === fence.char && mark[1].length >= fence.size && /^ *(`{3,}|~{3,}) *$/.test(line)) fence = null;
    }
    const empty = !fence && !mark && EMPTY_ITEM_LINE.exec(line);
    const prev = out[out.length - 1];
    if (empty && prev !== undefined && prev.trim() !== "") {
      const indent = empty[1].length;
      const prevItem = ITEM_LINE.exec(prev);
      const prevIndent = prev.length - prev.trimStart().length;
      if (prevItem ? indent > prevItem[1].length : prevIndent <= indent) out.push("");
    }
    out.push(line);
  }
  return out.join("\n");
};

// 맨 주소 (GFM 주소 자동 링크와 같은 시작. 끝의 문장부호는 뺀다). 주소 안에 \가 있으면(드물다) 손대지 않는다.
const BARE_URL_HINT = /https?:\/\/|www\./i;
const BARE_URL = /(?:https?:\/\/|www\.)[^\s<>\\`]*[^\s<>\\`?!.,:*_~'")\]]/gi;

// 이웃한 글 노드가 둘 다 인라인 코드인데 다른 서식(링크·굵게 등)이 다르면 코드를 한 조각으로 잇지 않고 끊는다.
// Tiptap 변환기는 코드를 이웃 노드까지 열어 둔 채 안쪽 서식만 닫아서, [`a`](주소) 뒤에 코드 글자가 붙으면
// "`[a](주소)X`"처럼 링크가 코드 안의 글자가 되었다. 뒤 노드의 코드에 표시 속성을 달면 변환기가 다른 서식으로 보고 닫고 다시 연다.
// (표시 속성은 마크다운 글에 쓰이지 않는다)
const otherMarksKey = (node) =>
  JSON.stringify(
    (node.marks || [])
      .filter((mark) => mark.type !== "code")
      .map((mark) => [mark.type, mark.attrs || null])
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
  );
const hasCodeMark = (node) => node?.type === "text" && node.marks?.some((mark) => mark.type === "code");
const splitCodeRuns = (json) => {
  if (!Array.isArray(json?.content)) return json;
  let changed = false;
  let splits = 0;
  const content = json.content.map((child, index, all) => {
    const next = splitCodeRuns(child);
    if (next !== child) changed = true;
    const prev = all[index - 1];
    if (!hasCodeMark(child) || !hasCodeMark(prev) || otherMarksKey(child) === otherMarksKey(prev)) return next;
    changed = true;
    splits += 1;
    return { ...next, marks: next.marks.map((mark) => (mark.type === "code" ? { ...mark, attrs: { ...mark.attrs, split: splits } } : mark)) };
  });
  return changed ? { ...json, content } : json;
};

// 굵게·기울임·취소선의 여는 기호 바로 뒤가 문장부호이고 그 앞이 글자·숫자면(가나**(추정)**), CommonMark는 그 기호를 서식 시작으로 읽지 않는다
// (닫는 쪽도 마찬가지: **(추정)**다음). 그런 서식은 마크다운 기호 대신 <strong>·<em>·<del> 태그로 쓴다.
// 서식 표시 attrs.html을 JSON에만 달아 두면 getMarkOpening/Closing(아래 EditorMarkdownManager)이 태그를 쓴다.
const EMPHASIS_TAGS = { bold: "strong", italic: "em", strike: "del" };
const WHITESPACE = /\s/u;
const PUNCTUATION = /[\p{P}\p{S}]/u;
const markKey = (mark) => `${mark.type}${JSON.stringify(mark.attrs || null)}`;
const markKeys = (node) => new Set((node?.marks || []).map(markKey));
const isWhitespaceOrPunctuation = (char) => WHITESPACE.test(char) || PUNCTUATION.test(char);
// 서식 하나가 이웃 글자 때문에 마크다운 기호로는 읽히지 않는지 본다. 판단이 어려우면(다른 서식이 같은 자리에서 열고 닫으면) 건드리지 않는다.
const emphasisUnreadable = (nodes, from, to, key, type, reads) => {
  const first = nodes[from];
  const last = nodes[to - 1];
  if (first?.type !== "text" || last?.type !== "text" || nodes.slice(from, to).some((node) => node.type !== "text")) return false;
  const text = nodes.slice(from, to).map((node) => node.text || "").join("");
  const trimmed = text.trim();
  if (!trimmed) return false;
  const others = (node) => [...markKeys(node)].filter((item) => item !== key);
  // 인라인 코드는 늘 가장 안쪽이라 서식 기호 바로 옆에 백틱이 온다. 다른 서식이 같은 자리에서 열면 판단하지 않는다.
  const sameAs = (node, other) => {
    const keys = markKeys(other);
    return others(node).every((item) => keys.has(item) || item.startsWith("code"));
  };
  const hasNewCode = (node, other) => others(node).some((item) => item.startsWith("code") && !markKeys(other).has(item));
  const before = nodes[from - 1];
  const after = nodes[to];
  let suspect = null;
  // 변환기에 읽혀 볼 글: 인라인 코드가 서식 기호 바로 옆에 오면 백틱을 붙여 본다
  let oracleText = trimmed;
  if (!WHITESPACE.test(text[0]) && sameAs(first, before || { marks: [] })) {
    const code = hasNewCode(first, before || { marks: [] });
    if (code) oracleText = `\`${oracleText}`;
    const open = code ? "`" : [...trimmed][0];
    let prev = " ";
    if (before) prev = before.type === "text" ? [...(before.text || " ")].at(-1) : before.type === "hardBreak" ? " " : "(";
    if (PUNCTUATION.test(open) && !isWhitespaceOrPunctuation(prev)) suspect = { ...suspect, prev };
  }
  if (!WHITESPACE.test(text.at(-1)) && [...markKeys(last)].every((item) => item === key || item.startsWith("code") || markKeys(after).has(item))) {
    const code = hasNewCode(last, after || { marks: [] });
    if (code) oracleText = `${oracleText}\``;
    const close = code ? "`" : [...trimmed].at(-1);
    let next = " ";
    if (after) next = after.type === "text" ? [...(after.text || " ")][0] : after.type === "hardBreak" ? " " : ")";
    if (PUNCTUATION.test(close) && !isWhitespaceOrPunctuation(next)) suspect = { ...suspect, next };
  }
  // CommonMark 규칙으로는 의심스러워도 실제 변환기(marked)가 한글 이웃 등을 서식으로 읽는 곳이 있다(**(긴급)**회의).
  // 의심스러울 때만 그 자리를 변환기로 읽어 보고, 서식으로 읽히지 않을 때만 태그로 쓴다.
  return suspect !== null && !reads(type, suspect.prev ?? " ", oracleText, suspect.next ?? " ");
};
const tagUnflankedEmphasis = (json, reads) => {
  if (!Array.isArray(json?.content)) return json;
  let changed = false;
  let content = json.content.map((child) => {
    const next = tagUnflankedEmphasis(child, reads);
    if (next !== child) changed = true;
    return next;
  });
  if (content.some((node) => node?.marks?.some((mark) => EMPHASIS_TAGS[mark.type]))) {
    const tagged = new Set();
    for (let i = 0; i < content.length; i += 1) {
      for (const mark of content[i].marks || []) {
        if (!EMPHASIS_TAGS[mark.type]) continue;
        const key = markKey(mark);
        // 이어 붙은 같은 서식(같은 속성)의 마지막 칸을 찾는다. 이 서식의 처음 칸에서만 본다.
        if (i > 0 && markKeys(content[i - 1]).has(key)) continue;
        let end = i + 1;
        while (end < content.length && markKeys(content[end]).has(key)) end += 1;
        if (emphasisUnreadable(content, i, end, key, mark.type, reads)) for (let at = i; at < end; at += 1) tagged.add(`${at}:${mark.type}`);
      }
    }
    if (tagged.size) {
      changed = true;
      content = content.map((node, at) => ({
        ...node,
        marks: (node.marks || []).map((mark) => (tagged.has(`${at}:${mark.type}`) ? { ...mark, attrs: { ...mark.attrs, html: true } } : mark)),
      }));
    }
  }
  return changed ? { ...json, content } : json;
};

const withoutTrailingEmptyParagraphs = (json) => {
  const content = json?.type === "doc" && Array.isArray(json.content) ? json.content : null;
  if (!content) return json;
  let end = content.length;
  while (end > 1 && content[end - 1]?.type === "paragraph" && !content[end - 1].content?.length) end -= 1;
  return end === content.length ? json : { ...json, content: content.slice(0, end) };
};

// 인라인 코드 앞뒤 빈칸을 잠시 맡길 글자 (유니코드 사용자 영역)
const HELD_SPACES = new Map([
  [" ", ""],
  ["\t", ""],
  [" ", ""],
]);

/**
 * 편집기와 같은 확장으로 만든 마크다운 변환기 (DOM 없이 동작). 교재용·일반용·홈페이지 블록용(directives, 위룸)을 따로 둔다.
 * 편집기(createEditorExtensions)와 같은 book·directives로 불러야 같은 문서가 같은 마크다운이 된다.
 */
export const getMarkdownManager = ({ book = false, directives = false } = {}) => {
  const key = book ? "book" : directives ? "site" : "plain";
  if (!sharedManagers.has(key)) {
    sharedManagers.set(key, new EditorMarkdownManager(baseExtensions({ book, directives: !book && directives }), { site: key === "site", loneTilde: key !== "plain", details: key === "book" }));
  }
  return sharedManagers.get(key);
};
