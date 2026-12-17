// 찾기·바꾸기 (Ctrl+F, Ctrl+H)
//
// 문단·제목·코드 같은 글 블록 안에서 찾는다. 글자 서식(굵게·링크)이 바뀌는 자리를 넘어서도 찾고,
// 그림·줄바꿈처럼 글자가 아닌 것은 넘지 않는다.
// 원문 블록(마크다운 그대로 보존한 부분)은 그 원문에서 찾는다. 찾은 것은 { from, to: 블록 자리, raw: { start, end }: 원문 안 자리 }이고,
// 블록 전체를 테두리로 칠하고 블록을 고른다. 바꾸기는 원문 글자를 바꾼다.
// 찾은 자리는 화면 장식(decoration)으로 칠하므로 문서에는 들어가지 않는다. findMatches는 DOM 없이 동작한다 (tests/search.test.mjs).
import { Extension } from "@tiptap/core";
import { NodeSelection, Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export const searchKey = new PluginKey("wenoteSearch");

// 글 블록 안에서 글자가 아닌 것(그림, 줄바꿈)의 자리. 찾는 말이 이 자리를 넘지 못하게 한다.
const BREAK = "￼";

// 단어 단위 찾기의 경계: 앞뒤가 글자(한글·영문 등)·숫자·_가 아니어야 한다. "코드"는 "코드를"·"소스코드"에 맞지 않는다.
const WORD_BEFORE = "(?<![\\p{L}\\p{N}_])";
const WORD_AFTER = "(?![\\p{L}\\p{N}_])";
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * 정규식으로 찾을 때의 식. 잘못된 식이면 null (찾기 막대에 "식이 잘못됐어요"를 보인다)
 * @param {string} query
 * @param {{ caseSensitive?: boolean, regex?: boolean, wholeWord?: boolean }} [options]
 *   regex: false면 찾는 말을 글자 그대로 본다 (단어 단위 찾기만 켠 때). wholeWord: 앞뒤가 단어 경계일 때만 맞는다
 */
export const searchPattern = (query, { caseSensitive = false, regex = true, wholeWord = false } = {}) => {
  if (!query) return null;
  try {
    const body = regex ? query : escapeRegExp(query);
    if (!wholeWord) return new RegExp(body, caseSensitive ? "g" : "gi");
    return new RegExp(`${WORD_BEFORE}(?:${body})${WORD_AFTER}`, caseSensitive ? "gu" : "giu");
  } catch {
    return null;
  }
};

/** 글 안에서 정규식에 맞는 자리들 [{ from, to }]. 빈 일치(^, \b 등)는 건너뛴다 */
export const regexMatches = (text, pattern) => {
  const results = [];
  if (!pattern) return results;
  pattern.lastIndex = 0;
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    if (!match[0].length) {
      // 빈 일치는 한 글자 넘긴다. u 플래그(단어 단위)에서는 서러게이트 쌍(이모지) 가운데로 넘기면
      // 엔진이 쌍 앞으로 되돌려 같은 자리에서 또 맞아 끝없이 돈다. 그래서 쌍이면 두 칸 넘긴다.
      const code = text.codePointAt(match.index);
      pattern.lastIndex = match.index + (pattern.unicode && code > 0xffff ? 2 : 1);
      continue;
    }
    results.push({ from: match.index, to: match.index + match[0].length });
  }
  return results;
};

/**
 * 정규식으로 찾은 자리(text의 [start, end))를 바꿀 말로 바꾼 글. $1·$&처럼 찾은 부분을 쓸 수 있다.
 * 찾은 조각만 떼어 다시 맞추면 앞뒤를 보는 식(\d+(?=원), (?<=price )\d+)이 맞지 않아 아무것도 바뀌지 않았다.
 * 그래서 앞뒤 글이 있는 text 전체에서 같은 자리부터(sticky) 다시 맞춘다. start·end를 주지 않으면 text 전체가 찾은 글이다.
 */
export const regexReplacement = (text, pattern, replacement, start = 0, end = text.length) => {
  if (!pattern) return replacement;
  const flags = pattern.flags.replace(/[gy]/g, "");
  const sticky = new RegExp(pattern.source, `${flags}y`);
  sticky.lastIndex = start;
  const match = sticky.exec(text);
  if (!match || match[0].length !== end - start) return text.slice(start, end).replace(new RegExp(pattern.source, flags), replacement);
  // 같은 자리 하나만 바꾼다 (g가 없는 sticky 식의 replace는 lastIndex 자리에서 한 번만 맞춘다)
  const again = new RegExp(pattern.source, `${flags}y`);
  again.lastIndex = start;
  const replaced = text.replace(again, replacement);
  return replaced.slice(start, replaced.length - (text.length - end));
};

/**
 * 문서에서 찾는 말이 있는 자리들
 * @param {import("@tiptap/pm/model").Node} doc
 * @param {string} query
 * @param {{ caseSensitive?: boolean, regex?: boolean, wholeWord?: boolean }} [options] regex: 찾는 말을 정규식으로 본다, wholeWord: 단어 단위
 * @returns {{ from: number, to: number, raw?: { start: number, end: number } }[]}
 */
export const findMatches = (doc, query, { caseSensitive = false, regex = false, wholeWord = false } = {}) => {
  const results = [];
  if (!query) return results;
  const pattern = regex || wholeWord ? searchPattern(query, { caseSensitive, regex, wholeWord }) : null;
  if ((regex || wholeWord) && !pattern) return results;
  const needle = caseSensitive ? query : query.toLocaleLowerCase();
  // 글 안에서 찾은 자리들 (글자 단위 [시작, 끝))
  const locate = (text) => {
    if (pattern) return regexMatches(text, pattern);
    const haystack = caseSensitive ? text : text.toLocaleLowerCase();
    // 소문자로 바꾸면 길이가 달라지는 글자가 있으면 자리를 맞출 수 없으니 대소문자를 가려 찾는다
    const source = haystack.length === text.length ? haystack : text;
    const target = haystack.length === text.length ? needle : query;
    const found = [];
    for (let index = source.indexOf(target); index >= 0; index = source.indexOf(target, index + target.length)) {
      found.push({ from: index, to: index + target.length });
    }
    return found;
  };
  doc.descendants((node, pos) => {
    if (node.type.name === "rawMarkdown") {
      locate(String(node.attrs.source || "")).forEach(({ from, to }) =>
        results.push({ from: pos, to: pos + node.nodeSize, raw: { start: from, end: to } })
      );
      return false;
    }
    if (!node.isTextblock) return true;
    let text = "";
    const positions = [];
    node.forEach((child, offset) => {
      if (child.isText) {
        for (let i = 0; i < child.text.length; i += 1) positions.push(pos + 1 + offset + i);
        text += child.text;
      } else {
        positions.push(-1);
        text += BREAK;
      }
    });
    const add = (index, length) => {
      const span = positions.slice(index, index + length);
      if (span.includes(-1)) return;
      results.push({ from: span[0], to: span[span.length - 1] + 1 });
    };
    // 정규식은 줄바꿈·글 속 그림(BREAK) 사이 조각마다 찾는다. 통째로 찾으면 ".+"처럼 넓은 식이 BREAK를 걸쳐 맞고,
    // 걸친 일치는 버려져 그런 문단에서는 하나도 찾지 못했다.
    const segments = pattern ? text.split(BREAK) : [text];
    let offset = 0;
    segments.forEach((segment) => {
      locate(segment).forEach(({ from, to }) => add(offset + from, to - from));
      offset += segment.length + 1;
    });
    return false;
  });
  return results;
};

/**
 * 글 블록 안 pos 자리를 둘러싼 글 조각 { text, start }: findMatches가 정규식으로 찾을 때 본 조각(BREAK 사이)과 그 안의 pos 위치.
 * 바꾸기에서 앞뒤를 보는 식을 같은 글로 다시 맞출 때 쓴다.
 */
const segmentAt = (doc, pos) => {
  const $pos = doc.resolve(pos);
  const block = $pos.parent;
  const blockStart = $pos.start();
  let text = "";
  let at = -1;
  block.forEach((child, offset) => {
    if (blockStart + offset <= pos && pos < blockStart + offset + child.nodeSize && child.isText) at = text.length + (pos - blockStart - offset);
    text += child.isText ? child.text : BREAK;
  });
  if (at < 0) return null;
  const segmentStart = text.lastIndexOf(BREAK, at - 1) + 1;
  const segmentEnd = text.indexOf(BREAK, at);
  return { text: text.slice(segmentStart, segmentEnd < 0 ? text.length : segmentEnd), start: at - segmentStart };
};

const emptyState = { query: "", caseSensitive: false, regex: false, wholeWord: false, matches: [], index: -1, decorations: DecorationSet.empty };

const decorate = (doc, matches, index) => {
  const decorations = [];
  // 원문 블록은 찾은 수와 상관없이 블록 하나에 테두리 하나 (지금 자리가 그 안이면 진하게)
  const rawBlocks = new Map();
  matches.forEach((match, i) => {
    if (match.raw) {
      const block = rawBlocks.get(match.from) || { to: match.to, current: false };
      block.current ||= i === index;
      rawBlocks.set(match.from, block);
    } else {
      decorations.push(Decoration.inline(match.from, match.to, { class: i === index ? "search-match search-match-current" : "search-match" }));
    }
  });
  rawBlocks.forEach(({ to, current }, from) => {
    decorations.push(Decoration.node(from, to, { class: current ? "search-raw-match search-raw-match-current" : "search-raw-match" }));
  });
  return DecorationSet.create(doc, decorations);
};

/** 지금 자리(selection) 뒤에서 처음 찾은 것 */
const nearestIndex = (matches, pos) => {
  if (!matches.length) return -1;
  const next = matches.findIndex((match) => match.from >= pos);
  return next < 0 ? 0 : next;
};

const build = (doc, query, caseSensitive, regex, index, wholeWord = false) => {
  const matches = findMatches(doc, query, { caseSensitive, regex, wholeWord });
  const safeIndex = matches.length ? Math.min(Math.max(index, 0), matches.length - 1) : -1;
  return { query, caseSensitive, regex, wholeWord, matches, index: safeIndex, decorations: decorate(doc, matches, safeIndex) };
};

const searchPlugin = () =>
  new Plugin({
    key: searchKey,
    state: {
      init: () => emptyState,
      apply: (tr, value, _oldState, newState) => {
        const meta = tr.getMeta(searchKey);
        if (meta) {
          const query = meta.query ?? value.query;
          const caseSensitive = meta.caseSensitive ?? value.caseSensitive;
          const regex = meta.regex ?? value.regex;
          const wholeWord = meta.wholeWord ?? value.wholeWord;
          if (!query) return emptyState;
          const index = meta.index ?? nearestIndex(findMatches(newState.doc, query, { caseSensitive, regex, wholeWord }), newState.selection.from);
          return build(newState.doc, query, caseSensitive, regex, index, wholeWord);
        }
        if (!value.query || !tr.docChanged) return value;
        // 글을 고치면 다시 찾는다. 지금 위치는 고친 자리를 따라 옮긴다.
        const current = value.matches[value.index];
        const mapped = current ? tr.mapping.map(current.from) : newState.selection.from;
        const options = { caseSensitive: value.caseSensitive, regex: value.regex, wholeWord: value.wholeWord };
        const matches = findMatches(newState.doc, value.query, options);
        return build(newState.doc, value.query, value.caseSensitive, value.regex, nearestIndex(matches, mapped), value.wholeWord);
      },
    },
    props: { decorations: (state) => searchKey.getState(state)?.decorations },
  });

/**
 * pos 자리가 화면 위쪽 3분의 1쯤에 오도록 굴린다. 붙어 다니는 도구 막대·찾기 막대에 가리지 않게 한다.
 * (편집기에 포커스가 없으면 ProseMirror의 scrollIntoView가 굴리지 않는다)
 */
const scrollToPos = (view, pos) => {
  let coords;
  try {
    coords = view.coordsAtPos(pos);
  } catch {
    return;
  }
  let scroller = view.dom.parentElement;
  while (scroller && scroller !== document.body && scroller !== document.documentElement) {
    const { overflowY } = window.getComputedStyle(scroller);
    if (/(auto|scroll)/.test(overflowY) && scroller.scrollHeight > scroller.clientHeight) break;
    scroller = scroller.parentElement;
  }
  const inWindow = !scroller || scroller === document.body || scroller === document.documentElement;
  const rect = inWindow ? { top: 0, bottom: window.innerHeight, height: window.innerHeight } : scroller.getBoundingClientRect();
  const visibleTop = rect.top + rect.height * 0.3;
  const visibleBottom = rect.bottom - rect.height * 0.1;
  if (coords.top >= visibleTop && coords.bottom <= visibleBottom) return;
  const delta = coords.top - (rect.top + rect.height / 3);
  if (inWindow) window.scrollBy(0, delta);
  else scroller.scrollTop += delta;
};

/** 찾은 것 가운데 index번째로 옮기고 화면에 보이게 한다. 포커스는 찾기 입력란에 그대로 둔다. */
const reveal = (view, index) => {
  const { matches } = searchKey.getState(view.state);
  if (!matches.length) return;
  const target = (index + matches.length) % matches.length;
  const match = matches[target];
  // 원문 블록 안에서 찾은 것은 블록을 고른다
  const selection = match.raw
    ? NodeSelection.create(view.state.doc, match.from)
    : TextSelection.create(view.state.doc, match.from, match.to);
  const tr = view.state.tr.setMeta(searchKey, { index: target }).setSelection(selection);
  view.dispatch(tr.setMeta("addToHistory", false));
  scrollToPos(view, match.from);
};

/** 찾은 글 (원문 블록이면 원문에서 잘라 낸다) */
const matchedText = (doc, match) =>
  match.raw ? String(doc.nodeAt(match.from)?.attrs.source || "").slice(match.raw.start, match.raw.end) : doc.textBetween(match.from, match.to);

/** 찾은 자리를 바꿀 글. 정규식 찾기면 $1 같은 찾은 부분을 채운다 (앞뒤 글과 함께 다시 맞춰 앞뒤를 보는 식도 바뀐다) */
const replacementFor = (editorState, state, match, replacement) => {
  if (!state.regex) return replacement;
  const pattern = searchPattern(state.query, { caseSensitive: state.caseSensitive, wholeWord: state.wholeWord });
  const { doc } = editorState;
  if (match.raw) return regexReplacement(String(doc.nodeAt(match.from)?.attrs.source || ""), pattern, replacement, match.raw.start, match.raw.end);
  const segment = segmentAt(doc, match.from);
  if (!segment) return regexReplacement(matchedText(doc, match), pattern, replacement);
  return regexReplacement(segment.text, pattern, replacement, segment.start, segment.start + (match.to - match.from));
};

/** 찾은 한 자리를 tr에서 바꾼다. 원문 블록은 원문 글자를 바꾼다 (블록 크기는 그대로라 다른 자리가 밀리지 않는다) */
const replaceMatch = (tr, match, text) => {
  if (match.raw) {
    const node = tr.doc.nodeAt(match.from);
    if (!node) return;
    const source = String(node.attrs.source || "");
    tr.setNodeMarkup(match.from, undefined, { ...node.attrs, source: source.slice(0, match.raw.start) + text + source.slice(match.raw.end) });
  } else if (text) tr.insertText(text, match.from, match.to);
  else tr.delete(match.from, match.to);
};

/** 바꾼 뒤 갈 자리: 바꾼 글 바로 뒤에서 처음 찾은 것 */
const indexAfter = (matches, match, text) => {
  if (!match.raw) return nearestIndex(matches, match.from + text.length);
  const end = match.raw.start + text.length;
  const next = matches.findIndex((item) => item.from > match.from || (item.from === match.from && item.raw && item.raw.start >= end));
  return next < 0 ? 0 : next;
};

/**
 * 편집기에서 쓰는 찾기 명령. ContentEditor의 찾기 막대(FindBar)가 부른다.
 * @param {import("@tiptap/pm/view").EditorView} view
 */
export const searchCommands = (view) => ({
  /** 정규식 찾기를 할 수 있다 (찾기 막대가 정규식 단추를 보인다) */
  supportsRegex: true,
  /** 단어 단위 찾기를 할 수 있다 */
  supportsWholeWord: true,
  /** 찾는 말을 바꾼다. 결과 수와 지금 위치(0부터)를 돌려준다. regex: 정규식으로 찾는다, wholeWord: 단어 단위 */
  setQuery: (query, { caseSensitive = false, regex = false, wholeWord = false } = {}) => {
    view.dispatch(view.state.tr.setMeta(searchKey, { query, caseSensitive, regex, wholeWord }).setMeta("addToHistory", false));
    const state = searchKey.getState(view.state);
    if (state.matches.length) reveal(view, state.index);
    return searchStatus(view);
  },
  next: () => {
    const state = searchKey.getState(view.state);
    reveal(view, state.index + 1);
    return searchStatus(view);
  },
  previous: () => {
    const state = searchKey.getState(view.state);
    reveal(view, state.index - 1);
    return searchStatus(view);
  },
  /** 지금 찾은 것을 바꾸고 다음으로 간다 */
  replace: (replacement) => {
    const state = searchKey.getState(view.state);
    const match = state.matches[state.index];
    if (!match) return searchStatus(view);
    const text = replacementFor(view.state, state, match, replacement);
    const tr = view.state.tr;
    replaceMatch(tr, match, text);
    view.dispatch(tr);
    const next = searchKey.getState(view.state);
    if (next.matches.length) reveal(view, indexAfter(next.matches, match, text));
    return searchStatus(view);
  },
  /** 모두 바꾼다 (되돌리기 한 번으로 돌아간다). 바꾼 수를 돌려준다 */
  replaceAll: (replacement) => {
    const state = searchKey.getState(view.state);
    const { matches } = state;
    if (!matches.length) return 0;
    const tr = view.state.tr;
    // 뒤에서부터 바꿔야 앞쪽 자리가 그대로다 (원문 블록 안에서도 뒤의 것부터 바꾼다)
    [...matches].reverse().forEach((match) => replaceMatch(tr, match, replacementFor(view.state, state, match, replacement)));
    view.dispatch(tr);
    return matches.length;
  },
  clear: () => {
    if (searchKey.getState(view.state)?.query) view.dispatch(view.state.tr.setMeta(searchKey, { query: "" }).setMeta("addToHistory", false));
  },
});

/** { count, index } — index는 0부터, 찾은 것이 없으면 -1. 정규식이 잘못됐으면 invalid: true, 지금 것이 원문 블록 안이면 inRaw: true */
export const searchStatus = (view) => {
  const state = searchKey.getState(view.state);
  const status = { count: state?.matches.length || 0, index: state?.index ?? -1 };
  if (state?.matches[state.index]?.raw) status.inRaw = true;
  if (state?.regex && state.query && !searchPattern(state.query, { caseSensitive: state.caseSensitive, wholeWord: state.wholeWord })) {
    status.invalid = true;
  }
  return status;
};

/**
 * 찾기 장식과 단축키. 단축키를 누르면 storage.open(replace)를 부른다 (ContentEditor가 찾기 막대를 연다). Esc는 storage.close.
 * Ctrl+F(Mac Cmd+F) 찾기, Ctrl+H 또는 Cmd+Option+F 바꾸기.
 */
export const Search = Extension.create({
  name: "search",
  addStorage() {
    return { open: null, close: null };
  },
  addProseMirrorPlugins() {
    return [searchPlugin()];
  },
  addKeyboardShortcuts() {
    const open = (replace) => () => {
      if (!this.storage.open) return false;
      this.storage.open(replace);
      return true;
    };
    // 찾기 막대가 열려 있으면 편집기에서 Esc로도 닫는다
    const close = () => {
      if (!searchKey.getState(this.editor.state)?.query || !this.storage.close) return false;
      this.storage.close();
      return true;
    };
    return { "Mod-f": open(false), "Mod-Alt-f": open(true), "Ctrl-h": open(true), Escape: close };
  },
});
