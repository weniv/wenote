// 함께 쓰기(위룸): 다른 사람이 고친 것이 들어온 거래(transaction)인지, 그 거래 뒤 내가 기억해 둔 위치가 어디로 갔는지.
// 블록 메뉴·표 메뉴·끌어 옮기기는 위치를 기억해 둔다. 남이 다른 줄에 글자를 치기만 해도 메뉴가 닫히거나
// 놓기가 조용히 무시되었다 (10/28 블록 점검). 남의 변경이면 위치를 옮겨 계속 쓴다.
//
// 남의 변경은 y-tiptap(ySyncPlugin)이 바뀐 최상위 블록 범위를 통째로 바꿔 끼우는 한 단계로 들어온다.
// 그래서 그 범위 안의 위치는 거래의 mapping으로는 '지워짐'이 된다. 그때는 바뀌기 전후 문서를 견주어
// 실제로 달라진 곳(findDiffStart·findDiffEnd)보다 앞이면 그대로, 뒤면 길이 차이만큼 옮긴다.

// @tiptap/y-tiptap의 ySyncPluginKey(new PluginKey("y-sync"))가 메타를 다는 이름. 편집기는 y-tiptap을 불러오지 않는다
const Y_SYNC_META = "y-sync$";

/** 다른 사람(또는 서버)의 변경이 들어온 거래인가 */
export const isRemoteChange = (tr) => Boolean(tr?.getMeta?.(Y_SYNC_META)?.isChangeOrigin);

/**
 * 거래 뒤 pos(노드 시작 위치)가 간 곳. 그 노드가 지워졌거나 바뀐 범위에 걸쳐 알 수 없으면 null.
 * assoc: 위치에 무언가 끼워 넣어졌을 때 어느 쪽에 붙을지 (1이면 끼운 것 뒤로)
 */
export const mapThroughChange = (tr, pos, assoc = 1) => {
  if (pos == null) return null;
  if (!tr.docChanged) return pos;
  const result = tr.mapping.mapResult(pos, assoc);
  if (!result.deleted) return result.pos;
  if (!isRemoteChange(tr)) return null;
  const before = tr.before;
  const after = tr.doc;
  const start = before.content.findDiffStart(after.content);
  if (start == null) return pos;
  const end = before.content.findDiffEnd(after.content);
  if (!end) return pos;
  let { a: endA, b: endB } = end;
  // 같은 내용이 되풀이되면 끝이 시작보다 앞에 잡힌다 (prosemirror-view와 같게 맞춘다)
  const overlap = start - Math.min(endA, endB);
  if (overlap > 0) {
    endA += overlap;
    endB += overlap;
  }
  const size = pos < before.content.size ? before.nodeAt(pos)?.nodeSize || 0 : 0;
  // 바뀐 곳이 노드 앞: 길이 차이만큼 옮긴다
  if (endA <= pos) return pos + (endB - endA);
  // 노드 뒤, 또는 노드 안 글(경계를 넘지 않음): 그대로
  if (start >= pos + size || (start > pos && endA < pos + size)) return pos;
  // 노드 경계에 걸쳐 바뀌었다 (노드가 지워졌거나 다른 노드와 합쳐짐)
  return null;
};

/**
 * 편집기 "transaction" 사건({ transaction, appendedTransactions }) 뒤 노드 위치. 노드가 지워졌으면 null.
 * 플러그인이 덧붙인 거래(appendTransaction)까지 차례로 옮긴다.
 */
export const mapNodeThroughEvent = ({ transaction, appendedTransactions = [] }, pos) => {
  let mapped = pos;
  for (const tr of [transaction, ...appendedTransactions]) {
    mapped = mapThroughChange(tr, mapped);
    if (mapped === null) return null;
  }
  const doc = (appendedTransactions.at(-1) || transaction).doc;
  return mapped < doc.content.size && doc.nodeAt(mapped) ? mapped : null;
};
