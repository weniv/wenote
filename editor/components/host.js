"use client";

// 편집기 본체(lib·components)가 쓰는 프로젝트별 기능 — 화면 쪽
//
// 이 파일과 lib/host.js는 편집기를 가져다 쓰는 프로젝트마다 자기 것으로 고쳐 쓰는 파일이다.
// wenote에 있는 것은 따로 서버 없이 동작하는 기본값이고, 복사 스크립트는 프로젝트의 host.js를 덮어쓰지 않는다.
// 본체는 프로젝트의 다른 모듈을 직접 부르지 않고 이 두 파일만 부른다.
import { useCallback } from "react";
import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import remarkRehype from "remark-rehype";
import rehypeSanitize from "rehype-sanitize";
import rehypeStringify from "rehype-stringify";
export { renderMermaidSvg } from "../lib/mermaid";
// 본문 서식: 미리보기 라이브러리의 기본 서식(.wmde-markdown) 위에 wenote 본문 서식을 얹는다
import "@uiw/react-markdown-preview/markdown.css";
import "../styles/MDRenderer.scss";
import "../styles/theme.css";

/** 알림을 띄우는 함수를 돌려준다: notify(message, "success" | "error" | "info"). 기본은 콘솔에 남긴다. */
export const useEditorNotify = () =>
  useCallback((message, type = "info") => (type === "error" ? console.error : console.info)(`[wenote] ${message}`), []);

/** 편집 화면을 어두운 모드로 그릴지. 기본 테마는 밝은 화면만 있다. */
export const useEditorDarkMode = () => false;

/** 교재 모드(uploadDomain="book") 코드 블록에 붙일 글꼴 클래스 */
export const codeFontClass = "";

const previewProcessor = unified()
  .use(remarkParse)
  .use(remarkGfm)
  .use(remarkRehype)
  .use(rehypeSanitize)
  .use(rehypeStringify);

/** 원문 블록을 공개 화면처럼 보여줄 HTML (정화된 문자열) */
export const renderRawPreview = (source) => {
  try {
    return String(previewProcessor.processSync(source || ""));
  } catch {
    return "";
  }
};

/**
 * 이미지 업로드. 마크다운에 넣을 이미지 주소를 돌려준다(null이면 넣지 않는다).
 * 기본값은 브라우저 안에서만 보이는 임시 주소(blob:)다. 실제 프로젝트에서는 서버에 올리고 그 주소를 돌려준다.
 * @param {File} file
 * @param {string} domain ContentEditor의 uploadDomain
 */
export const uploadEditorImage = async (file) => URL.createObjectURL(file);
