// 빠르게 열기(Ctrl+Shift+P)와 노트 링크 고르기(슬래시 '페이지 링크', [[)의 찾기와 링크 주소
import { matchesKorean } from "../../editor/lib/hangulSearch";

// 마크다운 링크 주소에 그대로 쓰면 문법이 깨지는 글자만 인코딩한다 (subpages.cjs와 같은 규칙, 한글은 그대로)
const encodeHrefSegment = (segment) =>
  segment.replace(/[%\s()<>[\]#?]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);

/**
 * fromFile 문서에서 toFile로 가는 상대 주소. 드라이브(맨 앞 경로)가 다르면 null.
 * @param {string} fromFile 지금 문서 (절대 경로, \ 또는 /)
 * @param {string} toFile 고른 노트
 * @param {boolean} [caseInsensitive] Windows·Mac처럼 대소문자를 가리지 않는 파일 시스템
 */
export const noteHref = (fromFile, toFile, caseInsensitive = false) => {
  const split = (value) => String(value || "").split(/[\\/]+/).filter(Boolean);
  const from = split(fromFile).slice(0, -1);
  const to = split(toFile);
  const same = (a, b) => (caseInsensitive ? a.toLowerCase() === b.toLowerCase() : a === b);
  if (!from.length || !to.length || !same(from[0], to[0])) return null;
  let common = 0;
  while (common < from.length && common < to.length - 1 && same(from[common], to[common])) common += 1;
  return [...from.slice(common).map(() => ".."), ...to.slice(common)].map(encodeHrefSegment).join("/");
};

/** 파일 이름 (확장자 포함) */
export const nameOf = (rel) => rel.slice(rel.lastIndexOf("/") + 1);

/**
 * 찾는 말에 맞는 문서들. 빈칸으로 나눈 낱말이 모두 들어 있어야 하고(한글은 낱자·초성으로도),
 * 파일 이름에 맞는 것을 폴더 경로에만 맞는 것보다 앞에 둔다.
 * @param {{ path: string, rel: string }[]} files
 * @param {string} query
 */
export const filterDocuments = (files, query) => {
  const words = String(query || "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return files;
  const scored = [];
  for (const file of files) {
    if (!words.every((word) => matchesKorean(file.rel, word))) continue;
    const name = nameOf(file.rel);
    const inName = words.every((word) => matchesKorean(name, word));
    const starts = name.toLowerCase().startsWith(words[0].toLowerCase());
    scored.push({ file, score: (inName ? 2 : 0) + (starts ? 1 : 0) });
  }
  return scored.sort((a, b) => b.score - a.score || a.file.rel.length - b.file.rel.length).map((item) => item.file);
};
