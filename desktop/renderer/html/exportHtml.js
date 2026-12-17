// 마크다운 → 파일 하나로 된 HTML (HTML·PDF 내보내기)
//
// 서식은 <style>로 넣고, 이미지는 메인 프로세스가 data: 주소로 넣어 파일 하나로 완결된다.
// 본문 서식은 편집 화면과 같고, 용지는 편집 용지(F7) 설정을 따른다. 표·코드·인용·그림은 쪽 중간에서 끊기지 않게 한다.
// <meta name="generator" content="wenote">가 있어 wenote로 다시 열면 블록 편집기로 열린다.
import { unified } from "unified";
import { toHtml } from "hast-util-to-html";
import rehypeRaw from "rehype-raw";
import remarkDirective from "remark-directive";
import remarkFrontmatter from "remark-frontmatter";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { WENOTE_GENERATOR } from "./htmlBlocks";
import { MEMO_EXPORT_CSS, applyMemos } from "./exportMemos";
import { rehypeTableWidths } from "../../../editor/lib/tableWidths.js";
import { rehypeImageCaptions } from "../../../editor/lib/imageSize.js";
import { headingSlugs } from "../../../editor/lib/headingSlug.js";
import { remarkFrontmatterProperties } from "../../../editor/lib/frontmatter.js";
import { rehypeChartBlocks } from "./chartBlocks";
import { DEFAULT_PAGE_SETUP, pageGeometry, toPageCss } from "../page/pageSetup";

/**
 * 내보낸 HTML의 바탕 서식. 본문 서식은 편집 화면과 같은 서식(options.styles)을 쓰고, 여기서는 용지·쪽 나눔만 정한다.
 * 본문 폭을 용지 본문 폭과 같게 해서 화면(쪽 윤곽)·HTML·PDF의 줄바꿈이 같게 한다.
 */
export const exportCss = (pageSetup) => {
  const { contentWidth } = pageGeometry(pageSetup);
  return `
${toPageCss(pageSetup)}
html { font-size: 62.5%; background: #fff; -webkit-text-size-adjust: 100%; }
body { margin: 0; }
.mdRenderer { box-sizing: content-box; max-width: ${Math.round(contentWidth * 10) / 10}mm; margin: 0 auto; padding: 48px 24px; }
.wmde-markdown { font-family: "Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", "Noto Sans KR", sans-serif; }
figure.mermaid { margin: 0 0 1.6rem; text-align: center; }
figure.mermaid > svg { display: block; max-width: 100%; height: auto; margin-inline: auto; }
.callout, .box { margin: 0 0 1.6rem; padding: 1.2rem 1.6rem; border: 1px solid #d9dbe0; border-radius: 0.6rem; background: #f7f8fa; }
/* 종이에는 가로 스크롤이 없으니 표를 본문 폭에 맞춘다 */
.wmde-markdown table { display: table !important; width: 100% !important; }
.wmde-markdown th, .wmde-markdown td { min-width: 0 !important; }
h1, h2, h3, h4, h5, h6 { break-after: avoid; page-break-after: avoid; }
table, pre, blockquote, figure, img, .callout, .box { break-inside: avoid; page-break-inside: avoid; }
@media print {
  .mdRenderer { max-width: none; padding: 0; }
}
`.trim();
};

const escapeHtml = (value) => value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);

// 위니북스 문법(:::div{.callout} 등)을 HTML 요소로 바꾼다. 교재 모드에서만 켠다 ("16:9"를 지시문으로 읽지 않도록).
const BLOCK_DIRECTIVES = new Set(["div", "section", "aside", "details", "summary", "figure"]);
const directivesToHtml = (markdown) => () => (tree) => {
  const walk = (node, parent) => {
    if (node.type === "textDirective") {
      // 글 안의 :이름 은 글자로 되돌린다
      const { start, end } = node.position;
      parent.children.splice(parent.children.indexOf(node), 1, { type: "text", value: markdown.slice(start.offset, end.offset) });
      return;
    }
    if (node.type === "containerDirective" || node.type === "leafDirective") {
      const { class: className, ...attributes } = node.attributes || {};
      node.data = {
        hName: BLOCK_DIRECTIVES.has(node.name) ? node.name : node.type === "leafDirective" ? "p" : "div",
        hProperties: { ...attributes, ...(className ? { className: className.split(/\s+/) } : {}) },
      };
    }
    [...(node.children || [])].forEach((child) => walk(child, node));
  };
  walk(tree, null);
};

const textOf = (node) => (node.type === "text" ? node.value : (node.children || []).map(textOf).join(""));

const HEADING_TAGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
/** 문서 순서의 제목에 주소 이름(id)을 단다. 이미 id가 있는 제목은 그대로 둔다. */
export const addHeadingIds = (tree) => {
  const headings = [];
  const visit = (node) => {
    if (node.type === "element" && HEADING_TAGS.has(node.tagName)) headings.push(node);
    else (node.children || []).forEach(visit);
  };
  visit(tree);
  const slugs = headingSlugs(headings.map(textOf));
  headings.forEach((node, index) => {
    node.properties ||= {};
    if (!node.properties.id && slugs[index]) node.properties.id = slugs[index];
  });
};

/**
 * @param {string} markdown
 * @param {object} options
 * @param {string} options.fallbackTitle 첫 제목(# )이 없을 때 쓰는 제목
 * @param {boolean} [options.book] 위니북스 문법을 읽을지
 * @param {(source: string) => Promise<string>} [options.renderMermaid] Mermaid 코드를 SVG로 그리는 함수
 * @param {string} [options.styles] 편집 화면과 같은 본문 서식 CSS (테마 변수·미리보기·MDRenderer)
 * @param {object} [options.pageSetup] 편집 용지
 */
export const markdownToStandaloneHtml = async (
  markdown,
  { fallbackTitle, book = false, renderMermaid, styles = "", pageSetup = DEFAULT_PAGE_SETUP, includeMemos = false }
) => {
  // 문서 머리 정보(frontmatter)는 편집 화면과 같은 속성 목록으로 넣는다 (쪽 윤곽의 쪽 나눔이 PDF와 같게)
  let processor = unified().use(remarkParse).use(remarkGfm).use(remarkFrontmatter, ["yaml"]).use(remarkFrontmatterProperties);
  if (book) processor = processor.use(remarkDirective).use(directivesToHtml(markdown));
  processor = processor.use(remarkRehype, { allowDangerousHtml: true }).use(rehypeRaw);
  const tree = await processor.run(processor.parse(markdown));
  // 표 윗줄의 칸 너비 메모(<!-- wenote:table 20,50,30 -->)를 편집 화면과 같은 표 너비·칸 너비로 바꾼다
  rehypeTableWidths({ important: true })(tree);
  // 제목 있는 홀로 선 그림은 편집 화면처럼 캡션(figure·figcaption)으로
  rehypeImageCaptions()(tree);
  // 제목에 주소 이름(id)을 단다: 목차·[개요](#개요) 링크가 내보낸 HTML·PDF에서도 그 제목으로 간다 (편집 화면·GitHub과 같은 규칙). 메모 목록 제목보다 먼저 단다.
  addHeadingIds(tree);
  // 메모는 고른 대로 빼거나, 번호와 문서 끝 목록으로 함께 넣는다 (exportMemos.js)
  applyMemos(tree, { includeMemos });

  // ```chart 코드 블록(블록 안에 자료를 적은 것)은 그래프(SVG)로 바꾼다.
  rehypeChartBlocks()(tree);

  // ```mermaid 코드 블록은 그림(SVG)으로 바꾼다. 그리지 못하면 코드로 둔다.
  const replacements = [];
  const visit = (node) => {
    (node.children || []).forEach((child, index) => {
      const code = child.type === "element" && child.tagName === "pre" ? child.children.find((item) => item.tagName === "code") : null;
      if (code && (code.properties.className || []).includes("language-mermaid")) replacements.push({ parent: node, index, source: textOf(code) });
      else visit(child);
    });
  };
  if (renderMermaid) visit(tree);
  for (const { parent, index, source } of replacements) {
    try {
      const svg = await renderMermaid(source.trim());
      parent.children[index] = { type: "raw", value: `<figure class="mermaid">${svg.replace(/\n\s*\n/g, "\n")}</figure>` };
    } catch {
      // 문법 오류면 코드 블록 그대로 둔다
    }
  }

  const heading = tree.children.find((node) => node.type === "element" && node.tagName === "h1");
  const title = (heading && textOf(heading).trim()) || fallbackTitle;
  const body = toHtml(tree, { allowDangerousHtml: true });
  return `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="generator" content="${WENOTE_GENERATOR}">
<title>${escapeHtml(title)}</title>
<style>
${styles}
${exportCss(pageSetup)}
${includeMemos ? MEMO_EXPORT_CSS : ""}
</style>
</head>
<body class="wenote-theme">
<div class="mdRenderer paper-print" data-color-mode="light">
<div class="wmde-markdown wmde-markdown-color">
${body.trim()}
</div>
</div>
</body>
</html>
`;
};
