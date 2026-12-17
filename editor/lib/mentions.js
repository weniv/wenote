// @ 멘션: 줄 처음이나 공백 뒤에 "@"를 치면 사람을 골라 그 자리에 이름을 넣는다 (11/11 요청 "위룸에 @로 멘션").
// 고를 사람은 쓰는 곳이 준다(ContentEditor mentions prop). 주지 않으면 "@"는 글자 그대로다 (wenote 앱·블로그·교재는 전처럼).
//
// 문서에는 링크 하나로 남는다: [@이름](#mention-<번호>). 마크다운 문법을 새로 만들지 않아 어떤 미리보기에서도 글자 "@이름"으로
// 보이고 왕복해도 바뀌지 않는다. 편집기·웹 공개 화면은 이 주소의 링크를 이름표로 그린다 (ContentEditor.scss).
// 메뉴 화면(MentionMenu.jsx)은 mentionMenuKey.getState(state)로 상태를 읽고, 키 입력은 storage.onKeyDown으로 받는다 (슬래시 메뉴와 같다).
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { latinToJamo, matchesKorean } from "./hangulSearch";

export const mentionMenuKey = new PluginKey("mentionMenu");

export const MENTION_PREFIX = "#mention-";

/** 멘션 링크 주소 */
export const mentionHref = (id) => `${MENTION_PREFIX}${encodeURIComponent(String(id))}`;

/** 멘션 링크면 사람 번호(글자), 아니면 null */
export const mentionIdOf = (href) => {
  const value = typeof href === "string" ? href.trim() : "";
  if (!value.startsWith(MENTION_PREFIX) || value.length === MENTION_PREFIX.length) return null;
  try {
    return decodeURIComponent(value.slice(MENTION_PREFIX.length));
  } catch {
    return null;
  }
};

const CLOSED = { active: false, from: 0, to: 0, query: "", dismissedFrom: null };
// "@" 앞은 줄 처음·공백·여는 괄호만 (메일 주소 a@b.c 에서는 열지 않는다). 이름은 20자까지, 띄어 쓴 이름("Justin Yoo")은
// 맞는 사람이 있을 때만 열어 둔다 (storage.hasMatch, MentionMenu가 준다)
const TRIGGER = /(?:^|[\s(（[{"'“‘])@((?:[^\s@][^\n@]{0,19})?)$/;

/** 커서 앞 글자에서 멘션 검색어 (없으면 null). 공백 두 칸이면 닫는다 */
export const mentionQueryOf = (textBefore) => {
  const match = String(textBefore).match(TRIGGER);
  if (!match || /\s{2}/.test(match[1])) return null;
  return match[1];
};

/**
 * 사람 목록을 검색어로 거른다 (이름·별명 앞부분이 먼저, 낱자·초성·한영 바뀜도 맞는다)
 * @param {{ id: string|number, name: string, hint?: string, keywords?: string[] }[]} people
 * @param {string} query
 */
export const filterPeople = (people, query) => {
  const list = Array.isArray(people) ? people : [];
  const q = String(query || "").trim().toLowerCase();
  if (!q) return list;
  const swapped = latinToJamo(q);
  const scoreOf = (person) => {
    const words = [person.name, ...(person.keywords || [])].filter(Boolean).map((word) => String(word).toLowerCase());
    if (words.some((word) => word.startsWith(q))) return 0;
    if (words.some((word) => word.split(/\s+/).some((token) => token.startsWith(q)))) return 1;
    if (words.some((word) => matchesKorean(word, q))) return 2;
    // 한글 자판인데 영문으로 쳤다 ("ghkd" → 황)
    if (swapped && swapped !== q && words.some((word) => matchesKorean(word, swapped))) return 3;
    return null;
  };
  return list
    .map((person, index) => ({ person, index, score: scoreOf(person) }))
    .filter((row) => row.score !== null)
    .sort((a, b) => a.score - b.score || a.index - b.index)
    .map((row) => row.person);
};

const matchMention = (state) => {
  const { selection } = state;
  if (!selection.empty) return null;
  const { $from } = selection;
  if (!$from.parent.isTextblock || $from.parent.type.spec.code) return null;
  if ($from.marks().some((mark) => mark.type.spec.code)) return null;
  const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\n", "￼");
  const query = mentionQueryOf(textBefore);
  if (query === null) return null;
  const from = $from.pos - query.length - 1;
  // 이미 넣은 멘션(링크) 바로 뒤에서는 열지 않는다 ("@Wade " 뒤에 이어 쓸 때)
  const link = state.schema.marks.link;
  if (link && state.doc.rangeHasMark(from, from + 1, link)) return null;
  return { from, to: $from.pos, query };
};

export const MentionTrigger = Extension.create({
  name: "mentionTrigger",
  addStorage() {
    // enabled: 쓰는 곳이 사람 목록을 줄 때만 (ContentEditor mentions)
    // pendingKey: 한글 조합 중에 누른 ↑↓·Enter·Tab (슬래시 메뉴와 같은 까닭, SlashMenu.jsx)
    return { enabled: false, onKeyDown: null, pendingKey: null, hasMatch: null };
  },
  addProseMirrorPlugins() {
    const storage = this.storage;
    return [
      new Plugin({
        key: mentionMenuKey,
        state: {
          init: () => CLOSED,
          apply: (tr, previous, _oldState, newState) => {
            if (!storage.enabled) return CLOSED;
            const meta = tr.getMeta(mentionMenuKey);
            const match = matchMention(newState);
            if (!match) return CLOSED;
            if (/\s/.test(match.query) && storage.hasMatch && !storage.hasMatch(match.query)) return CLOSED;
            // Esc로 닫은 멘션은 같은 자리에서 다시 열지 않는다
            const dismissedFrom = meta?.dismiss ? match.from : previous.dismissedFrom === match.from ? match.from : null;
            return { active: dismissedFrom === null, ...match, dismissedFrom };
          },
        },
        props: {
          handleKeyDown: (view, event) => {
            const menu = mentionMenuKey.getState(view.state);
            if (!menu?.active || event.isComposing) return false;
            storage.pendingKey = null;
            if (event.key === "Escape") {
              view.dispatch(view.state.tr.setMeta(mentionMenuKey, { dismiss: true }));
              return true;
            }
            return storage.onKeyDown?.(event) || false;
          },
        },
      }),
    ];
  },
});

/**
 * "@검색어"를 멘션 링크로 바꾸는 거래 (뒤에 띄어쓰기 한 칸, 링크 서식은 이어지지 않게)
 * @param {import("@tiptap/pm/state").EditorState} state
 * @param {{ from: number, to: number }} range "@검색어" 자리
 * @param {{ id: string|number, name: string }} person
 */
export const insertMention = (state, range, person) => {
  const { schema } = state;
  const link = schema.marks.link;
  if (!link || !person?.name) return null;
  const label = `@${String(person.name).trim()}`;
  const marks = state.doc.resolve(range.from).marks().filter((mark) => mark.type !== link);
  const tr = state.tr.replaceWith(range.from, range.to, schema.text(label, [...marks, link.create({ href: mentionHref(person.id) })]));
  const after = range.from + label.length;
  // 바로 뒤가 이미 공백이면 한 칸 더 넣지 않는다
  const next = tr.doc.textBetween(after, Math.min(after + 1, tr.doc.resolve(after).end()), "", "");
  if (next !== " ") tr.insert(after, schema.text(" ", marks.length ? marks : null));
  tr.setSelection(TextSelection.create(tr.doc, after + 1));
  tr.setStoredMarks(marks);
  return tr.scrollIntoView();
};
