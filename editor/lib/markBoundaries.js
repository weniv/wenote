// 줄 끝 인라인 코드·키보드 키 다음에 Enter를 치면 새 줄에서는 그 서식을 이어 가지 않는다
//
// Tiptap은 Enter(블록 나누기)에서 커서 자리 서식을 새 줄로 넘긴다(keepMarks). 굵게·기울임은 이어 쓰는 편이 자연스럽지만
// `코드`·<kbd>키</kbd>로 끝난 줄에서 Enter를 치면 다음 줄 글이 모두 코드가 되어 매번 서식을 꺼야 했다.
// 블록 끝에서 다음 블록 맨 앞으로 커서가 옮겨 간 문서 변경(=Enter)일 때만 그 두 서식을 뺀다.
// 빈 줄에서 일부러 코드 서식을 켠 것(Ctrl+E)은 문서가 바뀌지 않으므로 건드리지 않는다.
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";

const STOP_MARKS = new Set(["code", "kbd"]);

/**
 * 블록 나누기 뒤 넘어온 서식에서 코드·키보드 키를 뺀 트랜잭션. 뺄 것이 없으면 null.
 * @param {import("@tiptap/pm/state").EditorState} oldState
 * @param {import("@tiptap/pm/state").EditorState} newState
 */
export const stopCodeMarksAfterSplit = (oldState, newState) => {
  const stored = newState.storedMarks;
  if (!stored?.some((mark) => STOP_MARKS.has(mark.type.name))) return null;
  const before = oldState.selection.$from;
  const after = newState.selection.$from;
  const wasAtEnd = oldState.selection.empty && before.parent.isTextblock && before.parentOffset === before.parent.content.size;
  const isAtNewStart = newState.selection.empty && after.parent.isTextblock && after.parentOffset === 0 && after.pos > before.pos;
  if (!wasAtEnd || !isAtNewStart || newState.doc.eq(oldState.doc)) return null;
  return newState.tr.setStoredMarks(stored.filter((mark) => !STOP_MARKS.has(mark.type.name)));
};

export const StopCodeOnEnter = Extension.create({
  name: "stopCodeOnEnter",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("stopCodeOnEnter"),
        appendTransaction: (transactions, oldState, newState) =>
          transactions.some((tr) => tr.docChanged) ? stopCodeMarksAfterSplit(oldState, newState) : null,
      }),
    ];
  },
});
