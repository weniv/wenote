// ```js 처럼 언어 이름까지 치고 Enter.
// ``` 세 번째 백틱에서 이미 코드 블록이 되므로(editorExtensions.js CODE_FENCE_INPUT) 첫 줄에 언어 이름만 남는다.
// 그 블록의 첫 Enter에서 그 이름을 블록의 언어로 올리고 글은 비운다. 쓴 이름 그대로 둔다(```js).
//
// 방금 ``` 로 만든 코드 블록에서만 한다. 이미 있던 코드 블록의 한 줄짜리 코드(`node`, `python`, `go` 처럼 명령 한 줄)는
// 언어 이름과 같아도 코드다. 그래서 입력 규칙이 블록을 만든 자리를 기억해 두고, 커서가 그 블록을 떠나거나
// 줄이 생기면(첫 Enter) 잊는다. 쓰는 곳이 켤 때만 붙는다 (ContentEditor editorShortcuts).
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { findCodeLanguage } from "./codeLanguages";

export const freshCodeBlockKey = new PluginKey("freshCodeBlock");

/** 방금 입력 규칙으로 만든 빈 코드 블록의 자리(블록 앞 위치)를 기억하는 플러그인 */
export const freshCodeBlockPlugin = () =>
  new Plugin({
    key: freshCodeBlockKey,
    state: {
      init: () => null,
      apply: (tr, value, oldState, newState) => {
        const { $from } = newState.selection;
        const block = $from.parent;
        const inCode = block.type.spec.code && $from.depth > 0;
        const wasCode = oldState.selection.$from.parent.type.spec.code;
        // 입력 규칙(```)이 문단을 빈 코드 블록으로 바꾼 거래
        if (tr.getMeta("inputRule") && inCode && !wasCode && !block.textContent) return $from.before();
        if (value === null) return null;
        const mapped = tr.mapping.map(value);
        // 커서가 그 블록 안에 있고, 아직 한 줄이며, 언어를 정하지 않았을 때만 기억한다
        if (!inCode || $from.before() !== mapped || block.textContent.includes("\n") || block.attrs.language) return null;
        return mapped;
      },
    },
  });

/**
 * 방금 만든 코드 블록의 첫 줄이 알려진 언어 이름(codeLanguages.js)뿐이고 커서가 그 끝이면 언어로 올린다.
 * 그 밖에는 false (평소 Enter).
 */
export const codeLanguageFromFirstLine = (state, dispatch) => {
  const { selection } = state;
  const { $from, empty } = selection;
  const block = $from.parent;
  if (!empty || !block.type.spec.code || block.attrs.language) return false;
  if (freshCodeBlockKey.getState(state) !== $from.before()) return false;
  const text = block.textContent;
  const name = text.trim();
  if (!name || /\s/.test(name) || $from.parentOffset !== text.length || !findCodeLanguage(name)) return false;
  if (dispatch) {
    const start = $from.start();
    const tr = state.tr.setNodeMarkup($from.before(), undefined, { ...block.attrs, language: name }).delete(start, start + block.content.size);
    dispatch(tr.scrollIntoView());
  }
  return true;
};

export const CodeLanguageEnter = Extension.create({
  name: "codeLanguageEnter",
  // 코드 블록 들여쓰기(codeIndent.js, 1000)의 Enter보다 먼저
  priority: 1100,
  addProseMirrorPlugins: () => [freshCodeBlockPlugin()],
  addKeyboardShortcuts() {
    return { Enter: () => this.editor.isEditable && codeLanguageFromFirstLine(this.editor.state, this.editor.view.dispatch) };
  },
});
