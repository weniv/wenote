// 블록 끌어 옮기기: 끌고 있는 블록을 놓을 수 있는 자리를 찾고, 옮기는 트랜잭션을 만든다.
// 화면(DOM)을 모르는 부분만 여기 둔다. 마우스·미리보기·파란 막대는 components/blockDrag.js가 한다.
//
// 행(row): 끌어 옮기는 단위. 상자(문서·인용·콜아웃) 안의 블록과 목록 항목이다. 목록 자체는 행이 아니다.
// 틈(gap): 화면에서 위아래로 붙은 두 행 사이. 한 틈에도 넣을 수 있는 깊이가 여럿이다.
//   예) '연동'(목록의 마지막 항목)과 '## 할 일' 사이
//     - 하위: '연동' 안에 새 목록을 만들어 넣는다
//     - 병렬: '연동' 바로 뒤, 같은 목록의 항목으로 넣는다
//     - 바깥: 목록이 끝난 뒤 문단으로 넣는다 (목록 밖)
//   어느 깊이인지는 기준 막대(보통 병렬)에서 끄는 블록을 얼마나 안쪽·바깥으로 밀었는지로 고른다 (pickDepth).
//
// 목록에 넣을 때는 그 목록의 항목 종류로 바꾸고(글머리·번호 ↔ 할 일), 목록 밖에 넣는 항목은 항목을 풀어 문단으로 둔다.
// 목록 바로 뒤에 같은 종류의 새 목록을 따로 만들지 않는다. 마크다운에서 붙은 두 목록은 하나의 '띄운 목록'으로 읽혀
// 줄 간격이 갑자기 넓어지기 때문이다.
import { Fragment } from "@tiptap/pm/model";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { withoutMemoMarks } from "./memos";

export const LIST_TYPES = new Set(["bulletList", "orderedList", "taskList"]);
export const ITEM_TYPES = new Set(["listItem", "taskItem"]);
/** 안의 블록이 각각 행이 되는 상자 (하위 페이지 카드 묶음은 안의 페이지 블록이, 그림 줄은 안의 그림이 행이다) */
export const CONTAINER_TYPES = new Set(["doc", "blockquote", "directiveContainer", "subpageCards", "imageRow"]);
/** 그림 줄 (bookSyntax.js ImageRow): 그림만 나란히. 위아래 틈으로는 넣지 않고 옆에 놓기(moveImageBeside)로만 넣는다 */
export const IMAGE_ROW = "imageRow";
/** 한 줄에 놓는 그림 수 (더 많으면 너무 작아진다) */
export const IMAGE_ROW_MAX = 4;
/**
 * 단 나누기 바깥 상자인가 (blockCatalog.js columnsContent: :::div{.columns} 안에 단마다 :::div{.column}).
 * 단들은 옆으로 나란해서 문서 순서와 화면 높이 순서가 다르다 (끌어 옮기기·핸들 자리가 단마다 따로 잰다)
 */
export const isColumnsBox = (node) => node?.type?.name === "directiveContainer" && /(^|\s|\{)\.columns(?=[\s}])/.test(node.attrs.attrs || "");

/**
 * 위치를 감싼 단들 (바깥부터). 단 나누기 상자 안에 단 나누기가 또 있으면 겹친 만큼 나온다.
 * @returns {{ columns: number, column: number }[]} 단 나누기 상자 위치와 그 안의 단 위치
 */
export const columnsAround = (doc, pos) => {
  const $pos = doc.resolve(pos);
  const found = [];
  for (let depth = 1; depth <= $pos.depth; depth += 1) {
    if (isColumnsBox($pos.node(depth - 1)) && depth - 1 >= 1) found.push({ columns: $pos.before(depth - 1), column: $pos.before(depth) });
  }
  return found;
};
/** 하위 페이지 카드 묶음 (bookSyntax.js SubpageCards): 페이지 블록(링크 하나뿐인 문단)만 받고, 비어도 지우지 않는다 */
const CARDS = "subpageCards";
const isLinkParagraph = (node) =>
  node?.type?.name === "paragraph" && node.childCount === 1 && node.firstChild.isText && node.firstChild.marks.some((mark) => mark.type.name === "link");

const isList = (node) => !!node && LIST_TYPES.has(node.type.name);
const isItem = (node) => !!node && ITEM_TYPES.has(node.type.name);
const isContainer = (node) => !!node && CONTAINER_TYPES.has(node.type.name);
const isCards = (node) => node?.type?.name === CARDS;

/**
 * 문서의 행 (문서 순서). 목록 항목은 항목 하나가 행이고, 그 안의 하위 목록 항목도 각각 행이다.
 * 인용·콜아웃처럼 안에 블록을 담는 상자는 상자가 아니라 안의 블록이 행이다.
 * @returns {{ pos: number, node: object, depth: number }[]}
 */
export const rowsOf = (doc) => {
  const rows = [];
  const visitList = (list, listPos, depth) => {
    list.forEach((item, offset) => {
      const pos = listPos + 1 + offset;
      rows.push({ pos, node: item, depth });
      item.forEach((child, childOffset) => {
        if (isList(child)) visitList(child, pos + 1 + childOffset, depth + 1);
      });
    });
  };
  const visit = (container, start, depth) => {
    container.forEach((child, offset) => {
      const pos = start + offset;
      if (isList(child)) visitList(child, pos, depth);
      else if (isContainer(child) && child.childCount) visit(child, pos + 1, depth + 1);
      else if (child.type.name !== "memoStore") rows.push({ pos, node: child, depth });
    });
  };
  visit(doc, 0, 0);
  return rows;
};

/** 행을 끌어 옮길 때 함께 옮기는 범위 (항목은 하위 항목까지) */
export const rowRange = (doc, pos) => {
  const node = doc.nodeAt(pos);
  return { from: pos, to: pos + node.nodeSize };
};

/** 목록 종류에 맞는 항목 노드 종류 */
const itemTypeFor = (schema, listTypeName) => (listTypeName === "taskList" ? schema.nodes.taskItem : schema.nodes.listItem);

/**
 * 끈 노드를 parentType(넣을 자리의 상위 노드 종류) 안에 넣을 모양으로 바꾼다. 넣을 수 없으면 null.
 * - 목록: 그 목록의 항목으로 (할 일 ↔ 글머리 항목 바꾸기, 문단은 항목으로 감싸기)
 * - 상자(문서·인용·콜아웃): 항목이면 풀어서 안의 블록(문단, 하위 목록)으로
 */
export const convertForParent = (schema, node, parentTypeName) => {
  if (parentTypeName === IMAGE_ROW) return null;
  // 카드 묶음에는 페이지 블록만 (목록 항목에 든 페이지 블록 한 줄도 풀어서 받는다)
  if (parentTypeName === CARDS) {
    if (isLinkParagraph(node)) return Fragment.from(node);
    if (isItem(node) && node.childCount === 1 && isLinkParagraph(node.firstChild)) return Fragment.from(node.firstChild);
    return null;
  }
  if (LIST_TYPES.has(parentTypeName)) {
    const itemType = itemTypeFor(schema, parentTypeName);
    if (isItem(node)) {
      if (node.type === itemType) return Fragment.from(node);
      const attrs = itemType.name === "taskItem" ? { checked: false } : null;
      return Fragment.from(itemType.create(attrs, node.content));
    }
    if (node.type.name === "paragraph") return Fragment.from(itemType.create(itemType.name === "taskItem" ? { checked: false } : null, node));
    return null;
  }
  if (isItem(node)) return node.content;
  return Fragment.from(node);
};

/** pos 바로 앞(같은 상위 안)의 노드 */
const parentAt = (doc, pos) => doc.resolve(pos).parent;

/**
 * 틈(above 행 아래, below 행 위)에 끈 행(source)을 넣을 수 있는 자리들. 얕은 것부터 깊은 것 순서.
 * @param {object} doc
 * @param {{ above: number|null, below: number|null }} gap 행 위치 (없으면 null)
 * @param {number} source 끄는 행 위치
 * @returns {{ pos: number, kind: "child"|"sibling"|"outside", depth: number, parentType: string, newList?: string, alignPos?: number, noop: boolean }[]}
 *   pos: 넣을 위치. newList가 있으면 그 종류의 목록을 새로 만들어 넣는다 (하위 목록이 없던 항목 안).
 *   depth: 들여쓰기 깊이 (화면에서 왼쪽 끝을 고를 때 쓴다). alignPos: 그 깊이의 글 시작을 잴 이웃 노드 위치.
 *   noop: 놓아도 문서가 바뀌지 않는 자리 (원래 자리)
 */
export const dropCandidates = (doc, { above, below }, source) => {
  const schema = doc.type.schema;
  const sourceNode = doc.nodeAt(source);
  const sourceEnd = source + sourceNode.nodeSize;
  const sourceParent = parentAt(doc, source);
  const candidates = [];
  const seen = new Set();
  const aboveDepth = above === null ? null : doc.resolve(above).depth;

  const push = (pos, parent, extra = {}) => {
    // 끄는 블록 안으로는 넣지 못한다
    if (pos > source && pos < sourceEnd) return;
    // 단 나누기 상자에는 단만 둔다 (단과 단 사이에 놓으면 단 밖에 블록이 떨어져 단 모양이 깨졌다)
    if (isColumnsBox(parent)) return;
    const parentType = extra.newList || parent.type.name;
    if (!convertForParent(schema, sourceNode, parentType)) return;
    const key = `${pos}:${extra.newList || ""}`;
    if (seen.has(key)) return;
    seen.add(key);
    const depth = extra.depth ?? doc.resolve(pos).depth;
    const kind =
      extra.kind ||
      (aboveDepth === null ? "sibling" : depth > aboveDepth ? "child" : depth === aboveDepth ? "sibling" : "outside");
    const noop = !extra.newList && parent === sourceParent && (pos === source || pos === sourceEnd);
    candidates.push({ pos, kind, depth, parentType, newList: extra.newList, alignPos: extra.alignPos, noop });
  };

  // 빈 카드 묶음: 묶음 자체가 행이라 안쪽 자리를 따로 둔다 (위·아래 어느 쪽에서 다가와도 '하위'로 넣을 수 있다)
  for (const edge of [above, below]) {
    const edgeNode = edge === null ? null : doc.nodeAt(edge);
    if (isCards(edgeNode) && !edgeNode.childCount && edge !== source) push(edge + 1, edgeNode, { kind: "child", depth: doc.resolve(edge).depth + 1 });
  }
  if (above !== null) {
    const aboveNode = doc.nodeAt(above);
    const $above = doc.resolve(above);
    // 아래 행이 위 항목의 하위 항목이면 이 틈은 위 항목 '안'이다 (위 항목 뒤나 목록 밖은 화면에서 이 틈이 아니다)
    const belowInside = below !== null && below > above && below < above + aboveNode.nodeSize;
    // 하위: 위 항목 안으로. 이미 하위 목록이 있으면 그 첫 항목 앞이다.
    if (isItem(aboveNode)) {
      let childList = null;
      aboveNode.forEach((child, offset) => {
        if (!childList && isList(child)) childList = { node: child, pos: above + 1 + offset };
      });
      if (childList) push(childList.pos + 1, childList.node, { kind: "child" });
      else push(above + aboveNode.nodeSize - 1, aboveNode, { kind: "child", newList: $above.parent.type.name, depth: $above.depth + 2 });
    }
    if (!belowInside) {
      // 병렬: 위 행 바로 뒤
      push(above + aboveNode.nodeSize, $above.parent);
      // 바깥: 위 행이 상위의 마지막이면, 상위가 끝난 뒤 자리들 (한 단계씩). 항목 안(문단 사이)에는 넣지 않는다.
      let $pos = $above;
      while ($pos.depth > 0 && $pos.index() === $pos.parent.childCount - 1) {
        const parentPos = $pos.before();
        const $parent = doc.resolve(parentPos);
        if (isList($parent.parent) || isContainer($parent.parent)) push(parentPos + $pos.parent.nodeSize, $parent.parent);
        $pos = $parent;
      }
    }
  }
  if (below !== null) {
    const $below = doc.resolve(below);
    push(below, $below.parent);
    // 아래 행이 상위의 첫째면, 상위 앞 자리들 (위 행이 없거나 위 행이 그 상위 밖에 있을 때)
    let $pos = $below;
    while ($pos.depth > 0 && $pos.index() === 0) {
      const parentPos = $pos.before();
      if (above !== null && above > parentPos) break;
      const $parent = doc.resolve(parentPos);
      if (isList($parent.parent) || isContainer($parent.parent)) push(parentPos, $parent.parent);
      $pos = $parent;
    }
  }
  return candidates.sort((a, b) => a.depth - b.depth);
};

/**
 * 한 틈의 여러 깊이 중 하나를 고른다. 화면에 보이는 막대를 기준으로 한다.
 * 기준 막대(pivot)에서 시작해, 끄는 블록의 글 시작(ref)이 지금 막대의 시작보다 step 넘게 안쪽이면 한 단계 안(하위)으로,
 * step 넘게 바깥이면 한 단계 바깥으로 간다. 들여쓰기 폭이 깊이마다 달라도(할 일 목록 ↔ 문단 등) 미는 거리는 같다.
 * @param {{ x: number }[]} options 막대 시작 x가 작은(얕은) 것부터
 * @param {number} pivot 기준 막대 번호
 * @param {number} ref 끄는 블록의 글 시작 x
 * @param {number} step 한 단계 옮기려고 막대 시작을 넘어야 하는 거리
 */
export const pickDepth = (options, pivot, ref, step) => {
  let index = pivot;
  while (index + 1 < options.length && ref > options[index].x + step) index += 1;
  if (index === pivot) while (index > 0 && ref < options[index].x - step) index -= 1;
  return options[index];
};

/** 노드를 하위까지 새 객체로 다시 만든다 (내용 검사 없이 그대로) */
export const freshNode = (node) => {
  if (node.isText) return node.type.schema.text(node.text, node.marks);
  const children = [];
  node.forEach((child) => children.push(freshNode(child)));
  return node.type.create(node.attrs, Fragment.fromArray(children), node.marks);
};

/**
 * 복제본으로 넣을 블록: 하위까지 새 객체로 만들고 메모 표시를 뺀다 (Ctrl+D·블록 메뉴 '복제'·Alt+끌기 복제가 같다).
 * 같은 노드 객체를 한 번 더 넣으면 함께 쓰는 문서에서 Yjs에 끝없이 다시 쓰였다 (blockKeys.js duplicateContent).
 */
export const copyOfBlock = (node) => withoutMemoMarks(Fragment.from(freshNode(node))).firstChild;

/**
 * source 행을 candidate 자리로 옮기는 트랜잭션. 옮길 수 없거나 바뀌지 않으면 null.
 * 원래 자리의 목록·상자가 비면 그것도 지운다.
 * copy: 옮기지 않고 복제본을 그 자리에 넣는다 (Alt를 누른 채 끌기, 디자인 도구처럼). 원래 자리 바로 앞뒤(noop)에도 넣는다.
 */
export const moveBlock = (state, source, candidate, { copy = false } = {}) => {
  if (!candidate || (candidate.noop && !copy)) return null;
  const { doc, schema } = state;
  const original = doc.nodeAt(source);
  if (!original) return null;
  const node = copy ? copyOfBlock(original) : original;
  const content = candidate.newList
    ? Fragment.from(schema.nodes[candidate.newList].create(null, convertForParent(schema, node, candidate.newList)))
    : convertForParent(schema, node, candidate.parentType);
  if (!content) return null;
  if (copy) {
    const tr = state.tr;
    try {
      tr.insert(candidate.pos, content);
      tr.doc.check();
    } catch {
      return null;
    }
    tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(candidate.pos + 1, tr.doc.content.size))));
    return tr;
  }
  // 지울 범위: 이 행만 담은 목록·상자는 함께 지운다 (빈 목록이 남지 않게)
  let from = source;
  let to = source + node.nodeSize;
  let $from = doc.resolve(from);
  while ($from.depth > 0 && $from.parent.childCount === 1 && !isCards($from.parent) && (isList($from.parent) || ($from.parent.type.name !== "doc" && isContainer($from.parent)))) {
    from = $from.before();
    to = $from.after();
    $from = doc.resolve(from);
  }
  const tr = state.tr;
  // 넣을 자리가 지울 범위 안이면(원래 자리의 빈 목록 안 등) 지운 자리에 넣는다
  const insertPos = candidate.pos > from && candidate.pos < to ? null : candidate.pos;
  if (insertPos === null) return null;
  tr.delete(from, to);
  const at = tr.mapping.map(insertPos, -1);
  try {
    tr.insert(at, content);
    tr.doc.check();
  } catch {
    return null;
  }
  tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(at + 1, tr.doc.content.size))));
  return tr;
};

/**
 * 그림 줄을 바로잡는다: 그림이 한 장만 남은 줄은 풀어 보통 그림으로, 빈 줄은 지운다. 바꿨으면 true.
 * 그림을 빼 간 뒤(끌어 옮기기·지우기·함께 쓰는 사람의 변경) ImageRow가 부른다.
 */
export const fixImageRows = (tr, ranges = null) => {
  const lone = [];
  const seen = new Set();
  const visit = (node, pos) => {
    if (node.type.name === IMAGE_ROW) {
      if (node.childCount < 2 && !seen.has(pos)) {
        seen.add(pos);
        lone.push({ pos, node });
      }
      return false;
    }
    return true;
  };
  // ranges가 있으면 그 범위에 걸친 블록만 본다 (글자마다 문서 전체를 훑지 않게, 3,000블록에서 글자당 약 1ms)
  if (ranges) {
    for (const [from, to] of ranges) tr.doc.nodesBetween(from, to, visit);
    lone.sort((a, b) => a.pos - b.pos);
  } else tr.doc.descendants(visit);
  // 뒤에서부터 (앞 자리가 흔들리지 않게)
  for (const { pos, node } of lone.reverse()) {
    if (node.childCount) tr.replaceWith(pos, pos + node.nodeSize, node.content);
    else tr.delete(pos, pos + node.nodeSize);
  }
  return lone.length > 0;
};

/**
 * 이번에 함께 적용된 거래들(appendTransaction의 transactions)이 바꾼 자리를 마지막 문서의 [from, to] 목록으로 (앞뒤 한 칸 넓혀).
 * 단계가 아주 많으면(붙여넣기·함께 쓰는 사람의 큰 변경) null — 그때는 문서 전체를 본다.
 */
export const changedRangesOf = (transactions, size, limit = 200) => {
  const ranges = [];
  let steps = 0;
  for (let t = 0; t < transactions.length; t += 1) {
    const tr = transactions[t];
    if (!tr.docChanged) continue;
    const { maps } = tr.mapping;
    steps += maps.length;
    if (steps > limit) return null;
    const add = (index, start, end) => {
      let from = start;
      let to = end;
      for (let j = index + 1; j < maps.length; j += 1) {
        from = maps[j].map(from, -1);
        to = maps[j].map(to, 1);
      }
      for (let k = t + 1; k < transactions.length; k += 1) {
        from = transactions[k].mapping.map(from, -1);
        to = transactions[k].mapping.map(to, 1);
      }
      ranges.push([Math.max(0, from - 1), Math.min(size, Math.max(from, to) + 1)]);
    };
    maps.forEach((map, index) => {
      map.forEach((_oldStart, _oldEnd, newStart, newEnd) => add(index, newStart, newEnd));
      const step = tr.steps[index];
      // 감싸기·풀기(ReplaceAroundStep)는 자리표에 앞뒤 끝만 남으므로 단계가 다룬 범위 전체를, 표시 단계(AddMarkStep 등)도 그 범위를
      if (typeof step?.from === "number" && typeof step?.to === "number") add(index, map.map(step.from, -1), map.map(step.to, 1));
      // 자리를 옮기지 않는 단계(AttrStep 등 노드 속성만 바꿈)는 그 노드 자리를
      if (typeof step?.pos === "number") add(index, step.pos, step.pos + 1);
    });
  }
  return ranges;
};

/**
 * source 그림을 target 그림의 옆(side: "left"|"right")에 놓는 트랜잭션 (그림 나란히 놓기). 놓을 수 없거나 바뀌지 않으면 null.
 * - target이 그림 줄 안이면 그 줄의 그 자리에 넣는다 (같은 줄 안에서는 순서만 바꾼다). 줄이 꽉 찼으면(IMAGE_ROW_MAX) 넣지 않는다.
 * - 아니면 target과 source를 담은 새 그림 줄로 target을 바꾼다.
 * source가 있던 줄에 한 장만 남으면 그 줄은 푼다. 옮긴 그림을 골라 둔다.
 */
export const moveImageBeside = (state, source, { target, side }) => {
  const { doc, schema } = state;
  const node = doc.nodeAt(source);
  const targetNode = doc.nodeAt(target);
  if (!schema.nodes[IMAGE_ROW] || node?.type.name !== "image" || targetNode?.type.name !== "image" || source === target) return null;
  const $target = doc.resolve(target);
  const inRow = $target.parent.type.name === IMAGE_ROW;
  const sameRow = inRow && doc.resolve(source).parent === $target.parent && doc.resolve(source).start() === $target.start();
  if (inRow && !sameRow && $target.parent.childCount >= IMAGE_ROW_MAX) return null;
  const at = side === "left" ? target : target + targetNode.nodeSize;
  // 이미 그 자리 (같은 줄에서 바로 옆으로 놓음)
  if (sameRow && (at === source || at === source + node.nodeSize)) return null;
  const tr = state.tr;
  tr.delete(source, source + node.nodeSize);
  let placed;
  if (inRow) {
    placed = tr.mapping.map(at, side === "left" ? -1 : 1);
    tr.insert(placed, node);
  } else {
    const from = tr.mapping.map(target);
    const pair = side === "left" ? [node, targetNode] : [targetNode, node];
    tr.replaceWith(from, from + targetNode.nodeSize, schema.nodes[IMAGE_ROW].create(null, pair));
    placed = from + 1 + (side === "left" ? 0 : targetNode.nodeSize);
  }
  try {
    tr.doc.check();
  } catch {
    return null;
  }
  // 옮긴 그림이 있던 줄을 풀면 자리가 바뀐다. 푼 단계만큼 옮긴 그림 자리를 따라간다
  const stepsBefore = tr.mapping.maps.length;
  fixImageRows(tr);
  placed = tr.mapping.slice(stepsBefore).map(placed, 1);
  if (tr.doc.nodeAt(placed)?.type.name === "image") tr.setSelection(NodeSelection.create(tr.doc, placed));
  return tr;
};
