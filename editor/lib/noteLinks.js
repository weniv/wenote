// [[ 를 치면 다른 노트를 골라 링크를 넣는다.
// 고르는 창은 쓰는 곳이 띄운다: ContentEditor가 storage.open에 함수를 넣어 둔 때만 동작하고(noteLinkTrigger를 켠 곳),
// 그렇지 않으면 [[ 는 글자 그대로다. 코드 블록·인라인 코드 안에서는 글자 그대로 둔다.
// 마크다운에는 [[ ]] 문법이 없으므로 문서에는 보통 링크([제목](경로.md))로 쓴다.
import { Extension, InputRule } from "@tiptap/core";

export const NoteLinkTrigger = Extension.create({
  name: "noteLinkTrigger",
  addStorage: () => ({ open: null }),
  addInputRules() {
    return [
      new InputRule({
        find: /\[\[$/,
        handler: ({ state, range }) => {
          const open = this.storage.open;
          const { $from } = state.selection;
          if (typeof open !== "function" || $from.parent.type.spec.code || $from.marks().some((mark) => mark.type.spec.code)) return null;
          state.tr.delete(range.from, range.to);
          // 거래가 끝난 뒤(지운 자리에 커서가 놓인 뒤) 고르는 창을 연다
          setTimeout(() => open(), 0);
          return undefined;
        },
      }),
    ];
  },
});
