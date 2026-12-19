// 주소 자동 링크를 한글 글쓰기에 맞춘다.
// 링크 찾기(linkify)는 한글도 주소 글자(국제 도메인·경로)로 봐서 "https://weniv.co.kr에서", "네이버naver.com"을 통째로 링크로 만든다.
// 한국어는 조사·어미를 띄우지 않고 붙여 쓰므로, 주소 앞뒤에 붙은 한글은 떼어 내고 주소만 링크로 만든다.
//   https://weniv.co.kr에서   → https://weniv.co.kr + 에서
//   네이버naver.com을          → 네이버 + naver.com + 을
//   (https://weniv.co.kr)를   → ( + https://weniv.co.kr + )를
// 경로·검색어 자리의 한글(/wiki/한글, ?q=한글, #제목)은 주소의 일부로 둔다.
//
// 쓰는 곳: 칠 때(빈칸을 치면 바로 앞 낱말), 붙여 넣을 때. 그래서 Tiptap Link의 자동 링크(autolink)는 끄고 여기 것을 쓴다.
// 저장은 [주소](주소)로 해서 GitHub 등 다른 곳에서도 한글이 링크에 들어가지 않는다.
// (마크다운 파일 속 맨 주소 "https://a.kr에서"는 GFM 규칙상 한글까지 링크라, 그런 문단은 지금처럼 원문 블록으로 둔다.) 끄면 링크 표시가 뒤로 번지지 않아(inclusive: false)
// 링크 바로 뒤에 한글을 이어 쳐도 링크에 들어가지 않는다.
import { combineTransactionSteps, findChildrenInRange, getChangedRanges, getMarkRange, getMarksBetween, markPasteRule } from "@tiptap/core";
import Link, { isAllowedUri } from "@tiptap/extension-link";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { find, test as isLink, tokenize } from "linkifyjs";

const HANGUL = /[\u1100-\u11FF\u3130-\u318F\uA960-\uA97F\uAC00-\uD7A3\uD7B0-\uD7FF]/;
// 주소에 쓰지 않는 문장 부호: 가운뎃점·말줄임·둥근 따옴표·한중일 문장 부호(。、「」)·전각 부호
const CJK_PUNCTUATION = /[\u00B7\u2018-\u201F\u2026\u3000-\u303F\uFF01-\uFF0F\uFF1A-\uFF20\uFF3B-\uFF40\uFF5B-\uFF65]/;
// 바로 뒤에 오는 한글은 주소의 일부다 (경로·검색어·조각)
const URL_JOINERS = "/?=&#+-_%~";
const TRAILING_PUNCTUATION = /[.,:;!?'"]+$/;
const PAIRS = { ")": "(", "]": "[", "}": "{" };

/** 닫는 괄호가 여는 괄호보다 많으면 끝에서 뗀다 ("(https://a.kr)를" 의 ")") */
const dropUnbalanced = (text) => {
  let out = text.replace(TRAILING_PUNCTUATION, "");
  while (PAIRS[out.at(-1)]) {
    const close = out.at(-1);
    const count = (ch) => out.split(ch).length - 1;
    if (count(close) <= count(PAIRS[close])) break;
    out = out.slice(0, -1).replace(TRAILING_PUNCTUATION, "");
  }
  return out;
};

/**
 * 링크 찾기가 준 주소 글에서 앞뒤에 붙은 한글을 뗀 자리. 남는 것이 주소가 아니면 null.
 * @returns {{ start: number, end: number } | null} value 안의 [start, end)
 */
export const trimKoreanAround = (value) => {
  let start = 0;
  // 앞: "네이버naver.com" 의 "네이버". 떼고 나면 주소가 아닌 한글 도메인(한글.kr)은 그대로 둔다
  while (start < value.length && HANGUL.test(value[start])) start += 1;
  if (start > 0 && !isLink(dropUnbalanced(cutTail(value.slice(start))))) start = 0;
  const kept = dropUnbalanced(cutTail(value.slice(start)));
  if (!kept || !isLink(kept)) return null;
  return { start, end: start + kept.length };
};

/** 뒤: 주소 글자 바로 뒤에 붙은 한글·한중일 문장 부호부터 끝까지 뗀다 */
const cutTail = (text) => {
  for (let i = 1; i < text.length; i += 1) {
    const ch = text[i];
    if (CJK_PUNCTUATION.test(ch)) return text.slice(0, i);
    if (HANGUL.test(ch) && !HANGUL.test(text[i - 1]) && !URL_JOINERS.includes(text[i - 1])) return text.slice(0, i);
  }
  return text;
};

// ".md"(몰도바)·".py"(파라과이)·".sh"(세인트헬레나)는 나라 도메인이지만 글에서는 거의 파일 이름이다
// ("CLAUDE.md", "main.py를", "install.sh"). 앞에 https:// 같은 프로토콜이 없는 맨 이름이면 링크로 만들지 않는다.
// "https://obsidian.md"처럼 프로토콜을 붙이면 링크.
const FILE_NAME_TLD = /\.(md|py|sh)$/i;
export const isFileNameLike = (text) => {
  if (/^[a-z][a-z0-9+.-]*:/i.test(text)) return false;
  const host = text.split(/[/?#]/)[0];
  return FILE_NAME_TLD.test(host.slice(host.lastIndexOf("@") + 1));
};

/** 링크 찾기가 준 주소 하나 → 한글을 뗀 주소들 (뗀 뒤쪽에 또 주소가 있으면 그것도: "a.kr·b.kr") */
const linksOf = (value, start, defaultProtocol) => {
  const range = trimKoreanAround(value);
  if (!range) return [];
  const text = value.slice(range.start, range.end);
  const rest = value.slice(range.end);
  const more = rest ? findLinks(rest, defaultProtocol, start + range.end) : [];
  if (isFileNameLike(text)) return more;
  const [token] = tokenize(text).map((item) => item.toObject(defaultProtocol));
  return [{ value: text, href: token.href, start: start + range.start, end: start + range.end }, ...more];
};

/** 글 속 주소들 (한글을 뗀 것) [{ value, href, start, end }] */
export const findLinks = (text, defaultProtocol = "http", offset = 0) =>
  find(text, { defaultProtocol }).flatMap((item) => linksOf(item.value, offset + item.start, defaultProtocol));

// 낱말 안에서 주소 말고 남아도 되는 것: 한글·문장 부호. "example.com1" 처럼 영문·숫자가 붙으면 링크로 만들지 않는다 (Tiptap과 같다)
const LOOSE_REST = /^[\p{Script=Hangul}\p{P}\p{S}]+$/u;

/** 빈칸 앞 낱말 하나의 주소들. 낱말이 주소와 한글·문장 부호로만 되어 있을 때만 */
export const linksInWord = (word, defaultProtocol = "http") => {
  const tokens = tokenize(word).map((item) => item.toObject(defaultProtocol));
  if (!tokens.some((item) => item.isLink) || tokens.some((item) => !item.isLink && !LOOSE_REST.test(item.value))) return [];
  return tokens.filter((item) => item.isLink).flatMap((item) => linksOf(item.value, item.start, defaultProtocol));
};

const WHITESPACE = /\s/;
const WHITESPACE_END = /\s$/;

/** 빈칸·줄바꿈을 치면 바로 앞 낱말의 주소를 링크로 (Tiptap autolink를 한글에 맞춰 옮긴 것) */
export const koreanAutolink = ({ type, defaultProtocol, validate }) =>
  new Plugin({
    key: new PluginKey("koreanAutolink"),
    appendTransaction: (transactions, oldState, newState) => {
      const changed = transactions.some((tr) => tr.docChanged) && !oldState.doc.eq(newState.doc);
      if (!changed || transactions.some((tr) => tr.getMeta("preventAutolink"))) return null;
      const { tr } = newState;
      const transform = combineTransactionSteps(oldState.doc, [...transactions]);
      for (const { newRange } of getChangedRanges(transform)) {
        const blocks = findChildrenInRange(newState.doc, newRange, (node) => node.isTextblock);
        let block;
        let before;
        if (blocks.length > 1) {
          // 줄을 나눴을 때(Enter): 앞 줄 전체
          block = blocks[0];
          before = newState.doc.textBetween(block.pos, block.pos + block.node.nodeSize, undefined, " ");
        } else if (blocks.length) {
          if (!WHITESPACE_END.test(newState.doc.textBetween(newRange.from, newRange.to, " ", " "))) continue;
          block = blocks[0];
          before = newState.doc.textBetween(block.pos, newRange.to, undefined, " ");
        }
        if (!block || !before) continue;
        const words = before.split(WHITESPACE).filter(Boolean);
        const word = words.at(-1);
        if (!word) continue;
        const offset = block.pos + before.lastIndexOf(word) + 1;
        for (const link of linksInWord(word, defaultProtocol)) {
          const from = offset + link.start;
          const to = offset + link.end;
          if (newState.schema.marks.code && newState.doc.rangeHasMark(from, to, newState.schema.marks.code)) continue;
          if (!validate(link.value)) continue;
          if (getMarksBetween(from, to, newState.doc).some((item) => item.mark.type === type)) continue;
          tr.addMark(from, to, type.create({ href: link.href }));
        }
      }
      return tr.steps.length ? tr : null;
    },
  });

/**
 * 글자와 주소가 같던 링크(맨 주소, [주소](주소))의 글자를 고치면 주소도 그 글자로 맞춘다.
 * 고친 글자가 아직 주소 모양일 때만 한다. 글자만 고치면 저장한 [고친 글자](옛 주소)의 주소가 옛 값으로 남았다.
 * 글자와 주소가 다르던 링크(이름을 붙인 링크)는 건드리지 않는다.
 */
export const followAutolinkText = ({ type, validate }) =>
  new Plugin({
    key: new PluginKey("followAutolinkText"),
    appendTransaction: (transactions, oldState, newState) => {
      if (!transactions.some((tr) => tr.docChanged) || oldState.doc.eq(newState.doc)) return null;
      const transform = combineTransactionSteps(oldState.doc, [...transactions]);
      const tr = newState.tr;
      const done = new Set();
      for (const { oldRange } of getChangedRanges(transform)) {
        const from = Math.max(0, oldRange.from);
        const to = Math.min(oldState.doc.content.size, oldRange.to);
        for (const { mark, from: oldFrom, to: oldTo } of getMarksBetween(from, to, oldState.doc)) {
          const href = mark.attrs.href;
          if (mark.type !== type || !href || oldState.doc.textBetween(oldFrom, oldTo) !== href) continue;
          const start = transform.mapping.map(oldFrom, 1);
          const end = transform.mapping.map(oldTo, -1);
          if (start >= end || end > newState.doc.content.size) continue;
          const spans = getMarksBetween(start, end, newState.doc).filter((item) => item.mark.type === type && item.mark.attrs.href === href);
          if (spans.length !== 1) continue;
          const [{ from: a, to: b }] = spans;
          const key = `${a}:${b}`;
          if (done.has(key)) continue;
          done.add(key);
          const text = newState.doc.textBetween(a, b);
          if (!text || text === href || /\s/.test(text) || !isLink(text) || !validate(text)) continue;
          tr.removeMark(a, b, type).addMark(a, b, type.create({ ...spans[0].mark.attrs, href: text }));
        }
      }
      return tr.steps.length ? tr : null;
    },
  });

/** Tiptap Link에서 자동 링크·붙여넣기 링크만 한글에 맞춘 것. autolink: false로 쓴다 (위 설명) */
/** 괄호 짝이 맞지 않는 주소 (마크다운 링크 주소에 그대로 쓰면 ")"에서 끊긴다) */
const unbalancedParens = (href) => {
  let depth = 0;
  for (const char of href) {
    if (char === "(") depth += 1;
    else if (char === ")" && (depth -= 1) < 0) return true;
  }
  return depth !== 0;
};

/**
 * 링크를 마크다운으로 쓴다. 주소에 빈칸이나 짝이 맞지 않는 괄호가 있으면 [글자](<주소>)로 감싼다.
 * 그대로 쓰면 ")"에서 끊겨 뜻이 바뀐다: 자동 링크 "https://www.python.org)에"(괄호 안 주소 바로 뒤에 한글)를
 * [주소](주소)로 쓰면 주소가 "https://www.python.org"로 줄어, 이런 문단이 원문 블록이 되었다.
 */
export const renderLinkMarkdown = (node, helpers) => {
  const href = node.attrs?.href ?? "";
  const title = node.attrs?.title ?? "";
  const text = helpers.renderChildren(node);
  const destination = !/[<>\n]/.test(href) && (/\s/.test(href) || unbalancedParens(href)) ? `<${href}>` : href;
  return title ? `[${text}](${destination} "${title}")` : `[${text}](${destination})`;
};

/**
 * 빈 커서가 링크 글자 안에 있으면 그 링크 { from, to, href }, 아니면 null (링크 말풍선, SelectionMenu.jsx).
 * 링크 바로 앞·뒤(경계)는 링크 밖으로 본다. 링크는 뒤로 번지지 않아서(inclusive: false) 거기서 친 글자는 링크에 들지 않는다.
 */
export const linkAtCursor = (state) => {
  const type = state.schema.marks.link;
  const { selection } = state;
  if (!type || !selection.empty) return null;
  const { $from } = selection;
  if ($from.parent.type.spec.code) return null;
  const mark = type.isInSet($from.marks());
  if (!mark) return null;
  const range = getMarkRange($from, type, mark.attrs);
  if (!range || range.from >= $from.pos || range.to <= $from.pos) return null;
  return { from: range.from, to: range.to, href: mark.attrs.href || "" };
};

export const KoreanLink = Link.extend({
  renderMarkdown: renderLinkMarkdown,

  addPasteRules() {
    const allowed = (value) =>
      this.options.isAllowedUri(value, {
        defaultValidate: (href) => !!isAllowedUri(href, this.options.protocols),
        protocols: this.options.protocols,
        defaultProtocol: this.options.defaultProtocol,
      }) && this.options.shouldAutoLink(value);
    return [
      markPasteRule({
        find: (text) =>
          findLinks(text, this.options.defaultProtocol)
            .filter((link) => allowed(link.value))
            .map((link) => ({ text: link.value, index: link.start, data: { href: link.href } })),
        type: this.type,
        getAttributes: (match) => ({ href: match.data?.href }),
      }),
    ];
  },

  addProseMirrorPlugins() {
    const { protocols, defaultProtocol } = this.options;
    const validate = (url) =>
      this.options.isAllowedUri(url, { defaultValidate: (href) => !!isAllowedUri(href, protocols), protocols, defaultProtocol }) && this.options.shouldAutoLink(url);
    return [
      ...(this.parent?.() || []),
      followAutolinkText({ type: this.type, validate }),
      koreanAutolink({
        type: this.type,
        defaultProtocol,
        validate: (url) =>
          this.options.isAllowedUri(url, { defaultValidate: (href) => !!isAllowedUri(href, protocols), protocols, defaultProtocol }) && this.options.shouldAutoLink(url),
      }),
    ];
  },
});
