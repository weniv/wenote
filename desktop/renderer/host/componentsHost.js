// 데스크톱 앱의 editor/components/host.js 대신 쓰는 파일 (vite.desktop.config.js가 바꿔 끼운다)
// 바꿀 것만 여기서 정하고 나머지(Mermaid, 다크 모드, 본문 서식)는 wenote 기본 host를 그대로 쓴다.
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeRaw from "rehype-raw";
import rehypeSanitize from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
import { toAssetUrl } from "../assetPaths";
import { notify } from "../toast";

export { codeFontClass, renderMermaidSvg, useEditorDarkMode } from "../../../editor/components/host.js";

/** 편집기 알림을 앱 알림으로 띄운다 */
export const useEditorNotify = () => notify;

// 정화한 뒤에 이미지 주소를 바꾼다 (정화 단계는 wenote-asset: 주소를 지운다)
const rewriteImageSources = () => (tree) => {
  const walk = (node) => {
    if (node.type === "element" && node.tagName === "img" && typeof node.properties?.src === "string") {
      node.properties.src = toAssetUrl(node.properties.src);
    }
    node.children?.forEach(walk);
  };
  walk(tree);
};

// HTML 원문 블록(<div align="center">, <details> 등)도 미리보기처럼 그린다. 스크립트·이벤트 속성은 정화 단계에서 지운다.
const previewProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype, { allowDangerousHtml: true })
  .use(rehypeRaw)
  .use(rehypeSanitize)
  .use(rewriteImageSources)
  .use(rehypeStringify);

/** 원문 블록을 공개 화면처럼 보여줄 HTML (정화된 문자열) */
export const renderRawPreview = (source) => {
  try {
    return String(previewProcessor.processSync(source || ""));
  } catch {
    return "";
  }
};

/** 앱은 ContentEditor의 uploadFile로 문서 옆 images/에 저장한다. 이 기본값은 쓰이지 않는다. */
export const uploadEditorImage = async () => null;
