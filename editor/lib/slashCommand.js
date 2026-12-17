// 슬래시(/) 메뉴 트리거: 줄 처음이나 공백 뒤에 "/"를 치면 메뉴 상태를 연다.
// 메뉴 화면(SlashMenu.jsx)은 slashMenuKey.getState(state)로 상태를 읽고, 키 입력은 storage.onKeyDown으로 받는다.
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

export const slashMenuKey = new PluginKey("slashMenu");

const CLOSED = { active: false, from: 0, to: 0, query: "", dismissedFrom: null };
// "/링크 버튼"·"/하위 페이지 카드"처럼 띄어 쓴 이름도 이어 칠 수 있다 (첫 글자는 공백이 아니고 20자까지).
// 띄어 쓴 뒤에는 맞는 블록이 있을 때만 열어 둔다 — "/tmp 폴더에 저장"처럼 글을 이어 쓰면 닫힌다 (storage.hasMatch, SlashMenu가 준다)
const TRIGGER = /(?:^|\s)\/((?:[^\s/][^\n/]{0,19})?)$/;

/** 커서 앞 글자에서 슬래시 검색어 (없으면 null). "/링크 버튼" → "링크 버튼", 공백 두 칸이면 닫는다 */
export const slashQueryOf = (textBefore) => {
  const match = String(textBefore).match(TRIGGER);
  if (!match || /\s{2}/.test(match[1])) return null;
  return match[1];
};

const matchSlash = (state) => {
  const { selection } = state;
  if (!selection.empty) return null;
  const { $from } = selection;
  if (!$from.parent.isTextblock || $from.parent.type.spec.code) return null;
  const textBefore = $from.parent.textBetween(0, $from.parentOffset, "\n", "￼");
  const query = slashQueryOf(textBefore);
  if (query === null) return null;
  return { from: $from.pos - query.length - 1, to: $from.pos, query };
};

export const SlashCommand = Extension.create({
  name: "slashCommand",
  addStorage() {
    // pendingKey: 한글을 조합하는 중에 누른 ↑↓·Enter·Tab. ProseMirror는 조합 중 키를 넘겨주지 않으므로
    // SlashMenu가 편집 영역의 keydown에서 직접 받아 두었다가 조합이 끝나면 처리한다
    // hasMatch(query): 띄어 쓴 검색어에 맞는 블록이 있는지 (SlashMenu가 지금 블록 목록으로 채운다)
    return { onKeyDown: null, pendingKey: null, hasMatch: null };
  },
  addProseMirrorPlugins() {
    const storage = this.storage;
    return [
      new Plugin({
        key: slashMenuKey,
        state: {
          init: () => CLOSED,
          apply: (tr, previous, _oldState, newState) => {
            const meta = tr.getMeta(slashMenuKey);
            const match = matchSlash(newState);
            if (!match) return CLOSED;
            if (/\s/.test(match.query) && storage.hasMatch && !storage.hasMatch(match.query)) return CLOSED;
            // Esc로 닫은 슬래시는 같은 자리에서 다시 열지 않는다
            const dismissedFrom = meta?.dismiss ? match.from : previous.dismissedFrom === match.from ? match.from : null;
            return { active: dismissedFrom === null, ...match, dismissedFrom };
          },
        },
        props: {
          handleKeyDown: (view, event) => {
            const menu = slashMenuKey.getState(view.state);
            if (!menu?.active || event.isComposing) return false;
            // 조합이 끝난 뒤 키가 다시 오면(맥 등) 미뤄 둔 키는 버린다 (두 번 움직이지 않게)
            storage.pendingKey = null;
            if (event.key === "Escape") {
              view.dispatch(view.state.tr.setMeta(slashMenuKey, { dismiss: true }));
              return true;
            }
            return storage.onKeyDown?.(event) || false;
          },
        },
      }),
    ];
  },
});
