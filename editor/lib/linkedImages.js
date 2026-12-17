// 링크 걸린 그림 (README 머리의 배지: [![CI](배지.svg)](주소))
//
// 편집기의 링크는 글자 서식이라 그림에 걸 수 없어, 전에는 이런 문단이 통째로 원문 블록이 되었다(README 첫 줄에 흔하다).
// 이제 그림과 링크를 함께 든 글자 사이 노드로 읽어 문단의 다른 글은 고칠 수 있다. 노드는 통째로 지우거나 옮기고,
// 주소·설명을 고칠 때는 마크다운 원문에서 고친다. 쓸 때는 같은 표기로 쓴다.
// 단순한 모양(설명에 [ ]가 없고 주소에 빈칸·괄호가 없음, 제목은 "…")만 읽는다. 그 밖은 지금처럼 원문 블록이다.
import { Node } from "@tiptap/core";
import { resolveAssetUrl } from "./host";

const PATTERN = /^\[!\[([^[\]\n]*)\]\(([^\s()<>"]+)(?: "([^"\n]*)")?\)\]\(([^\s()<>"]+)(?: "([^"\n]*)")?\)/;

/** 마크다운 표기 */
export const formatLinkedImage = ({ alt = "", src, title = null, href, linkTitle = null }) =>
  `[![${alt || ""}](${src}${title ? ` "${title}"` : ""})](${href}${linkTitle ? ` "${linkTitle}"` : ""})`;

/** 글 머리의 링크 걸린 그림을 읽는다. 다시 썼을 때 같은 표기일 때만. @returns {{ raw, attrs }|null} */
export const parseLinkedImage = (src) => {
  const match = PATTERN.exec(src);
  if (!match) return null;
  const attrs = { alt: match[1], src: match[2], title: match[3] ?? null, href: match[4], linkTitle: match[5] ?? null };
  return formatLinkedImage(attrs) === match[0] ? { raw: match[0], attrs } : null;
};

export const LinkedImage = Node.create({
  name: "linkedImage",
  group: "inline",
  inline: true,
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      src: { default: null },
      alt: { default: "" },
      title: { default: null },
      href: { default: null },
      linkTitle: { default: null },
    };
  },
  parseHTML() {
    return [
      {
        // 편집기 안에서 복사한 것만 이 노드로 읽는다 (웹 페이지의 <a><img></a>는 보통 그림·링크로 받는다)
        tag: "a[data-linked-image]",
        priority: 60,
        getAttrs: (el) => {
          const img = el.querySelector("img");
          if (!img) return false;
          return {
            src: img.getAttribute("data-src") || img.getAttribute("src"),
            alt: img.getAttribute("alt") || "",
            title: img.getAttribute("title"),
            href: el.getAttribute("data-href") || el.getAttribute("href"),
            linkTitle: el.getAttribute("data-link-title"),
          };
        },
      },
    ];
  },
  renderHTML({ node }) {
    const { src, alt, title, href, linkTitle } = node.attrs;
    return [
      "a",
      // href를 달면 편집 화면에서 누를 때 그 주소로 넘어간다 (글자 사이 노드는 편집되지 않는 요소라 링크가 살아 있다)
      { "data-linked-image": "", "data-href": href, "data-link-title": linkTitle, title: linkTitle || href, class: "linked-image" },
      ["img", { src: resolveAssetUrl(src), "data-src": src, alt, title }],
    ];
  },
  markdownTokenName: "linkedImage",
  markdownTokenizer: {
    name: "linkedImage",
    level: "inline",
    start: (src) => src.indexOf("[!["),
    tokenize: (src) => {
      const parsed = parseLinkedImage(src);
      return parsed ? { type: "linkedImage", raw: parsed.raw, attrs: parsed.attrs } : undefined;
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("linkedImage", token.attrs),
  renderMarkdown: (node) => formatLinkedImage(node.attrs),
});
