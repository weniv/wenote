// 블록 끌어 옮기기 화면: 핸들(⋮⋮)을 누른 채 끌면 블록 전체가 마우스를 따라 움직이고,
// 놓을 자리에 파란 막대와 "하위·병렬·바깥" 이름표를 띄운다. 자리 계산과 옮기기는 lib/blockMove.js가 한다.
//
// 브라우저 기본 끌어놓기(draggable)는 끄는 그림이 늘 반투명하고 자리를 고를 수 없어 쓰지 않는다.
// 끄는 동안 원래 블록은 흐리게 두고, 블록을 복제한 미리보기를 본문과 같은 서식으로 띄운다.
// 들여쓰기 깊이는 보이는 막대를 기준으로 고른다: 미리보기를 기준 막대(보통 병렬)의 시작에 붙이고,
// 미리보기의 글 시작이 막대 시작을 넘어 바깥으로 나가면 바깥, 막대 안쪽으로 들어가면 하위다.
import { columnsAround, dropCandidates, IMAGE_ROW, IMAGE_ROW_MAX, ITEM_TYPES, LIST_TYPES, moveBlock, moveImageBeside, pickDepth, rowsOf } from "../lib/blockMove";
import { moveRows, topMostRows } from "../lib/blockSelection";
import { mapNodeThroughEvent } from "../lib/remoteChanges";
import { BLOCK_DUPLICATE_META } from "../lib/blockKeys";

// 이만큼 움직이기 전에는 끌기가 아니라 누르기다 (블록 메뉴)
const DRAG_THRESHOLD = 4;
// 화면 위·아래 끝에서 이만큼 안쪽이면 저절로 스크롤한다
const SCROLL_EDGE = 56;
const LABELS = { child: "하위", sibling: "병렬", outside: "바깥" };
// 막대 시작에서 이만큼 넘게 안쪽으로 밀면 하위, 바깥으로 빼면 바깥 (들여쓰기 한 단계의 절반쯤)
const DEPTH_STEP = 14;
// 그림을 다른 그림의 왼쪽·오른쪽 끝 이만큼(그림 폭에 대한 비율) 안에 놓으면 옆에 나란히 놓는다 (그림 줄)
const SIDE_ZONE = 0.3;
const SIDE_GUTTER = 48;

/** 행의 화면 자리. 목록 항목은 하위 항목을 뺀 자기 줄(첫 블록)만, 왼쪽은 글 시작이다 */
export const rowBox = (view, pos) => {
  const node = view.state.doc.nodeAt(pos);
  const dom = view.nodeDOM(pos);
  if (!node || !(dom instanceof HTMLElement)) return null;
  const rect = dom.getBoundingClientRect();
  if (ITEM_TYPES.has(node.type.name)) {
    const first = view.nodeDOM(pos + 1);
    const own = first instanceof HTMLElement ? first.getBoundingClientRect() : rect;
    return { top: rect.top, bottom: own.bottom, left: own.left, right: rect.right, dom };
  }
  return { top: rect.top, bottom: rect.bottom, left: rect.left, right: rect.right, dom };
};

/** 스크롤되는 가장 가까운 상위 요소 */
export const scrollParentOf = (element) => {
  for (let node = element.parentElement; node; node = node.parentElement) {
    const { overflowY } = window.getComputedStyle(node);
    if (/(auto|scroll)/.test(overflowY) && node.scrollHeight > node.clientHeight) return node;
  }
  return document.scrollingElement || document.documentElement;
};

/** 끄는 블록의 미리보기: 본문 서식을 받도록 본문(view.dom)과 같은 클래스로 감싸 표면(.mdRenderer) 안에 띄운다 */
const createGhost = (view, surface, pos, box) => {
  const node = view.state.doc.nodeAt(pos);
  const source = view.nodeDOM(pos);
  const wrapper = document.createElement("div");
  // 본문 서식(.wmde-markdown 등)만 받는다. ProseMirror 클래스는 자리(position)를 바꾸므로 뺀다.
  wrapper.className = `${[...view.dom.classList].filter((name) => !name.startsWith("ProseMirror")).join(" ")} block-drag-ghost`;
  wrapper.removeAttribute("contenteditable");
  wrapper.setAttribute("aria-hidden", "true");
  let content = source.cloneNode(true);
  // 목록 항목은 목록 안에 있어야 글머리·번호·체크 상자가 보인다
  if (ITEM_TYPES.has(node.type.name) && source.parentElement) {
    const list = source.parentElement.cloneNode(false);
    if (list.tagName === "OL") list.setAttribute("start", String([...source.parentElement.children].indexOf(source) + Number(source.parentElement.getAttribute("start") || 1)));
    list.appendChild(content);
    content = list;
  }
  content.style.margin = "0";
  content.querySelectorAll?.("[contenteditable]").forEach((element) => element.removeAttribute("contenteditable"));
  wrapper.appendChild(content);
  const rect = source.getBoundingClientRect();
  // 목록은 글머리 자리(목록 왼쪽 여백)까지 보이도록 목록의 왼쪽에서 시작한다
  const left = ITEM_TYPES.has(node.type.name) ? source.parentElement.getBoundingClientRect().left : rect.left;
  Object.assign(wrapper.style, { left: `${left}px`, top: `${rect.top}px`, width: `${rect.right - left}px` });
  surface.appendChild(wrapper);
  return { element: wrapper, left, top: rect.top, textLeft: box.left };
};

/**
 * 핸들을 누른 순간 부른다. 끌기를 시작하면 true를 돌려주는 대신 onStart를, 끝나면 onEnd(moved)를 부른다.
 * 움직이지 않고 떼면 onClick을 부른다 (블록 메뉴 열기).
 * selected: 고른 블록(행) 위치들. 끄는 블록이 그 안에 있고 둘 이상이면 고른 블록을 한꺼번에 옮긴다.
 * copyOnAlt: 놓는 순간 Alt(맥 Option)를 누르고 있으면 옮기지 않고 복제한다 (디자인 도구처럼, 위룸 11/18).
 *   끄는 도중에 Alt를 누르고 떼도 바로 바뀐다. 복제본은 Ctrl+D 복제와 같다(새 객체, 메모 빼고, BLOCK_DUPLICATE_META).
 */
export const beginBlockDrag = ({ editor, surface, pos: startPos, event, selected = null, copyOnAlt = false, onStart, onEnd, onClick }) => {
  const { view } = editor;
  // 끄는 블록 위치. 끄는 동안 함께 쓰는 사람이 고치면 따라 옮긴다 (onDocChange)
  let pos = startPos;
  const startX = event.clientX;
  const startY = event.clientY;
  let state = null; // 끄는 중의 상태
  let pointer = { x: startX, y: startY };
  let frame = 0;
  let scrollTimer = 0;
  // 지금 Alt를 누르고 있는가 (copyOnAlt일 때만 본다)
  let copying = copyOnAlt && event.altKey;

  const start = () => {
    const box = rowBox(view, pos);
    if (!box) return false;
    const doc = view.state.doc;
    const sourceNode = doc.nodeAt(pos);
    const sourceEnd = pos + sourceNode.nodeSize;
    const rows = rowsOf(doc);
    // 함께 옮길 블록들 (끄는 블록 하나이거나, 끄는 블록이 든 고른 블록 전체)
    const group = selected && selected.length > 1 && selected.includes(pos) ? topMostRows(doc, selected) : [pos];
    const ranges = group.map((at) => ({ from: at, to: at + doc.nodeAt(at).nodeSize }));
    const ghost = createGhost(view, surface, pos, box);
    let count = null;
    if (group.length > 1) {
      count = document.createElement("span");
      count.className = "block-drag-count";
      count.textContent = `블록 ${group.length}개`;
      ghost.element.appendChild(count);
    }
    const indicator = document.createElement("div");
    indicator.className = "block-drop-indicator";
    const label = document.createElement("span");
    label.className = "block-drop-label";
    // 원래 자리는 옅은 막으로 흐리게 덮는다 (편집기 DOM에 클래스를 달면 ProseMirror가 되돌린다)
    const veil = document.createElement("div");
    veil.className = "block-drag-source";
    surface.append(veil, indicator, label);
    document.body.classList.add("is-block-dragging");
    const copyBadge = document.createElement("span");
    copyBadge.className = "block-drag-copy";
    copyBadge.textContent = "+ 복제";
    copyBadge.hidden = true;
    ghost.element.appendChild(copyBadge);
    state = { doc, rows, sourceEnd, group, ranges, ghost, indicator, label, veil, count, copyBadge, candidate: null, scroller: scrollParentOf(view.dom) };
    showCopying();
    editor.on("transaction", onDocChange);
    onStart?.();
    return true;
  };

  /**
   * 끄는 동안 문서가 바뀌면(함께 쓰는 사람이 다른 줄에 글자를 침 등) 끄는 블록·함께 옮길 블록 위치를 옮기고 새 문서로 다시 잰다.
   * 전에는 끄는 동안 남의 키 하나만 와도 놓기가 조용히 무시되었다 (10/28 블록 점검). 끄는 블록이 지워졌으면 끌기를 그만둔다.
   */
  const onDocChange = (change) => {
    if (!state || !change.transaction.docChanged) return;
    const moved = [pos, ...state.group].map((at) => mapNodeThroughEvent(change, at));
    if (moved.some((at) => at === null)) {
      cancel();
      return;
    }
    const doc = view.state.doc;
    pos = moved[0];
    const group = moved.slice(1);
    state.doc = doc;
    state.rows = rowsOf(doc);
    state.group = group;
    state.ranges = group.map((at) => ({ from: at, to: at + doc.nodeAt(at).nodeSize }));
    state.sourceEnd = pos + doc.nodeAt(pos).nodeSize;
    state.candidate = null;
    schedule();
  };

  // 복제로 끄는 중임을 보인다: 커서 +, 미리보기의 '+ 복제', 원래 자리는 흐리게 덮지 않는다
  const showCopying = () => {
    document.body.classList.toggle("is-block-copying", copying);
    if (!state) return;
    // 여러 블록이면 개수 이름표에 함께 적는다 ("블록 3개 복제")
    if (state.count) state.count.textContent = `블록 ${state.group.length}개${copying ? " 복제" : ""}`;
    state.copyBadge.hidden = !copying || Boolean(state.count);
  };
  const setCopying = (next) => {
    if (!copyOnAlt || next === copying) return;
    copying = next;
    showCopying();
    // 옮기기는 원래 자리 바로 앞뒤가 '제자리'(놓아도 그대로)지만 복제는 그 자리에도 넣는다
    schedule();
  };

  /** 마우스 높이의 틈 (끄는 블록과 그 하위 행은 건너뛴다) */
  const inGroup = (at) => state.ranges.some((range) => at >= range.from && at < range.to);
  // 여러 블록을 옮길 때: 고른 블록 안의 자리는 빼고, 고른 블록 바로 앞뒤(같은 상위)는 제자리로 본다
  const groupCandidates = (candidates) => {
    if (state.group.length < 2) return candidates;
    const { doc, ranges } = state;
    const parentOf = (at) => doc.resolve(at).parent;
    const contiguous = ranges.every((range, i) => i === 0 || (range.from === ranges[i - 1].to && parentOf(range.from) === parentOf(ranges[0].from)));
    const first = ranges[0].from;
    const last = ranges[ranges.length - 1].to;
    return candidates
      .filter((candidate) => !ranges.some((range) => candidate.pos > range.from && candidate.pos < range.to))
      .map((candidate) => ({
        ...candidate,
        noop: contiguous && !candidate.newList && (candidate.pos === first || candidate.pos === last) && doc.resolve(candidate.pos).parent === parentOf(first),
      }));
  };
  // 그림 줄 안의 그림들은 한 줄(줄 상자)로 잰다 (나란한 그림 사이는 위아래 틈이 아니다)
  const lineOf = (at) => {
    const $pos = state.doc.resolve(at);
    return $pos.parent.type.name === IMAGE_ROW ? $pos.before() : at;
  };
  // 단 나누기: 단들은 옆으로 나란해 문서 순서대로 높이를 견주면 다른 단의 행 사이로 들어갔다 (12/4 위룸 "칼럼 안에서 블록 위치 이동 불가").
  // 단 나누기 상자마다 끄는 블록(미리보기)의 글 시작이 있는(없으면 가장 가까운) 단 하나의 행만 본다.
  // 마우스 x로 고르면 안 된다: 둘째 단 블록의 핸들은 첫째 단 위에 걸쳐 있어 곧장 위아래로 끌어도 첫째 단으로 갔다
  const pickedColumns = new Map();
  const columnUnder = (columnsPos, clientX) => {
    if (pickedColumns.has(columnsPos)) return pickedColumns.get(columnsPos);
    const box = state.doc.nodeAt(columnsPos);
    let best = null;
    box?.forEach((column, offset) => {
      const at = columnsPos + 1 + offset;
      const dom = view.nodeDOM(at);
      if (!(dom instanceof HTMLElement)) return;
      const rect = dom.getBoundingClientRect();
      const distance = clientX < rect.left ? rect.left - clientX : clientX > rect.right ? clientX - rect.right : 0;
      if (!best || distance < best.distance) best = { at, distance };
    });
    pickedColumns.set(columnsPos, best?.at ?? null);
    return best?.at ?? null;
  };
  const inPointerColumn = (at, clientX) =>
    columnsAround(state.doc, at).every(({ columns, column }) => {
      const picked = columnUnder(columns, clientX);
      return picked === null || picked === column;
    });
  const gapAt = (clientY, clientX) => {
    pickedColumns.clear();
    const visible = [];
    for (const row of state.rows) {
      if (inGroup(row.pos) || !inPointerColumn(row.pos, clientX)) continue;
      const pos = lineOf(row.pos);
      if (visible.at(-1)?.pos !== pos) visible.push({ pos });
    }
    let index = visible.length;
    for (let i = 0; i < visible.length; i += 1) {
      const box = rowBox(view, visible[i].pos);
      if (!box) continue;
      if (clientY < (box.top + box.bottom) / 2) {
        index = i;
        break;
      }
    }
    return { above: visible[index - 1]?.pos ?? null, below: visible[index]?.pos ?? null };
  };

  /** 자리의 들여쓰기 위치(글 시작 x) */
  const alignOf = (candidate, gap) => {
    const { doc } = state;
    if (candidate.newList) {
      const aboveBox = rowBox(view, gap.above);
      const listDom = view.nodeDOM(doc.resolve(gap.above).before());
      const indent = listDom instanceof HTMLElement ? parseFloat(window.getComputedStyle(listDom).paddingLeft) || 24 : 24;
      return aboveBox.left + indent;
    }
    const $pos = doc.resolve(candidate.pos);
    // 같은 자리의 이웃 노드로 잰다: 목록 항목이면 글 시작, 목록·문단이면 블록 왼쪽 (목록의 글머리 자리)
    for (const [neighbor, neighborPos] of [
      [$pos.nodeAfter, candidate.pos],
      [$pos.nodeBefore, $pos.nodeBefore ? candidate.pos - $pos.nodeBefore.nodeSize : null],
    ]) {
      if (!neighbor || neighborPos === null || inGroup(neighborPos)) continue;
      if (ITEM_TYPES.has(neighbor.type.name)) return rowBox(view, neighborPos)?.left;
      const dom = view.nodeDOM(neighborPos);
      if (dom instanceof HTMLElement) return dom.getBoundingClientRect().left;
    }
    // 이웃이 끄는 블록뿐이면 상위 상자의 안쪽 왼쪽
    const parentDom = $pos.depth ? view.nodeDOM($pos.before()) : view.dom;
    if (parentDom instanceof HTMLElement) {
      const rect = parentDom.getBoundingClientRect();
      const style = window.getComputedStyle(parentDom);
      const pad = parseFloat(style.paddingLeft) || 0;
      // 목록 안이면 글머리 여백 뒤가 글 시작이다
      return rect.left + pad;
    }
    return view.dom.getBoundingClientRect().left;
  };

  /**
   * 그림 하나를 끌 때, 마우스가 다른 그림의 왼쪽·오른쪽 끝에 있으면 그 옆 자리 { target, side, box }. 아니면 null.
   * 꽉 찬 그림 줄(IMAGE_ROW_MAX장)에는 다른 줄의 그림을 넣지 않는다.
   */
  const sideAt = (x, y) => {
    const { doc, group } = state;
    if (group.length !== 1 || doc.nodeAt(pos)?.type.name !== "image" || !doc.type.schema.nodes[IMAGE_ROW]) return null;
    const sourceRow = lineOf(pos);
    for (const row of state.rows) {
      if (row.pos === pos || row.node.type.name !== "image") continue;
      const dom = view.nodeDOM(row.pos);
      if (!(dom instanceof HTMLElement)) continue;
      const box = dom.getBoundingClientRect();
      // 왼쪽은 그림 안에서만 (핸들을 잡고 곧장 위아래로 끌 때 마우스는 그림 왼쪽 밖에 있다). 오른쪽은 그림 뒤 빈자리도 받는다
      if (y < box.top || y > box.bottom || x < box.left || x > box.right + SIDE_GUTTER) continue;
      const zone = Math.max(24, box.width * SIDE_ZONE);
      const side = x < box.left + zone ? "left" : x > box.right - zone ? "right" : null;
      if (!side) return null;
      const $row = doc.resolve(row.pos);
      const line = lineOf(row.pos);
      if ($row.parent.type.name === IMAGE_ROW && line !== sourceRow && $row.parent.childCount >= IMAGE_ROW_MAX) return null;
      return { target: row.pos, side, box };
    }
    return null;
  };

  // 끄는 동안 편집기가 없어지면(다른 페이지로 옮김·편집기를 다시 만듦) 끌기를 그만둔다. 전에는 마우스를 움직일 때마다
  // 없어진 편집기 DOM을 재다 오류(nodeDOM … descAt)가 났다 (10/28 실사용 점검)
  const gone = () => view.isDestroyed || editor.isDestroyed;

  const update = () => {
    frame = 0;
    if (!state) return;
    if (gone()) {
      cancel();
      return;
    }
    const { ghost, indicator, label, veil } = state;
    const dx = pointer.x - startX;
    const dy = pointer.y - startY;
    ghost.element.style.transform = `translate(${dx}px, ${dy}px)`;
    // 원래 자리 (스크롤하면 움직인다). 목록 항목은 글머리 자리부터 덮는다.
    // 여러 블록이면 첫 블록 위부터 마지막 블록 아래까지 덮는다
    const firstDom = view.nodeDOM(state.group[0]);
    const lastDom = view.nodeDOM(state.group[state.group.length - 1]);
    if (firstDom instanceof HTMLElement && lastDom instanceof HTMLElement) {
      const rect = firstDom.getBoundingClientRect();
      const bottom = Math.max(rect.bottom, lastDom.getBoundingClientRect().bottom);
      const left = ITEM_TYPES.has(state.doc.nodeAt(state.group[0]).type.name) && firstDom.parentElement ? firstDom.parentElement.getBoundingClientRect().left : rect.left;
      const origin = surface.getBoundingClientRect();
      Object.assign(veil.style, { left: `${left - origin.left - 4}px`, top: `${rect.top - origin.top}px`, width: `${rect.right - left + 8}px`, height: `${bottom - rect.top}px` });
    }
    // 그림 옆에 놓기: 세로 막대를 그 그림의 왼쪽·오른쪽 끝에
    const beside = sideAt(pointer.x, pointer.y);
    if (beside) {
      state.candidate = { beside: { target: beside.target, side: beside.side } };
      ghost.element.style.translate = "";
      const surfaceRect = surface.getBoundingClientRect();
      const x = beside.side === "left" ? beside.box.left - 6 : beside.box.right + 6;
      Object.assign(indicator.style, { left: `${x - surfaceRect.left}px`, top: `${beside.box.top - surfaceRect.top}px`, width: "", height: `${beside.box.height}px` });
      indicator.dataset.kind = "side";
      indicator.hidden = false;
      label.hidden = true;
      return;
    }
    indicator.style.height = "";
    const gap = gapAt(pointer.y, ghost.textLeft + dx + 8);
    const candidates = groupCandidates(dropCandidates(state.doc, gap, pos));
    const options = candidates
      .map((candidate) => ({ candidate, x: alignOf(candidate, gap) }))
      .filter((option) => option.x !== undefined)
      .sort((a, b) => a.x - b.x);
    // 놓을 자리가 없으면 막대를 숨기고 미리보기는 마우스만 따라간다
    if (!options.length) {
      state.candidate = null;
      indicator.hidden = label.hidden = true;
      ghost.element.style.translate = "";
      return;
    }
    // 기준 막대: 원래 자리면 원래 깊이, 아니면 병렬(위 행과 같은 깊이), 그것도 없으면 위 행의 글 시작과 가장 가까운 깊이
    const rowLeft = rowBox(view, gap.above ?? gap.below)?.left ?? options[0].x;
    let pivot = options.findIndex((option) => option.candidate.noop);
    if (pivot < 0) pivot = options.findIndex((option) => option.candidate.kind === "sibling");
    if (pivot < 0) pivot = options.reduce((nearest, option, index) => (Math.abs(option.x - rowLeft) < Math.abs(options[nearest].x - rowLeft) ? index : nearest), 0);
    // 미리보기를 기준 막대의 시작에 붙이고, 거기서 마우스를 민 만큼 안쪽(하위)·바깥으로 고른다.
    // 끄는 블록의 원래 깊이와 상관없이 막대에서 한 걸음(DEPTH_STEP)만 밀면 된다.
    const snap = options[pivot].x - ghost.textLeft;
    ghost.element.style.translate = `${snap}px 0`;
    const best = pickDepth(options, pivot, options[pivot].x + dx, DEPTH_STEP);
    state.candidate = best.candidate;
    // 막대 높이: 위 행 아래와 아래 행 위 사이 가운데
    const aboveBox = gap.above !== null ? rowBox(view, gap.above) : null;
    const belowBox = gap.below !== null ? rowBox(view, gap.below) : null;
    const y = aboveBox && belowBox ? (aboveBox.bottom + belowBox.top) / 2 : aboveBox ? aboveBox.bottom + 4 : belowBox.top - 4;
    const surfaceRect = surface.getBoundingClientRect();
    // 막대 오른쪽 끝: 단 안이면 그 단의 안쪽 오른쪽까지 (본문 끝까지 그으면 옆 단을 가로질러 어느 단에 놓는지 알 수 없었다)
    const box = columnsAround(state.doc, best.candidate.pos).at(-1);
    const boxDom = box ? view.nodeDOM(box.column) : null;
    const rightOf = (element) => element.getBoundingClientRect().right - (parseFloat(window.getComputedStyle(element).paddingRight) || 0);
    const right = boxDom instanceof HTMLElement ? rightOf(boxDom) : rightOf(view.dom);
    Object.assign(indicator.style, { left: `${best.x - surfaceRect.left}px`, top: `${y - surfaceRect.top}px`, width: `${Math.max(24, right - best.x)}px` });
    indicator.dataset.kind = best.candidate.kind;
    indicator.hidden = false;
    // 고를 깊이가 여럿일 때만 이름표를 띄운다 (목록 안팎)
    label.hidden = candidates.length < 2;
    label.textContent = LABELS[best.candidate.kind];
    label.dataset.kind = best.candidate.kind;
    // 이름표는 막대 오른쪽 끝(본문 바깥)에 둔다. 끄는 블록 미리보기와 겹치지 않는다.
    Object.assign(label.style, { left: `${Math.max(right, best.x + 24) - surfaceRect.left + 8}px`, top: `${y - surfaceRect.top}px` });
  };

  const schedule = () => {
    if (!frame) frame = requestAnimationFrame(update);
  };

  // 화면 끝 가까이에서는 저절로 스크롤한다
  const autoScroll = () => {
    scrollTimer = 0;
    if (!state) return;
    const { scroller } = state;
    const bounds = scroller === document.scrollingElement ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect();
    let step = 0;
    if (pointer.y < bounds.top + SCROLL_EDGE) step = -Math.ceil((bounds.top + SCROLL_EDGE - pointer.y) / 4);
    else if (pointer.y > bounds.bottom - SCROLL_EDGE) step = Math.ceil((pointer.y - (bounds.bottom - SCROLL_EDGE)) / 4);
    if (step) {
      scroller.scrollTop += step;
      schedule();
    }
    scrollTimer = requestAnimationFrame(autoScroll);
  };

  const cleanup = () => {
    editor.off("transaction", onDocChange);
    editor.off("destroy", cancel);
    window.removeEventListener("mousemove", onMove, true);
    window.removeEventListener("mouseup", onUp, true);
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("keyup", onKeyUp, true);
    cancelAnimationFrame(frame);
    cancelAnimationFrame(scrollTimer);
    if (!state) return;
    state.ghost.element.remove();
    state.indicator.remove();
    state.label.remove();
    state.veil.remove();
    document.body.classList.remove("is-block-dragging", "is-block-copying");
  };

  const onMove = (moveEvent) => {
    if (gone()) {
      cancel();
      return;
    }
    pointer = { x: moveEvent.clientX, y: moveEvent.clientY };
    setCopying(moveEvent.altKey);
    if (!state) {
      if (Math.hypot(pointer.x - startX, pointer.y - startY) < DRAG_THRESHOLD) return;
      if (!start()) {
        cleanup();
        return;
      }
      scrollTimer = requestAnimationFrame(autoScroll);
    }
    moveEvent.preventDefault();
    schedule();
  };

  const onUp = (upEvent) => {
    if (gone()) {
      cancel();
      return;
    }
    const dragging = !!state;
    if (dragging) {
      upEvent.preventDefault();
      upEvent.stopPropagation();
      update();
    }
    const candidate = state?.candidate;
    const copy = copyOnAlt && upEvent.altKey;
    // 끄는 동안 바뀐 문서는 onDocChange가 따라왔다. 그래도 어긋나 있으면(따라오지 못한 변경) 옮기지 않는다
    // 그림 옆에 나란히 놓기는 옮기기만 한다 (복제는 위아래 틈에만)
    const move = candidate?.beside
      ? (doc) => (copy ? null : moveImageBeside(doc, pos, candidate.beside))
      : state?.group.length > 1
        ? (doc) => moveRows(doc, state.group, candidate, { copy })
        : (doc) => moveBlock(doc, pos, candidate, { copy });
    const tr = dragging && candidate && (copy || !candidate.noop) && view.state.doc === state.doc ? move(view.state) : null;
    if (tr && copy) tr.setMeta(BLOCK_DUPLICATE_META, true);
    cleanup();
    if (tr) {
      view.dispatch(tr.scrollIntoView());
      view.focus();
    }
    if (dragging) onEnd?.(!!tr);
    else onClick?.();
  };

  // 끌기를 그만둔다 (Esc, 끄는 블록이 지워짐)
  const cancel = () => {
    const dragging = !!state;
    cleanup();
    state = null;
    if (dragging) onEnd?.(false);
  };

  const onKey = (keyEvent) => {
    if (keyEvent.key === "Alt") {
      // 끄는 중의 Alt는 복제 표시만 바꾼다 (윈도에서 Alt를 떼면 브라우저 메뉴로 초점이 가지 않게 막는다)
      if (state && copyOnAlt) keyEvent.preventDefault();
      setCopying(true);
      return;
    }
    if (keyEvent.key !== "Escape") return;
    keyEvent.preventDefault();
    cancel();
  };

  const onKeyUp = (keyEvent) => {
    if (keyEvent.key !== "Alt") return;
    if (state && copyOnAlt) keyEvent.preventDefault();
    setCopying(false);
  };

  window.addEventListener("mousemove", onMove, true);
  window.addEventListener("mouseup", onUp, true);
  window.addEventListener("keydown", onKey, true);
  // Alt를 뗀 것은 복제를 쓰는 곳(위룸)만 본다
  if (copyOnAlt) window.addEventListener("keyup", onKeyUp, true);
  editor.on("destroy", cancel);
};

/**
 * 목록·항목 위치이면 마우스 높이의 가장 안쪽 항목으로 내려간다.
 * 체크 상자·글머리·들여쓰기 자리에서는 목록 전체나 상위 항목이 잡히므로, 높이로 하위 항목을 다시 고른다.
 */
export const itemAt = (view, pos, clientY) => {
  let node = view.state.doc.nodeAt(pos);
  let current = pos;
  while (node) {
    if (LIST_TYPES.has(node.type.name)) {
      let found = null;
      let nearest = null;
      node.forEach((item, offset) => {
        const itemPos = current + 1 + offset;
        const dom = view.nodeDOM(itemPos);
        if (!(dom instanceof HTMLElement)) return;
        const rect = dom.getBoundingClientRect();
        const distance = clientY < rect.top ? rect.top - clientY : clientY > rect.bottom ? clientY - rect.bottom : 0;
        if (!nearest || distance < nearest.distance) nearest = { pos: itemPos, distance };
        if (!found && distance === 0) found = itemPos;
      });
      const itemPos = found ?? nearest?.pos;
      if (itemPos === undefined) return current;
      current = itemPos;
      node = view.state.doc.nodeAt(itemPos);
    }
    if (!ITEM_TYPES.has(node.type.name)) return current;
    // 항목 안의 하위 목록에 마우스가 있으면 더 내려간다
    const itemPos = current;
    let nested = null;
    node.forEach((child, offset) => {
      if (nested !== null || !LIST_TYPES.has(child.type.name)) return;
      const dom = view.nodeDOM(itemPos + 1 + offset);
      const rect = dom instanceof HTMLElement ? dom.getBoundingClientRect() : null;
      if (rect && clientY >= rect.top && clientY <= rect.bottom) nested = itemPos + 1 + offset;
    });
    if (nested === null) return current;
    current = nested;
    node = view.state.doc.nodeAt(nested);
  }
  return current;
};
