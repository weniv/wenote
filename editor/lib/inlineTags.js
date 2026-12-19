// 글자에 붙는 HTML 태그 서식: 키보드 키(<kbd>), 아래 첨자(<sub>), 위 첨자(<sup>), 형광펜(<mark>)
//
// 마크다운에는 이 문법이 없어 기술 문서는 HTML 태그로 쓴다: "저장은 <kbd>Ctrl</kbd>+<kbd>S</kbd>", "H<sub>2</sub>O", "x<sup>2</sup>".
// 전에는 이런 문단이 통째로 원문 블록이 되어 편집 화면에서 고칠 수 없었다. 이제 서식으로 읽고, 쓸 때 같은 태그로 쓴다.
// 속성이 붙은 태그(<kbd class="…">)는 읽지 않는다 (원문 블록으로 둔다). 붙여 넣은 웹 페이지의 <kbd>·<sub>·<sup>도 서식으로 받는다.
import { Extension, Mark, mergeAttributes } from "@tiptap/core";

/** 편집기가 읽고 쓰는 태그 (markdownBlocks.js가 원문 블록으로 둘지 정할 때 쓴다) */
export const INLINE_TAG_HTML = /^<\/?(?:kbd|sub|sup|mark|strong|em|del)>$/;

const createTagMark = ({ name, tag, inclusive = true, shortcut = null, command }) =>
  Mark.create({
    name,
    inclusive,
    parseHTML: () => [{ tag }],
    renderHTML: ({ HTMLAttributes }) => [tag, mergeAttributes(HTMLAttributes), 0],
    markdownTokenName: name,
    markdownTokenizer: {
      name,
      level: "inline",
      start: (src) => src.indexOf(`<${tag}>`),
      tokenize: (src, _tokens, helper) => {
        // 같은 태그가 안에 또 있으면(겹친 태그) 읽지 않는다
        const match = new RegExp(`^<${tag}>((?:(?!<${tag}>)[\\s\\S])*?)</${tag}>`).exec(src);
        if (!match || !match[1]) return undefined;
        return { type: name, raw: match[0], tokens: helper.inlineTokens(match[1]) };
      },
    },
    parseMarkdown: (token, helpers) => helpers.applyMark(name, helpers.parseInline(token.tokens || [])),
    renderMarkdown: (node, helpers) => `<${tag}>${helpers.renderChildren(node)}</${tag}>`,
    addCommands() {
      return { [command]: () => ({ commands }) => commands.toggleMark(name) };
    },
    addKeyboardShortcuts() {
      return shortcut ? { [shortcut]: () => this.editor.commands[command]() } : {};
    },
  });

// 키보드 키 뒤에 이어 친 글자는 키에 들어가지 않는다 (인라인 코드처럼)
export const Kbd = createTagMark({ name: "kbd", tag: "kbd", inclusive: false, command: "toggleKbd" });
// 단축키는 Google 문서·Tiptap과 같다
export const Subscript = createTagMark({ name: "subscript", tag: "sub", shortcut: "Mod-,", command: "toggleSubscript" });
export const Superscript = createTagMark({ name: "superscript", tag: "sup", shortcut: "Mod-.", command: "toggleSuperscript" });

// 형광펜: 교재의 <highlight>(BookHighlight)와 달리 어디서나 보이는 HTML <mark>로 쓴다.
// 기본은 단축키가 없고 서식 메뉴의 '형광펜' 단추로 넣는다 (위노트 앱은 Ctrl+Shift+H가 메모장 모드다).
export const Highlight = createTagMark({ name: "highlight", tag: "mark", command: "toggleHighlight" });

// 위룸: Ctrl+Shift+H(맥은 Cmd+Shift+H)로 형광펜 (11/18 위룸 요청). 위룸 메모장 모드는 다른 키로 옮겼다.
// 서식 메뉴의 '형광펜' 단추와 같다: 어느 형광펜(<mark>, 교재에서 온 <highlight>)이든 있으면 모두 풀고, 없으면 <mark>를 칠한다.
export const RoomHighlightKey = Extension.create({
  name: "roomHighlightKey",
  addKeyboardShortcuts() {
    return {
      "Mod-Shift-h": () => {
        const { editor } = this;
        if (!editor.isEditable) return false;
        const book = editor.schema.marks.bookHighlight;
        if (editor.isActive("highlight") || (book && editor.isActive("bookHighlight"))) {
          const chain = editor.chain().unsetMark("highlight");
          return (book ? chain.unsetMark("bookHighlight") : chain).run();
        }
        return editor.commands.toggleHighlight();
      },
    };
  },
});

export const inlineTagExtensions = [Kbd, Subscript, Superscript, Highlight];
