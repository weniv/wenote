// 마크다운 원문 입력란(textarea)의 찾기·바꾸기. 편집 화면의 search.js와 같은 명령을 낸다 (FindBar가 부른다).
// 입력란은 포커스가 없으면 고른 자리가 보이지 않으므로 찾은 자리를 입력란 뒤에 칠한다(onMatches → ContentEditor).
// 입력란이 글 길이만큼 늘어나므로 화면(창)을 굴려 보여 준다.
// 바꾸기는 브라우저 편집 명령(insertText)으로 해서 입력란의 실행 취소로 돌아간다.
// 정규식 찾기(regex)는 편집 화면과 같은 식을 쓴다 (lib/search.js).
import { regexMatches, regexReplacement, searchPattern } from "../lib/search";

const MIRROR_STYLES = [
  "boxSizing",
  "width",
  "paddingTop",
  "paddingRight",
  "paddingBottom",
  "paddingLeft",
  "borderTopWidth",
  "borderRightWidth",
  "borderBottomWidth",
  "borderLeftWidth",
  "fontFamily",
  "fontSize",
  "fontWeight",
  "lineHeight",
  "letterSpacing",
  "tabSize",
  "wordBreak",
  "overflowWrap",
];

/** 입력란 안에서 offset 글자가 있는 줄의 위쪽 (입력란 위쪽 기준 px). 같은 서식의 보이지 않는 복사본으로 잰다. */
const offsetTopOf = (area, offset) => {
  const style = window.getComputedStyle(area);
  const mirror = document.createElement("div");
  MIRROR_STYLES.forEach((name) => {
    mirror.style[name] = style[name];
  });
  Object.assign(mirror.style, { position: "absolute", top: "0", left: "-9999px", visibility: "hidden", whiteSpace: "pre-wrap" });
  mirror.textContent = area.value.slice(0, offset);
  const marker = document.createElement("span");
  marker.textContent = "​";
  mirror.appendChild(marker);
  document.body.appendChild(mirror);
  const top = marker.offsetTop;
  mirror.remove();
  return top;
};

const scrollToOffset = (area, offset) => {
  const top = offsetTopOf(area, offset);
  if (area.scrollHeight > area.clientHeight + 1) {
    // 입력란 안에서 굴러가는 경우
    area.scrollTop = Math.max(0, top - area.clientHeight / 3);
    return;
  }
  const y = area.getBoundingClientRect().top + top;
  if (y < window.innerHeight * 0.2 || y > window.innerHeight * 0.8) window.scrollBy(0, y - window.innerHeight / 3);
};

const findAll = (text, query, caseSensitive, regex = false, wholeWord = false) => {
  const matches = [];
  if (!query) return matches;
  if (regex || wholeWord) return regexMatches(text, searchPattern(query, { caseSensitive, regex, wholeWord }));
  const lower = caseSensitive ? text : text.toLocaleLowerCase();
  // 소문자로 바꾸면 길이가 달라지는 글자가 있으면 자리를 맞출 수 없으니 대소문자를 가려 찾는다
  const [haystack, needle] = lower.length === text.length ? [lower, caseSensitive ? query : query.toLocaleLowerCase()] : [text, query];
  for (let index = haystack.indexOf(needle); index >= 0; index = haystack.indexOf(needle, index + needle.length)) {
    matches.push({ from: index, to: index + needle.length });
  }
  return matches;
};

/**
 * @param {{ getArea: () => HTMLTextAreaElement|null, getText: () => string, setText: (text: string) => void, onMatches?: Function }} options
 *   setText: 입력란이 없을 때(시험 등) 바꾼 원문을 반영한다. 입력란이 있으면 편집 명령으로 바꿔 입력란의 onChange가 반영한다.
 *   onMatches(matches, index): 찾은 자리가 바뀌면 부른다 (입력란 뒤에 칠하기, 찾기 막대의 개수)
 */
export const createTextareaSearch = ({ getArea, getText, setText, onMatches = () => {} }) => {
  let query = "";
  let caseSensitive = false;
  let regex = false;
  let wholeWord = false;
  // 찾은 자리의 바꿀 글 (정규식이면 $1 등을 채운다)
  const replacementOf = (text, match, replacement) =>
    regex ? regexReplacement(text, searchPattern(query, { caseSensitive, wholeWord }), replacement, match.from, match.to) : replacement;
  let matches = [];
  let index = -1;

  const status = () => {
    onMatches(matches, index);
    const result = { count: matches.length, index };
    if (regex && query && !searchPattern(query, { caseSensitive, wholeWord })) result.invalid = true;
    return result;
  };
  const nearest = (offset) => {
    if (!matches.length) return -1;
    const next = matches.findIndex((match) => match.from >= offset);
    return next < 0 ? 0 : next;
  };
  const show = () => {
    const area = getArea();
    const match = matches[index];
    if (!area || !match) return;
    area.setSelectionRange(match.from, match.to);
    scrollToOffset(area, match.from);
  };
  const moveTo = (next) => {
    index = matches.length ? (next + matches.length) % matches.length : -1;
    show();
    return status();
  };
  /** 지금 글에서 다시 찾는다. 지금 자리는 가까운 것으로 옮기고, 입력란의 선택·화면은 그대로 둔다 */
  const recompute = () => {
    const anchor = matches[index]?.from ?? 0;
    matches = findAll(getText(), query, caseSensitive, regex, wholeWord);
    index = nearest(anchor);
  };

  /** from~to를 replacement로 바꾼다. 입력란이 있으면 편집 명령으로 바꿔 실행 취소가 되게 한다 */
  const replaceText = (from, to, replacement) => {
    const area = getArea();
    const text = getText();
    if (area && typeof document !== "undefined" && document.execCommand) {
      area.focus({ preventScroll: true });
      area.setSelectionRange(from, to);
      const done = replacement ? document.execCommand("insertText", false, replacement) : document.execCommand("delete");
      if (done) return;
    }
    setText(text.slice(0, from) + replacement + text.slice(to));
  };

  return {
    supportsRegex: true,
    supportsWholeWord: true,
    setQuery: (nextQuery, options = {}) => {
      const anchor = matches[index]?.from ?? getArea()?.selectionStart ?? 0;
      query = nextQuery;
      caseSensitive = !!options.caseSensitive;
      regex = !!options.regex;
      wholeWord = !!options.wholeWord;
      matches = findAll(getText(), query, caseSensitive, regex, wholeWord);
      return moveTo(nearest(anchor));
    },
    next: () => {
      recompute();
      return moveTo(index + 1);
    },
    previous: () => {
      recompute();
      return moveTo(index - 1);
    },
    /** 입력란 글이 바뀌었다 (사용자가 고침, 다시 불러옴). 칠한 자리와 개수만 다시 맞춘다 */
    refresh: () => {
      if (!query) return status();
      recompute();
      return status();
    },
    replace: (replacement) => {
      // 막대를 연 뒤 글이 바뀌었을 수 있으니 지금 글에서 다시 찾은 자리를 바꾼다
      recompute();
      const match = matches[index];
      if (!match) return status();
      const text = replacementOf(getText(), match, replacement);
      replaceText(match.from, match.to, text);
      matches = findAll(getText(), query, caseSensitive, regex, wholeWord);
      index = nearest(match.from + text.length);
      show();
      return status();
    },
    replaceAll: (replacement) => {
      recompute();
      if (!matches.length) return 0;
      const text = getText();
      let next = "";
      let last = 0;
      matches.forEach((match) => {
        next += text.slice(last, match.from) + replacementOf(text, match, replacement);
        last = match.to;
      });
      next += text.slice(last);
      const count = matches.length;
      // 한 번의 편집으로 바꿔 실행 취소 한 번으로 돌아가게 한다
      replaceText(0, text.length, next);
      matches = findAll(getText(), query, caseSensitive, regex, wholeWord);
      index = matches.length ? 0 : -1;
      status();
      return count;
    },
    clear: () => {
      query = "";
      matches = [];
      index = -1;
      onMatches(matches, index);
    },
  };
};
