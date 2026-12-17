// 교재 HTML 실습 상자(:::div{.htmlPlay}) 안 코드 블록 묶음 (위룸·교재 편집기가 함께 쓴다)
//
// 교재 원고의 HTML 실습은 상자 안에 ```html 코드 블록 하나와 (대개) ```css 코드 블록 하나를 둔다 (원고 368벌 중 274벌이 html+css).
// 코드 블록마다 따로 미리보기를 그리면 CSS 블록이 HTML 결과에 적용되지 않으므로, html 코드 블록의 미리보기는
// 같은 상자 안 css 코드 블록 글을 함께 쓴다 (교재 읽기 화면의 HtmlPlay와 같다). 문서·마크다운에는 손대지 않는다.
import { findCodeLanguage } from "./codeLanguages";
import { parseDirectiveAttributes } from "./bookSyntax";

/** 노드가 HTML 실습 상자(:::div{.htmlPlay})인가 */
export const isHtmlPlayBox = (node) =>
  node?.type?.name === "directiveContainer" && String(parseDirectiveAttributes(node.attrs?.attrs || "").class || "").split(/\s+/).includes("htmlPlay");

/**
 * doc의 pos에 있는 코드 블록이 HTML 실습 상자의 직접 자식이면 그 상자 안 css 코드 블록들의 글(줄바꿈으로 이음), 아니면 "".
 */
export const htmlPlayCss = (doc, pos) => {
  if (typeof pos !== "number") return "";
  let parent;
  try {
    parent = doc.resolve(pos).parent;
  } catch {
    return "";
  }
  if (!isHtmlPlayBox(parent)) return "";
  const parts = [];
  parent.forEach((child) => {
    if (child.type.name === "codeBlock" && findCodeLanguage(child.attrs.language)?.id === "css") parts.push(child.textContent);
  });
  return parts.join("\n");
};
