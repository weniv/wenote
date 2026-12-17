// 갈라진 목록 다시 잇기 (위룸, 2026-11-13 요청 "목록 간격이 군데군데 다르다")
//
// 목록 가운데 빈 항목에서 Enter나 Backspace를 누르면 그 항목이 문단으로 풀리면서 목록이 위아래 둘로 갈라진다.
// 그 빈 문단을 Backspace로 지우면 화면에서는 처음 목록으로 돌아간 것 같지만, 실제로는 목록 둘이 맞붙은 채 남았다.
// 위룸 본문은 블록 사이를 1.6rem, 항목 사이를 0.8rem 띄우므로 그 경계만 벌어졌다. 저장할 때도 기호를 바꿔 써서
// ("-" ↔ "*", listRuns.js) 계속 둘로 남았다. 그래서 이번 편집으로 같은 종류 목록 둘이 맞붙으면 하나로 잇는다.
//
// 잇는 것: 이번 편집으로 새로 맞붙은 같은 종류 목록.
// - 사이 블록을 지우거나 옮긴 경우. 사이 블록과 함께 앞 목록의 끝 항목이나 뒤 목록의 첫 항목을 지운 경우도 포함한다.
// - 빈 줄에서 "- "·"3. "을 쳐서 위 목록으로 돌아간 경우. 그 줄이 위 목록에 붙고, 아래 목록과 맞붙는다.
// - 할 일 목록 밑에서 "[ ] "로 할 일을 만들거나, 목록 사이 빈 줄에 목록을 붙여 넣은 경우 (새로 생긴 글머리·할 일 목록)
// 잇지 않는 것
// - 새로 생긴 번호 목록. 목록 밑에서 "1. "로 번호를 새로 시작한 것은 일부러 따로 둔 것이다(markdownInput.js).
// - 편집 전부터 맞붙어 있던 목록. 기호가 다른 마크다운 목록("- 가" 다음 "* 나")은 그대로 둔다.
// - 다른 사람의 변경. 그 사람의 편집기가 이미 이었다. 여기서 또 이으면 같은 목록을 두 번 잇게 된다.
// - 종류가 다른 목록(글머리·번호·할 일). 하나로 이으려면 항목 종류를 바꿔야 한다.
// 이으면 앞 목록의 속성(번호 시작·기호)을 따른다. 뒤 목록의 번호는 앞 목록에 이어 매겨진다.
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Mapping, canJoin } from "@tiptap/pm/transform";

const LIST_TYPES = new Set(["bulletList", "orderedList", "taskList"]);
const sameKindLists = (a, b) => !!a && !!b && LIST_TYPES.has(a.type.name) && a.type === b.type;

// 다른 사람(또는 서버)의 변경: y-tiptap이 다는 메타 키 "y-sync$"(같은 이름 키가 또 생기면 "y-sync$1"…). memos.js와 같은 방식
const isRemoteChange = (tr) => Object.keys(tr.meta || {}).some((key) => /^y-sync\$/.test(key) && tr.getMeta(key)?.isChangeOrigin);

/** 문서 전체를 바꿔 끼운 거래(불러오기). 이을 대상이 아니다 */
const replacesWholeDoc = (tr) => tr.steps.some((step, index) => step.from === 0 && step.to > 0 && step.to === tr.docs[index].content.size);

/** 이번 편집이 바꾼 범위의 양 끝 (편집이 끝난 문서 기준) */
const changedEnds = (mapping) => {
  const ends = new Set();
  mapping.maps.forEach((map, index) => {
    const rest = mapping.slice(index + 1);
    map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      ends.add(rest.map(newStart, -1));
      ends.add(rest.map(newEnd, 1));
    });
  });
  return ends;
};

/**
 * 편집 뒤 목록의 안쪽 한 끝(inner)을 편집 전 문서로 거꾸로 옮겨, 그 자리가 편집 전에도 같은 종류 목록의 같은 끝이었으면
 * 그 옛 목록의 범위 { from, to }를, 아니면(새로 생긴 목록) null을 돌려준다.
 * 앞 목록은 시작으로, 뒤 목록은 끝으로 찾는다. 맞닿은 쪽(앞 목록 끝·뒤 목록 시작)은 이번 편집으로 바뀌었을 수 있다.
 */
const oldList = (oldDoc, inverse, inner, type, side) => {
  const pos = inverse.map(inner, side === "start" ? 1 : -1);
  if (pos < 0 || pos > oldDoc.content.size) return null;
  const $pos = oldDoc.resolve(pos);
  if ($pos.depth < 1 || $pos.parent.type !== type) return null;
  const atEdge = side === "start" ? $pos.parentOffset === 0 : $pos.parentOffset === $pos.parent.content.size;
  return atEdge ? { from: $pos.before(), to: $pos.after() } : null;
};

/**
 * 이번 편집으로 맞붙은 목록들의 경계 위치 (편집이 끝난 문서 기준, 큰 것부터). 없으면 빈 배열.
 * @param {import("@tiptap/pm/model").Node} oldDoc 편집 전 문서
 * @param {import("@tiptap/pm/model").Node} doc 편집 뒤 문서
 * @param {Mapping} mapping 편집 전 → 뒤 위치 대응
 */
export const rejoinPositions = (oldDoc, doc, mapping) => {
  if (!mapping.maps.length) return [];
  // 거꾸로 대응표는 맞붙은 목록을 찾았을 때만 만든다 (글자를 칠 때마다 만들지 않게)
  let inverse = null;
  const joins = new Set();
  for (const end of changedEnds(mapping)) {
    if (end < 0 || end > doc.content.size) continue;
    const $end = doc.resolve(end);
    // 바뀐 곳을 둘러싼 블록마다 그 앞뒤 경계를 본다 (목록 사이 문단을 지운 경우는 바뀐 곳이 바로 경계다)
    for (let depth = $end.depth; depth >= 0; depth -= 1) {
      const parent = $end.node(depth);
      const index = $end.index(depth);
      for (const at of [index, index + 1]) {
        if (at < 1 || at >= parent.childCount) continue;
        const before = parent.child(at - 1);
        const after = parent.child(at);
        if (!sameKindLists(before, after)) continue;
        const boundary = $end.posAtIndex(at, depth);
        if (joins.has(boundary) || !canJoin(doc, boundary)) continue;
        inverse ??= mapping.invert();
        const first = oldList(oldDoc, inverse, boundary - before.nodeSize + 1, before.type, "start");
        const second = oldList(oldDoc, inverse, boundary + after.nodeSize - 1, after.type, "end");
        // 편집 전부터 맞붙어 있던 두 목록, 또는 한 목록이 이번 편집으로 둘이 된 것은 그대로 둔다
        if (first && second && first.to >= second.from) continue;
        // 새로 생긴 번호 목록은 번호를 새로 매기려는 것이다
        if ((!first || !second) && before.type.name === "orderedList") continue;
        // 둘 다 새로 생긴 목록(붙여 넣은 목록 둘 등)은 붙여 넣은 그대로 둔다
        if (!first && !second) continue;
        joins.add(boundary);
      }
    }
  }
  return [...joins].sort((a, b) => b - a);
};

export const listRejoinKey = new PluginKey("wenoteListRejoin");

export const ListRejoin = Extension.create({
  name: "listRejoin",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: listRejoinKey,
        appendTransaction: (transactions, oldState, newState) => {
          const changed = transactions.filter((tr) => tr.docChanged);
          if (!changed.length || changed.some(isRemoteChange) || changed.some(replacesWholeDoc)) return null;
          const mapping = new Mapping();
          transactions.forEach((tr) => mapping.appendMapping(tr.mapping));
          const positions = rejoinPositions(oldState.doc, newState.doc, mapping);
          if (!positions.length) return null;
          const { tr } = newState;
          // 큰 위치부터 이어야 앞 경계 위치가 바뀌지 않는다
          positions.forEach((pos) => tr.join(pos));
          // 되돌리기 기록에 남기지 않는 편집에 붙인 잇기도 기록에 남기지 않는다
          if (changed.some((item) => item.getMeta("addToHistory") === false)) tr.setMeta("addToHistory", false);
          return tr;
        },
      }),
    ];
  },
});
