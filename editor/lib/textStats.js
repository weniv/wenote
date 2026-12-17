// 글자 수 (상태 표시줄). 한글의 "글자 수"처럼 화면에 보이는 글자만 센다:
// 마크다운 기호(**, #, - 등)와 줄바꿈은 세지 않고, 띄어쓰기는 센다. 공백 제외 글자 수도 함께 낸다.
import { parseMdast } from "./markdownBlocks";

/** 글의 글자 수 { chars: 공백 포함(줄바꿈 제외), noSpace: 공백 제외 }. 이모지 같은 글자도 한 자로 센다. */
export const countText = (text) => {
  const withoutBreaks = String(text || "").replace(/\r?\n/g, "");
  return { chars: [...withoutBreaks].length, noSpace: [...withoutBreaks.replace(/\s/g, "")].length };
};

// 글자를 담는 마크다운 노드
const TEXT_NODES = new Set(["text", "inlineCode", "code"]);

/** 마크다운에서 보이는 글자 (기호와 HTML 태그·메모 보관함은 뺀다). 줄바꿈은 세지 않으므로 블록 사이는 그냥 잇는다. */
export const markdownText = (markdown) => {
  const parts = [];
  const walk = (node) => {
    if (TEXT_NODES.has(node.type)) parts.push(node.value);
    else (node.children || []).forEach(walk);
  };
  walk(parseMdast(markdown || ""));
  return parts.join("\n");
};

/** 편집기 문서에서 보이는 글자 (블록 사이는 줄바꿈) */
export const docText = (doc) => doc.textBetween(0, doc.content.size, "\n", "");
