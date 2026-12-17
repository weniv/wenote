// "문서 모양 그대로" 편집 화면(iframe)에 넣을 HTML을 만든다.
// 원본에 <base>(문서 옆 파일을 읽는 주소)와 앱 글꼴을 덧붙인다. 덧붙인 요소는 <head>에만 있고
// 저장할 때는 <body>만 원본에 되돌려 넣으므로(htmlSplice.js) 파일에 남지 않는다.
import { PAGE_GAP_CSS } from "../page/pageGaps";
import { FIND_HIGHLIGHT_CSS } from "./frameSearch";

export const EDITOR_MARK = "data-wenote-editor";

// 쪽 윤곽(:root.paper-view)에서는 문서 바탕을 비워 종이 사이 간격이 보이게 한다
const EDITOR_CSS = `${PAGE_GAP_CSS}${FIND_HIGHLIGHT_CSS}
:root.paper-view, :root.paper-view body { background: transparent !important; }`;

/** @param {string} html @param {string} snippet @param {{ atEnd?: boolean }} [options] */
export const injectIntoHead = (html, snippet, { atEnd = false } = {}) => {
  if (atEnd && /<\/head\s*>/i.test(html)) return html.replace(/<\/head\s*>/i, `${snippet}</head>`);
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, (tag) => `${tag}${snippet}`);
  if (/<!doctype[^>]*>/i.test(html)) return html.replace(/<!doctype[^>]*>/i, (tag) => `${tag}${snippet}`);
  return snippet + html;
};

/**
 * 문서 맨 앞(첫 <!doctype> 바로 뒤)에 넣는다. <head> 태그 앞에 글이 있는 문서(템플릿 등)는 파서가 <head>를 무시해
 * <head> 안에 넣은 것이 <body>로 간다. 맨 앞의 <meta>는 파서가 늘 <head>에 둔다.
 */
const prependToDocument = (html, snippet) => {
  const match = /^\uFEFF?(?:\s|<!--[^]*?-->)*<!doctype[^>]*>/i.exec(html);
  return match ? html.slice(0, match[0].length) + snippet + html.slice(match[0].length) : snippet + html;
};

/**
 * @param {string} source 원본 HTML
 * @param {object} options
 * @param {string} [options.baseUrl] 문서 폴더 주소 (assetBaseUrl). 새 문서면 없다.
 * @param {string} [options.fontCss] 앱에 든 글꼴(@font-face). 문서가 인터넷 글꼴을 쓰는데 인터넷이 없을 때 대신 쓴다.
 * @param {string} [options.head] 문서 맨 앞(<head>)에 넣을 것
 */
export const buildPageShell = (source, { baseUrl, fontCss = "", head = "" } = {}) => {
  let html = source;
  if (baseUrl && !/<base\b/i.test(html)) html = prependToDocument(html, `<base ${EDITOR_MARK} href="${baseUrl}">`);
  // 웹판의 보안 정책 <meta> (assetPaths.js documentFrameHead). 문서의 그림·서식보다 앞에 둔다
  if (head) html = prependToDocument(html, head);
  // 문서의 글꼴 선언보다 뒤에 둔다
  return injectIntoHead(html, `<style ${EDITOR_MARK}>${fontCss}${EDITOR_CSS}</style>`, { atEnd: true });
};
