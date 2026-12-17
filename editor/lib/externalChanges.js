// 다른 프로그램(AI 연결 등)이 파일을 고쳤을 때 편집기에 들이는 법.
// 예전에는 문서를 통째로 다시 불러오며 되돌리기 이력을 비웠다. 그래서 AI가 고친 것을 Ctrl+Z로 되돌릴 수 없었고
// 사람이 앞서 고친 이력까지 사라졌다. 이제 바뀐 최상위 블록만 바꿔 끼우는 거래 하나로 들이고 이력에 남긴다.
//
// 무손실 왕복(고치지 않은 블록은 지금 파일의 표기 그대로)은 대응표(baseline)가 지킨다.
// - 들인 뒤에는 새 파일의 대응표를 쓴다. 그 뒤 사람이 손으로 고치거나 지워도(되돌리기가 아니면) 늘 이 대응표다.
// - 되돌리기·다시 실행으로 문서가 들이기 전·뒤의 모양으로 돌아가면, 그때의 대응표로 바꾼다(createExternalHistory).
//   그래서 되돌린 뒤 저장하면 AI가 고치기 전 파일과 바이트가 같고, 손으로 고친 것은 고친 블록만 바뀐다.
//   (예전에는 대응표 여럿 중 블록을 가장 많이 아는 것을 골라, 손으로 AI의 블록을 지우면 손대지 않은 빈 줄까지
//   AI 이전 표기로 돌아갔다. 11/11 검토 7번)
import { closeHistory, isHistoryTransaction } from "@tiptap/pm/history";
import { editorDocToMarkdown, markdownToEditorDoc, markdownToLoadedDoc, rekeyBaseline } from "./markdownBlocks";

/**
 * 지금 문서(before 마크다운을 담은)를 새 마크다운으로 바꾸는 거래를 만든다. 확인이 안 되면 null.
 * 확인: 바꾸기 전 문서를 바꾸기 전 대응표로 쓰면 before가, 바꾼 뒤 문서를 새 대응표로 쓰면 markdown이 그대로 나와야 한다.
 * @param {import("@tiptap/pm/state").EditorState} state
 * @param {string} markdown 다른 프로그램이 쓴 새 파일 내용
 * @param {string} before 지금 문서의 마크다운 (저장한 파일과 같아야 한다: 고친 내용이 없을 때만 부른다)
 * @param {import("@tiptap/markdown").MarkdownManager} manager
 * @param {object|null} [currentBaseline] 지금 쓰는 대응표 (before를 만든 것). 맞으면 그대로 바꾸기 전 대응표로 쓴다
 * @returns {{ tr, baseline, previous, loaded, undoable: boolean } | null}
 *   undoable: 바뀐 블록이 있어 되돌릴 단계가 생기는지 (빈 줄·표기만 바뀌면 블록이 같아 단계가 없다)
 */
export const externalChangeTransaction = (state, markdown, before, manager, currentBaseline = null) => {
  if (typeof markdown !== "string" || typeof before !== "string") return null;
  const { schema } = state;
  const currentJson = state.doc.toJSON();
  let previous = currentBaseline && editorDocToMarkdown(currentJson, manager, currentBaseline) === before ? currentBaseline : null;
  if (!previous) {
    previous = rekeyBaseline(markdownToEditorDoc(before, manager).baseline, currentJson);
    if (editorDocToMarkdown(currentJson, manager, previous) !== before) return null;
  }
  const loaded = markdownToLoadedDoc(markdown, manager, schema);
  let next;
  try {
    next = schema.nodeFromJSON(loaded.doc);
  } catch {
    return null;
  }
  const current = state.doc;
  let start = 0;
  const shortest = Math.min(current.childCount, next.childCount);
  while (start < shortest && current.child(start).eq(next.child(start))) start += 1;
  let endCurrent = current.childCount;
  let endNext = next.childCount;
  while (endCurrent > start && endNext > start && current.child(endCurrent - 1).eq(next.child(endNext - 1))) {
    endCurrent -= 1;
    endNext -= 1;
  }
  let from = 0;
  for (let index = 0; index < start; index += 1) from += current.child(index).nodeSize;
  let to = from;
  for (let index = start; index < endCurrent; index += 1) to += current.child(index).nodeSize;
  const nodes = [];
  for (let index = start; index < endNext; index += 1) nodes.push(next.child(index));
  const tr = closeHistory(state.tr);
  if (from !== to || nodes.length) tr.replaceWith(from, to, nodes);
  tr.setMeta("wenote:external", true);
  const afterJson = state.apply(tr).doc.toJSON();
  const baseline = rekeyBaseline(loaded.baseline, afterJson);
  if (editorDocToMarkdown(afterJson, manager, baseline) !== markdown) return null;
  return { tr, baseline, previous, loaded, undoable: tr.steps.length > 0 };
};

/**
 * 들인 변경들을 기억해, 되돌리기·다시 실행으로 그 앞뒤 모양이 되면 맞는 대응표를 알려 준다.
 * 되돌리기가 아닌 거래(손으로 고침)에서는 대응표를 바꾸지 않는다.
 */
export const createExternalHistory = () => {
  let entries = [];
  const keyOf = (doc) => JSON.stringify(doc.toJSON());
  return {
    /** 들이기 전 문서·대응표와 들인 뒤 문서·대응표 */
    push: ({ beforeDoc, before, afterDoc, after }) => {
      entries = [...entries, { beforeKey: keyOf(beforeDoc), before, afterKey: keyOf(afterDoc), after }].slice(-20);
    },
    clear: () => {
      entries = [];
    },
    /** 거래 뒤에 쓸 대응표. 바꿀 것이 없으면 null */
    baselineAfter: (tr) => {
      if (!entries.length || !tr.docChanged || !isHistoryTransaction(tr)) return null;
      const key = keyOf(tr.doc);
      // 되돌리기는 들이기 전 모양을, 다시 실행은 들인 뒤 모양을 먼저 찾는다 (같은 모양이 이력에 두 번 나올 때 바른 쪽을 고르게)
      const redo = Boolean(tr.getMeta("history$")?.redo);
      const order = redo ? ["after", "before"] : ["before", "after"];
      for (const side of order) {
        for (let index = entries.length - 1; index >= 0; index -= 1) {
          if (entries[index][`${side}Key`] === key) return entries[index][side];
        }
      }
      return null;
    },
  };
};
