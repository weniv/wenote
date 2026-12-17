// AI 쓰기 상자 자리: 슬래시 'AI 쓰기'를 고른 줄 아래에 상자를 띄운다 (ProseMirror 위젯 장식).
// 장식은 이 화면에만 있고 문서·함께 쓰는 사람에게는 가지 않는다. 글을 고치면 자리가 따라 움직인다.
// 상자 안(React, components/AiWriteBox.jsx)은 ContentEditor가 이 DOM에 portal로 그린다.
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export const aiPromptKey = new PluginKey("aiPrompt");

/** 상자를 연다(pos: 블록 사이 자리) / 닫는다 */
export const openAiPrompt = (tr, pos) => tr.setMeta(aiPromptKey, { open: pos });
export const closeAiPrompt = (tr) => tr.setMeta(aiPromptKey, { close: true });

const widgetDom = () => {
  const dom = document.createElement("div");
  dom.className = "ai-prompt-widget";
  dom.contentEditable = "false";
  return dom;
};

export const AiPrompt = Extension.create({
  name: "aiPrompt",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: aiPromptKey,
        state: {
          init: () => ({ pos: null, dom: null }),
          apply(tr, value) {
            const meta = tr.getMeta(aiPromptKey);
            if (meta?.close) return { pos: null, dom: null };
            if (meta && typeof meta.open === "number") return { pos: meta.open, dom: value.dom || widgetDom() };
            if (value.pos === null || !tr.docChanged) return value;
            const mapped = tr.mapping.mapResult(value.pos);
            return mapped.deleted ? { pos: null, dom: null } : { ...value, pos: mapped.pos };
          },
        },
        props: {
          decorations(state) {
            const { pos, dom } = aiPromptKey.getState(state);
            if (pos === null || !dom) return null;
            return DecorationSet.create(state.doc, [
              Decoration.widget(Math.min(pos, state.doc.content.size), () => dom, {
                key: "ai-prompt",
                side: 1,
                ignoreSelection: true,
                // 상자 안 입력·단추는 편집기가 가로채지 않는다
                stopEvent: () => true,
              }),
            ]);
          },
        },
      }),
    ];
  },
});
