// 치는 대로 바뀌는 마크다운 링크·그림, 링크 단축키
// - Ctrl+K(Mac은 Cmd+K): 고른 글자에 링크 주소를 넣는 입력란을 연다 (서식 메뉴, SelectionMenu.jsx).
//   링크 안에 커서만 있으면 그 링크 전체를 고른 뒤 연다. 고른 글자도 링크도 없으면 아무 일도 하지 않는다.
// - [글자](주소)를 치면 닫는 괄호를 치는 순간 그 글자가 링크가 된다. 인라인 코드(`…`)를 쓰는 중이면 그대로 둔다.
// - ![설명](주소)를 치면 그림이 된다. 문단에 그것만 있으면 블록 그림, 글 사이에 치면 글 속 그림(inlineImage)이다.
//   마크다운을 읽을 때와 같은 구분이다 (normalizeParsedDoc). Tiptap 기본 규칙은 ")"와 빈 줄을 남겨 쓰지 않는다.
import { Extension, InputRule, wrappingInputRule } from "@tiptap/core";
import { TextSelection } from "@tiptap/pm/state";

// 앞이 !(그림)·\(이스케이프)가 아닌 [글자](주소) — 주소에 빈칸이 없어야 한다.
// 앞 글자는 뒤돌아보기로만 본다. 찾은 글에 앞 글자가 들어가면 줄바꿈(Shift+Enter)·글 속 그림 바로 뒤에서
// Tiptap이 문서와 글이 다르다고 보고 규칙을 건너뛴다.
export const MARKDOWN_LINK_INPUT = /(?<![!\\])\[([^\]\n]+)\]\(([^()\s]+)\)$/;
// ![설명](주소) 또는 ![설명](주소 "제목")
export const MARKDOWN_IMAGE_INPUT = /(?<!\\)(!\[([^\]\n]*)\]\(([^()\s]+)(?:\s+["']([^"'\n]*)["'])?\))$/;
const SAFE_HREF = /^(?:https?:|mailto:|tel:|#|\.{0,2}\/|[^:]*$)/i;
const SAFE_SRC = /^(?:https?:|data:image\/|\.{0,2}\/|[^:]*$)/i;

/** 글에서 앞쪽에 닫히지 않은 인라인 코드(`)가 있는가 */
const insideInlineCode = (before) => ((before.match(/`/g) || []).length % 2 === 1);

/** 친 글자(textBefore)가 [글자](주소)로 끝나면 { text, href, length(바꿀 글자 수) }, 아니면 null */
export const markdownLinkAt = (textBefore) => {
  const match = MARKDOWN_LINK_INPUT.exec(textBefore);
  if (!match) return null;
  const [, text, href] = match;
  const length = text.length + href.length + 4;
  if (!SAFE_HREF.test(href) || insideInlineCode(textBefore.slice(0, textBefore.length - length))) return null;
  return { text, href, length };
};

/** 친 글자가 ![설명](주소)로 끝나면 { alt, src, title, length }, 아니면 null */
export const markdownImageAt = (textBefore) => {
  const match = MARKDOWN_IMAGE_INPUT.exec(textBefore);
  if (!match) return null;
  const [, syntax, alt, src, title] = match;
  if (!SAFE_SRC.test(src) || insideInlineCode(textBefore.slice(0, textBefore.length - syntax.length))) return null;
  return { alt: alt || null, src, title: title || null, length: syntax.length };
};

// 치는 대로 바뀌는 화살표. 바뀐 바로 뒤 Backspace를 누르면 친 글자로 돌아간다(Tiptap undoInputRule).
// 코드 블록·인라인 코드 안에서는 바꾸지 않는다(Tiptap 입력 규칙이 건너뛴다).
// "<-"가 먼저 "←"로 바뀌므로 "<->"는 "←>"를 잡는다. "-->"(HTML 주석 끝)·"<=", ">="(비교)는 그대로 둔다.
export const ARROW_INPUTS = [
  { find: /←>$/, text: "↔" },
  { find: /<=>$/, text: "⇔" },
  { find: /(?<![-<])->$/, text: "→" },
  { find: /<-$/, text: "←" },
  { find: /(?<![=<>!])=>$/, text: "⇒" },
];

/** 친 글자(textBefore)가 화살표 기호로 끝나면 { text: 바꿀 기호, length: 바꿀 글자 수 }, 아니면 null */
export const arrowAt = (textBefore) => {
  for (const { find, text } of ARROW_INPUTS) {
    const match = find.exec(textBefore);
    if (match) return { text, length: match[0].length };
  }
  return null;
};

// 글머리 목록 항목 맨 앞에 [ ]·[x]를 치면 할 일 항목이 된다 ("- [ ] "를 차례로 친 경우).
// Tiptap 기본 규칙은 빈 문단에서만 되고, "- "가 먼저 글머리 목록이 되면 "[ ]"가 글자로 남았다.
export const TASK_ITEM_INPUT = /^\[([ xX])?\]\s$/;

// 문단 맨 앞에서 "1) "을 치면 번호 목록 (번호 뒤 기호 ")"를 기억해 저장도 "1)"로 한다). "1. " 규칙은 Tiptap 기본.
export const ORDERED_PAREN_INPUT = /^(\d{1,9})\)\s$/;

// 문단 맨 앞에서 "| "를 치면 인용문 (위룸, QuoteInput). "> "는 Tiptap 기본과 같은 식
export const QUOTE_BAR_INPUT = /^\s*\|\s$/;
export const QUOTE_INPUT = /^\s*>\s$/;
// 위룸은 '" '가 인용이고 "> "는 토글이다 (11/18 위룸 요청). 맥·스마트 따옴표(“ ”)도 받는다
export const QUOTE_MARK_INPUT = /^\s*["“”]\s$/;
export const TOGGLE_INPUT = QUOTE_INPUT;

/**
 * 글머리 목록 항목(첫 문단 맨 앞의 from~to에 "[ ] "가 있음)을 할 일 항목으로 바꾸는 트랜잭션. 바꿀 수 없으면 null.
 * 그 항목만 할 일 목록으로 떼어 내고, 앞뒤 항목은 글머리 목록으로 남긴다 (목록 기호 등 속성 그대로).
 */
export const bulletItemToTask = (state, from, to, checked = false) => {
  const { schema } = state;
  const { taskList, taskItem } = schema.nodes;
  if (!taskList || !taskItem) return null;
  const $from = state.doc.resolve(from);
  if ($from.depth < 3 || $from.parentOffset !== 0) return null;
  const item = $from.node(-1);
  const list = $from.node(-2);
  if (item.type.name !== "listItem" || list.type.name !== "bulletList" || $from.index(-1) !== 0) return null;
  if (!taskItem.validContent(item.content)) return null;
  const listPos = $from.before(-2);
  const index = $from.index(-2);
  const tr = state.tr.delete(from, to);
  const updatedList = tr.doc.nodeAt(listPos);
  const items = [];
  updatedList.forEach((child) => items.push(child));
  const task = taskItem.createAndFill({ checked }, items[index].content);
  if (!task) return null;
  const parts = [];
  if (index > 0) parts.push(list.type.create(list.attrs, items.slice(0, index)));
  parts.push(taskList.create(null, task));
  if (index < items.length - 1) parts.push(list.type.create(list.attrs, items.slice(index + 1)));
  tr.replaceWith(listPos, listPos + updatedList.nodeSize, parts);
  // 커서는 할 일 항목 글 맨 앞 (앞에 남은 글머리 목록 + 할 일 목록·항목·문단을 연 자리)
  const before = index > 0 ? parts[0].nodeSize : 0;
  tr.setSelection(TextSelection.create(tr.doc, listPos + before + 3));
  return tr;
};

const TASK_INPUT_META = "wenoteTaskInput";

/**
 * 할 일로 바꾼 바로 뒤 Backspace: Tiptap의 되돌리기(undoInputRule)는 목록을 통째로 바꾼 단계를 되돌리며 커서를 목록 뒤로
 * 보낸다. 되돌린 뒤 커서를 친 "[ ] " 바로 뒤로 놓는다. 기본 Backspace(undoInputRule)보다 먼저 받는다.
 */
export const TaskInputUndo = Extension.create({
  name: "taskInputUndo",
  priority: 1000,
  addKeyboardShortcuts() {
    return {
      Backspace: () => {
        const { state } = this.editor;
        const plugin = state.plugins.find((item) => item.spec.isInputRules);
        const undoable = plugin?.getState(state);
        if (!undoable?.transform?.getMeta?.(TASK_INPUT_META)) return false;
        const cursor = undoable.from + (undoable.text?.length || 0);
        return this.editor.chain().undoInputRule().setTextSelection(cursor).run();
      },
    };
  },
});

/** 입력 규칙에서 지금 문단의 커서 앞 글자 (원자 노드는 빈칸 하나로 센다) */
const textBeforeIn = (doc, pos) => {
  const $pos = doc.resolve(pos);
  return $pos.parent.textBetween(0, $pos.parentOffset, undefined, "￼");
};

export const MarkdownInput = Extension.create({
  name: "markdownInput",
  // arrows: 치는 대로 바뀌는 화살표 (끄면 링크·그림 규칙만 남는다)
  addOptions: () => ({ arrows: true }),
  addKeyboardShortcuts() {
    return {
      "Mod-k": () => {
        const { editor } = this;
        if (!editor.isEditable || editor.state.selection.$from.parent.type.spec.code) return false;
        if (editor.isActive("link")) editor.commands.extendMarkRange("link");
        else if (editor.state.selection.empty) return true;
        // 선택이 바뀐 다음에 연다 (선택이 바뀌면 서식 메뉴가 쓰던 입력을 닫는다)
        requestAnimationFrame(() => editor.emit("wenote:edit-link"));
        return true;
      },
    };
  },
  addInputRules() {
    const { schema } = this.editor;
    const rules = (this.options.arrows ? ARROW_INPUTS : []).map(
      ({ find, text }) =>
        new InputRule({
          find,
          handler: ({ state, range }) => {
            state.tr.insertText(text, range.from, range.to);
          },
        })
    );
    if (schema.nodes.taskList && schema.nodes.taskItem) {
      rules.push(
        new InputRule({
          find: TASK_ITEM_INPUT,
          // 규칙이 넘겨준 state.tr은 규칙이 쓰는 그 트랜잭션이다 (bulletItemToTask가 그 위에 바꾼다)
          handler: ({ state, range, match }) => {
            if (!bulletItemToTask(state, range.from, range.to, (match[1] || "").toLowerCase() === "x")) return null;
            state.tr.setMeta(TASK_INPUT_META, true);
            return undefined;
          },
        })
      );
    }
    if (schema.nodes.orderedList) {
      rules.push(
        wrappingInputRule({
          find: ORDERED_PAREN_INPUT,
          type: schema.nodes.orderedList,
          getAttributes: (match) => ({ start: Number(match[1]), delimiter: ")" }),
          // 바로 위 ")" 번호 목록의 다음 번호를 치면 그 목록에 잇는다
          joinPredicate: (match, node) => node.attrs.delimiter === ")" && node.childCount + node.attrs.start === Number(match[1]),
        })
      );
    }
    if (schema.marks.link) {
      rules.push(
        new InputRule({
          find: MARKDOWN_LINK_INPUT,
          handler: ({ state, range }) => {
            const found = markdownLinkAt(textBeforeIn(state.doc, range.to));
            if (!found) return null;
            const from = range.to - found.length;
            const marks = state.doc.resolve(from + 1).marks().filter((mark) => mark.type !== schema.marks.link);
            state.tr.replaceWith(from, range.to, schema.text(found.text, [...marks, schema.marks.link.create({ href: found.href })])).removeStoredMark(schema.marks.link);
            return undefined;
          },
        })
      );
    }
    if (schema.nodes.image && schema.nodes.inlineImage) {
      rules.push(
        new InputRule({
          find: MARKDOWN_IMAGE_INPUT,
          handler: ({ state, range }) => {
            const found = markdownImageAt(textBeforeIn(state.doc, range.to));
            if (!found) return null;
            const { tr } = state;
            const from = range.to - found.length;
            const $from = tr.doc.resolve(from);
            const paragraph = $from.parent;
            const attrs = { src: found.src, alt: found.alt, title: found.title };
            // 문단에 그림 문법만 있으면 문단을 블록 그림으로 바꾸고, 커서는 아래 새 줄에 둔다.
            // 그 자리에 블록 그림이 올 수 없으면(목록 항목의 첫 줄은 문단이어야 한다) 글 속 그림으로 넣는다.
            const container = $from.node(-1);
            const index = $from.index(-1);
            const whole = paragraph.type.name === "paragraph" && $from.parentOffset === 0 && range.to === $from.end();
            // 표 칸 안 그림은 마크다운에서 칸 글자 속 그림이다 (블록 그림이면 저장할 때 빈 줄이 붙는다)
            const inCell = Boolean(container.type.spec.tableRole);
            if (whole && !inCell && container.canReplaceWith(index, index + 1, schema.nodes.image)) {
              const before = $from.before();
              tr.replaceWith(before, $from.after(), [schema.nodes.image.create(attrs), schema.nodes.paragraph.create()]);
              tr.setSelection(TextSelection.create(tr.doc, before + 2));
              return undefined;
            }
            tr.replaceWith(from, range.to, schema.nodes.inlineImage.create(attrs));
            return undefined;
          },
        })
      );
    }
    return rules;
  },
});

// 위룸 인용 입력: 줄 맨 앞 "> "·"| "는 늘 새 인용을 만든다 (11/01 위룸 요청).
// Tiptap 기본 규칙은 바로 위 블록이 인용이면 그 인용에 붙여서, 인용 밑에서 새 인용을 열 수 없었다.
// 위 인용에 이어 쓰려면 그 인용 안에서 Shift+Enter(줄바꿈)나 Enter(새 문단)를 쓴다.
// "| "는 세로 막대로 인용을 여는 사람이 많아 넣었다 (10/28 위룸 회의).
// 위룸에서만: 다른 편집기에서는 "| a | b |"로 표를 손으로 치는 사람이 있고, "> "도 오늘 전 그대로 둔다.
// 우선순위를 인용(100)보다 높여 Tiptap 기본 "> " 규칙보다 먼저 맞춘다 (확장마다 입력 규칙 플러그인이 따로 있다).
//
// 위룸: '" '(따옴표)는 인용, "> "는 토글. 토글은 그 줄의 글을 제목으로 삼고 밑에 빈 줄 하나를 펴 둔다.
// 토글이 올 수 없는 자리(목록 항목의 첫 줄·표 칸 등)에서는 "> "를 글자 그대로 둔다 (인용으로 바꾸지 않는다).
export const QuoteInput = Extension.create({
  name: "quoteInput",
  priority: 101,
  addInputRules() {
    const { schema } = this.editor;
    const quote = schema.nodes.blockquote;
    const { toggleBlock, toggleSummary, paragraph } = schema.nodes;
    const rules = quote
      ? [QUOTE_MARK_INPUT, QUOTE_BAR_INPUT].map((find) => wrappingInputRule({ find, type: quote, joinPredicate: () => false }))
      : [];
    if (toggleBlock && toggleSummary && paragraph) {
      rules.push(
        new InputRule({
          find: TOGGLE_INPUT,
          handler: ({ state, range, match }) => {
            const { tr } = state;
            const $from = tr.doc.resolve(range.from);
            const block = $from.parent;
            const container = $from.node(-1);
            const index = $from.index(-1);
            const fits =
              block.type === paragraph &&
              $from.parentOffset === 0 &&
              !container.type.spec.tableRole &&
              container.canReplaceWith(index, index + 1, toggleBlock);
            if (!fits) {
              // 기본 인용 규칙(Tiptap ">")이 이어 받지 않게 친 글자를 그대로 넣는다
              tr.insertText(match[0], range.from, range.to);
              return undefined;
            }
            const title = block.content.cut(range.to - $from.start());
            const toggle = toggleBlock.create(null, [toggleSummary.create(null, title), paragraph.create()]);
            const before = $from.before();
            tr.replaceWith(before, $from.after(), toggle);
            // 커서는 제목 맨 앞 (이어서 제목을 친다)
            tr.setSelection(TextSelection.create(tr.doc, before + 2));
            return undefined;
          },
        })
      );
    } else if (quote) {
      rules.push(wrappingInputRule({ find: QUOTE_INPUT, type: quote, joinPredicate: () => false }));
    }
    return rules;
  },
});
