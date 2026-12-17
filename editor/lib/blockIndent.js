// 여러 블록을 고른 채 Tab·Shift+Tab (고른 블록 모두에)
// - 글자를 끌어 여러 블록에 걸쳐 골랐거나, 블록을 통째로 골랐을 때(핸들·여백 끌기, blockSelection.js) 쓴다.
//   블록 하나 안의 커서·선택은 평소대로(목록 항목 Tab, 코드 블록 들여쓰기, 표 칸 옮기기) 둔다.
// - 목록 항목: 고른 항목을 모두 한 칸 안쪽(Tab)·바깥(Shift+Tab)으로. 하위 항목은 함께 따라간다.
//   목록의 첫 항목은 들어갈 곳(앞 항목)이 없어 그대로다(커서 하나의 Tab은 바로 위 다른 목록으로 들어간다, ListTabIntoPrevious). Shift+Tab은 하위 항목만 꺼낸다(맨 바깥 항목은 문단으로 풀지 않는다).
// - 제목: 고른 제목을 모두 한 단계 아래로(Tab: # → ##, ## → ###), 위로(Shift+Tab). 제목끼리의 단계 차이는 그대로 둔다.
//   가장 깊은 제목이 이미 ######이면(Shift+Tab은 가장 얕은 제목이 #이면) 제목은 바꾸지 않는다.
// - 문단 등 들여쓸 수 없는 블록은 그대로 두고, Tab이 편집기 밖으로 초점을 옮기지 않게 받는다.
import { Extension } from "@tiptap/core";
import { liftListItem, sinkListItem } from "@tiptap/pm/schema-list";
import { EditorState, Plugin, PluginKey, Selection, TextSelection } from "@tiptap/pm/state";
import { ITEM_TYPES, rowsOf } from "./blockMove";
import { selectedRows, setBlockSelection, topMostRows } from "./blockSelection";

const MAX_HEADING = 6;

/** 행이 자기 글로 차지하는 범위. 목록 항목은 하위 목록을 뺀 첫 블록만 (하위 항목은 따로 행이다) */
const ownRange = (row) => {
  const own = ITEM_TYPES.has(row.node.type.name) && row.node.firstChild ? { pos: row.pos + 1, node: row.node.firstChild } : row;
  return { start: own.pos + 1, end: own.pos + own.node.nodeSize - 1 };
};

/** 글자 선택이 걸친 행들 (하위 항목도 각각). 걸친 행이 둘 이상일 때만 (하나면 평소 Tab) */
export const rowsInTextSelection = (state) => {
  const { from, to, empty } = state.selection;
  if (empty) return null;
  let rows = rowsOf(state.doc).filter((row) => {
    const { start, end } = ownRange(row);
    return start <= to && end >= from;
  });
  // 다음 블록 맨 앞까지·앞 블록 맨 끝부터 고른 것(세 번 눌러 고르기 등)은 그 블록을 고른 것으로 치지 않는다
  if (rows.length > 1 && ownRange(rows[rows.length - 1]).start === to) rows = rows.slice(0, -1);
  if (rows.length > 1 && ownRange(rows[0]).end === from) rows = rows.slice(1);
  return rows.length < 2 ? null : rows.map((row) => row.pos);
};

/** 통째로 고른 블록과 그 안의 행들 (항목을 고르면 하위 항목도 함께 칠해져 있다) */
const withInnerRows = (doc, picked) => {
  const ranges = picked.map((pos) => ({ from: pos, to: pos + doc.nodeAt(pos).nodeSize }));
  return rowsOf(doc)
    .map((row) => row.pos)
    .filter((pos) => ranges.some(({ from, to }) => pos >= from && pos < to));
};

const inTable = ($pos) => {
  for (let depth = $pos.depth; depth > 0; depth -= 1) if ($pos.node(depth).type.spec.tableRole) return true;
  return false;
};

/** Tab을 받을 행들(하위 항목 포함): 통째로 고른 블록, 아니면 여러 블록에 걸친 글자 선택. 없으면 null (평소 Tab) */
export const indentTargets = (state) => {
  const picked = selectedRows(state);
  if (picked) return withInnerRows(state.doc, picked);
  const { $from, $to } = state.selection;
  if (inTable($from) || inTable($to)) return null;
  return rowsInTextSelection(state);
};

const isItemAt = (doc, pos) => ITEM_TYPES.has(doc.nodeAt(pos)?.type.name);

/** 같은 목록 안에서 이웃한 항목끼리 묶는다 */
const itemGroups = (doc, items) => {
  const groups = [];
  for (const pos of items) {
    const $pos = doc.resolve(pos);
    const last = groups[groups.length - 1];
    if (last && last.listStart === $pos.start() && last.endIndex === $pos.index()) {
      last.endIndex += 1;
      last.to = pos;
    } else {
      groups.push({ listStart: $pos.start(), endIndex: $pos.index() + 1, from: pos, to: pos });
    }
  }
  return groups;
};

/** 묶음 하나(from 항목 ~ to 항목)에 목록 명령(sinkListItem·liftListItem)을 돌린 단계들을 tr에 더한다 */
const runListCommand = (tr, group, makeCommand) => {
  const { doc } = tr;
  const from = tr.mapping.map(group.from, 1);
  const to = tr.mapping.map(group.to, 1);
  const first = doc.nodeAt(from);
  if (!first || !ITEM_TYPES.has(first.type.name)) return;
  const $from = doc.resolve(from + 1);
  const $to = doc.resolve(to + 1);
  // 명령은 상태(문서·선택)만 본다. 플러그인 없는 상태에 묶음을 고른 선택을 두고 돌린다.
  const state = EditorState.create({ doc, selection: new TextSelection($from, $to) });
  let result = null;
  makeCommand(first.type)(state, (next) => {
    result = next;
  });
  if (result) result.steps.forEach((step) => tr.step(step));
};

/** 항목이 하위 목록(항목 안의 목록)에 있는가 */
const isNested = (doc, pos) => {
  const $pos = doc.resolve(pos);
  return $pos.depth >= 2 && ITEM_TYPES.has($pos.node($pos.depth - 1).type.name);
};

/**
 * 옮길 항목들 (문서 순서).
 * - Tab: 가장 바깥의 고른 항목 중 앞 항목이 있는 것. 들어갈 곳이 없는 항목(목록의 첫 항목)은 하위째 그대로 둔다.
 * - Shift+Tab: 가장 바깥의 고른 항목 중 하위 목록에 있는 것. 맨 바깥 항목은 그대로 두고, 그 안의 고른 하위 항목을 꺼낸다
 *   (줄마다 한 칸씩 바깥으로 나온 모양이 된다).
 */
const movableItems = (doc, rows, outdent) => {
  const top = topMostRows(doc, rows).filter((pos) => isItemAt(doc, pos));
  if (!outdent) return top.filter((pos) => doc.resolve(pos).index() > 0);
  const chosen = new Set(rows);
  return top.flatMap((pos) => {
    if (isNested(doc, pos)) return [pos];
    const end = pos + doc.nodeAt(pos).nodeSize;
    // 이 항목 바로 아래 하위 항목 중 고른 것 (더 깊은 항목은 꺼낸 항목을 따라 나온다)
    return rows.filter((inner) => inner > pos && inner < end && chosen.has(inner) && isItemAt(doc, inner) && doc.resolve(inner).depth === doc.resolve(pos).depth + 2);
  });
};

/**
 * 고른 행들(rows: 하위 항목 포함)을 한 칸 안쪽(outdent=false)·바깥(outdent=true)으로 옮기는 트랜잭션. 바뀐 것이 없으면 null.
 * 통째로 고른 블록은 옮긴 뒤에도 골라 둔다 (Tab을 이어 누를 수 있게).
 */
export const indentRows = (state, rows, { outdent = false } = {}) => {
  const { doc } = state;
  const tr = state.tr;

  // 제목: 단계만 바꾸므로 위치가 변하지 않는다. 먼저 한다.
  const headings = topMostRows(doc, rows)
    .map((pos) => ({ pos, node: doc.nodeAt(pos) }))
    .filter(({ node }) => node.type.name === "heading");
  const levels = headings.map(({ node }) => node.attrs.level);
  const canShift = headings.length && (outdent ? Math.min(...levels) > 1 : Math.max(...levels) < MAX_HEADING);
  if (canShift) {
    for (const { pos, node } of headings) tr.setNodeMarkup(pos, null, { ...node.attrs, level: node.attrs.level + (outdent ? -1 : 1) });
  }

  // 목록 항목: 뒤 묶음부터 (앞 묶음의 위치가 흔들리지 않게)
  const groups = itemGroups(doc, movableItems(doc, rows, outdent));
  for (const group of [...groups].reverse()) {
    runListCommand(tr, group, (itemType) => (outdent ? liftListItem(itemType) : sinkListItem(itemType)));
  }

  if (!tr.docChanged) return null;
  if (selectedRows(state)) setBlockSelection(tr, rows.map((pos) => tr.mapping.map(pos, 1)));
  return tr.scrollIntoView();
};

// 위룸에서만 (createEditorExtensions의 directives, 교재 제외): 다른 Tab 처리(목록 들여쓰기, 표 칸 옮기기, 코드 들여쓰기,
// 슬래시 메뉴)가 모두 지나친 Tab·Shift+Tab을 마지막에 받는다. 들여쓸 것이 없을 때(목록 첫 항목, 문단 등) Tab이 브라우저로
// 넘어가 초점이 편집기 밖(할 일의 체크 상자, 다음 단추)으로 나갔다. 그 뒤 치는 글자는 사라지고, 체크 상자에 초점이 간 채
// Space를 치면 할 일이 체크되었다 (10/28 블록 점검).
// 키보드만 쓰는 사람이 편집기에서 나갈 길: Esc를 누른 바로 다음 Tab·Shift+Tab은 편집기가 받지 않는다 (코드 편집기들과 같다).
// 블로그·게시판·교재는 전처럼 Tab이 그대로 넘어간다.
const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock"]);
export const tabStopKey = new PluginKey("tabStop");

/** Esc 바로 다음의 Tab이면 true (편집기가 받지 않는다). 그 밖의 키는 Esc였는지만 기억한다. escape: { escaped } */
export const passTabAfterEscape = (escape, event) => {
  if (event.key === "Tab" && escape.escaped && !event.ctrlKey && !event.altKey && !event.metaKey) {
    escape.escaped = false;
    return true;
  }
  if (!MODIFIER_KEYS.has(event.key)) escape.escaped = event.key === "Escape";
  return false;
};

const TabStop = Extension.create({
  name: "tabStop",
  priority: 1,
  addKeyboardShortcuts() {
    const stop = () => this.editor.isEditable;
    return { Tab: stop, "Shift-Tab": stop };
  },
  addProseMirrorPlugins() {
    const escape = { escaped: false };
    return [
      new Plugin({
        key: tabStopKey,
        props: {
          // 다른 처리의 키(handleKeyDown)보다 먼저 본다. true면 편집기의 키 처리를 모두 건너뛰어 브라우저가 초점을 옮긴다
          handleDOMEvents: {
            keydown: (_view, event) => passTabAfterEscape(escape, event),
            mousedown: () => {
              escape.escaped = false;
              return false;
            },
          },
        },
      }),
    ];
  },
});

// 목록 첫 항목의 Tab: 바로 위 블록이 다른 목록이면 그 목록 마지막 항목의 하위로 넣는다 (11/11 요청).
// "- 가" 아래 줄에 "* "로 목록을 시작하거나, 번호 목록 아래에 글머리 목록을 두면 마크다운에서 서로 다른 목록이다.
// 그 첫 항목은 같은 목록 안에 앞 항목이 없어 Tab(sinkListItem)이 아무 일도 하지 않았다. 위 항목 아래로 들인다.
// 옮긴 항목은 자기 목록 종류·기호를 그대로 지니고(위 항목에 같은 종류 하위 목록이 이미 있으면 그 끝에 붙는다),
// 그 아래 항목들은 제자리에 남는다. 커서·하위 항목도 함께 간다.
const LIST_TYPES = new Set(["bulletList", "orderedList", "taskList"]);

/** 커서가 목록 첫 항목에 있고 그 목록 바로 앞 형제가 목록이면 위 목록 마지막 항목 아래로 옮기는 거래 (아니면 null) */
export const sinkIntoPreviousList = (state) => {
  const { selection } = state;
  const { $from, $to } = selection;
  if (selection.node || selectedRows(state)) return null;
  // 커서가 놓인 가장 안쪽 목록 항목
  let depth = null;
  for (let d = $from.depth; d > 0; d -= 1) {
    if (ITEM_TYPES.has($from.node(d).type.name)) {
      depth = d;
      break;
    }
  }
  if (depth === null || depth < 2) return null;
  const item = $from.node(depth);
  const list = $from.node(depth - 1);
  if (!LIST_TYPES.has(list.type.name) || $from.index(depth - 1) !== 0) return null;
  // 선택이 이 항목 밖으로 나가면 (여러 블록) 다른 처리에 맡긴다
  if ($to.pos > $from.before(depth) + item.nodeSize) return null;
  const parent = $from.node(depth - 2);
  const listIndex = $from.index(depth - 2);
  if (listIndex === 0) return null;
  const previous = parent.child(listIndex - 1);
  if (!LIST_TYPES.has(previous.type.name) || !previous.lastChild) return null;

  const lastItem = previous.lastChild;
  const tail = lastItem.lastChild;
  let newLastItem;
  if (tail && tail.type === list.type && lastItem.childCount > 1) {
    newLastItem = lastItem.copy(lastItem.content.replaceChild(lastItem.childCount - 1, tail.copy(tail.content.addToEnd(item))));
  } else {
    const nested = list.type.createChecked(list.attrs, [item]);
    if (!lastItem.type.validContent(lastItem.content.addToEnd(nested))) return null;
    newLastItem = lastItem.copy(lastItem.content.addToEnd(nested));
  }
  const newPrevious = previous.copy(previous.content.replaceChild(previous.childCount - 1, newLastItem));
  const rest = list.content.cut(item.nodeSize);
  const nodes = rest.size ? [newPrevious, list.copy(rest)] : [newPrevious];

  const previousPos = $from.before(depth - 1) - previous.nodeSize;
  const listEnd = $from.after(depth - 1);
  const offset = selection.from - $from.before(depth);
  const offsetTo = selection.to - $from.before(depth);
  const tr = state.tr.replaceWith(previousPos, listEnd, nodes);
  // 옮긴 항목은 새 위 목록의 맨 끝: 목록·마지막 항목·하위 목록 닫는 자리 셋 앞
  const itemStart = previousPos + newPrevious.nodeSize - 3 - item.nodeSize;
  // 글자 커서·글자 선택은 그 자리에, 그 밖(그림 뒤 빈 자리 커서 등)은 가장 가까운 자리에
  if (selection instanceof TextSelection) tr.setSelection(TextSelection.create(tr.doc, itemStart + offset, itemStart + offsetTo));
  else tr.setSelection(Selection.near(tr.doc.resolve(itemStart + offset)));
  return tr.scrollIntoView();
};

export const ListTabIntoPrevious = Extension.create({
  name: "listTabIntoPrevious",
  // 목록 항목의 Tab(100)이 들일 곳을 못 찾은 뒤, 위룸 TabStop(1)보다 먼저
  priority: 50,
  addKeyboardShortcuts() {
    return {
      Tab: () => {
        const { editor } = this;
        if (!editor.isEditable) return false;
        const tr = sinkIntoPreviousList(editor.state);
        if (!tr) return false;
        editor.view.dispatch(tr);
        return true;
      },
    };
  },
});

export const BlockIndent = Extension.create({
  name: "blockIndent",
  // tabStop: 들여쓸 것이 없는 Tab도 편집기가 받는다 (위룸)
  addOptions: () => ({ tabStop: false }),
  addExtensions() {
    return this.options.tabStop ? [TabStop] : [];
  },
  // 코드 블록 들여쓰기(1000)보다 뒤, 목록 항목·표의 Tab(100)보다 먼저
  priority: 900,
  addKeyboardShortcuts() {
    const run = (outdent) => () => {
      const { editor } = this;
      if (!editor.isEditable) return false;
      const rows = indentTargets(editor.state);
      if (!rows) return false;
      const tr = indentRows(editor.state, rows, { outdent });
      if (tr) editor.view.dispatch(tr);
      // 바꿀 것이 없어도 받는다: 여러 블록을 고른 채 Tab이 편집기 밖으로 초점을 옮기지 않게
      return true;
    };
    return {
      Tab: run(false),
      "Shift-Tab": run(true),
    };
  },
});
