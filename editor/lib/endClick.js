// 문서 맨 아래 빈 곳을 누르면 새 줄에 쓴다.
// 마지막 블록이 문서 링크·그림·표처럼 글을 이어 쓸 수 없는 블록이어도, 그 아래를 누르면 빈 문단을 만들어 커서를 둔다.
// 마지막이 이미 빈 문단이면 그 문단으로 간다. 문서 끝의 숨은 메모(memoStore)와 떠 있는 그림은 건너뛴다.
import { TextSelection } from "@tiptap/pm/state";

const HIDDEN = new Set(["memoStore", "floatingImage"]);

/** 화면에 보이는 마지막 블록 { node, pos } (없으면 null) */
export const lastVisibleBlock = (doc) => {
  for (let index = doc.childCount - 1, pos = doc.content.size; index >= 0; index -= 1) {
    const node = doc.child(index);
    pos -= node.nodeSize;
    if (!HIDDEN.has(node.type.name)) return { node, pos };
  }
  return null;
};

// 이 자리보다 앞에 있는 숨은 메모 덩어리 { node, pos } (맨 위 블록에서만 찾는다)
const hiddenStoreBefore = (doc, before) => {
  let found = null;
  doc.forEach((node, pos) => {
    if (!found && pos < before && node.type.name === "memoStore") found = { node, pos };
  });
  return found;
};

/**
 * 마지막 블록 아래에 쓸 줄을 마련하는 트랜잭션. 마지막이 빈 문단이면 거기로 커서만 옮긴다.
 * @returns {object|null} transaction
 */
export const lineAtEnd = (state) => {
  const last = lastVisibleBlock(state.doc);
  const { tr, schema } = state;
  if (last?.node.type.name === "paragraph" && last.node.content.size === 0) {
    // 예전 문서는 숨은 메모 뒤에 빈 문단이 있다. 그 줄 맨 앞 Backspace가 메모 덩어리를 지우지 않게 덩어리를 끝으로 옮긴다
    const store = hiddenStoreBefore(state.doc, last.pos);
    if (store) {
      tr.delete(store.pos, store.pos + store.node.nodeSize).insert(tr.doc.content.size, store.node);
      return tr.setSelection(TextSelection.create(tr.doc, tr.mapping.map(last.pos) + 1));
    }
    return tr.setSelection(TextSelection.create(tr.doc, last.pos + 1));
  }
  const at = last ? last.pos + last.node.nodeSize : 0;
  tr.insert(at, schema.nodes.paragraph.create());
  return tr.setSelection(TextSelection.create(tr.doc, at + 1)).scrollIntoView();
};
