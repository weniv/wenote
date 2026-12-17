// 마크다운 원문 보기(글 입력란)의 편집 키. 글 편집기에서 손에 익은 동작을 입력란 위에 얹는다.
//   Tab · Shift+Tab   줄 들여쓰기·내어쓰기 (여러 줄을 고르면 고른 줄마다). 목록 항목은 위 항목의 글 시작 자리만큼
//   Enter             목록·할 일·인용을 다음 줄에 잇는다. 기호만 있는 빈 항목에서 Enter는 그 목록을 끝낸다
//   Ctrl+B · I · K    굵게(**) · 기울임(*) · 링크([글](주소)) 로 감싼다. 이미 감쌌으면 푼다(굵게·기울임)
//   Alt+↑ · Alt+↓     줄(고른 줄들)을 위·아래로 옮긴다
// 코드 울타리(``` · ~~~) 안에서는 Enter·Tab이 목록을 잇거나 목록 들여쓰기를 하지 않는다 (Tab은 칸만 넣는다).
// DOM 없이 동작한다: 지금 글과 고른 범위를 받아 바꿀 범위·넣을 글·새 고른 범위를 돌려준다.

const INDENT = "    ";
const LIST_LINE = /^(\s*)((?:>[ \t]?)*)(?:([-*+])([ \t]+)(\[[ xX]\][ \t]+)?|(\d{1,9})([.)])([ \t]+))/;
const QUOTE_LINE = /^(\s*)((?:>[ \t]?)+)/;

const lineStartOf = (text, index) => text.lastIndexOf("\n", index - 1) + 1;
const lineEndOf = (text, index) => {
  const end = text.indexOf("\n", index);
  return end < 0 ? text.length : end;
};

/** index가 코드 울타리 안인지 (그 앞에 연 울타리 줄이 홀수 번) */
export const isInsideFence = (text, index) => {
  let open = null;
  const before = text.slice(0, lineStartOf(text, index));
  for (const line of before.split("\n")) {
    const fence = /^\s{0,3}(`{3,}|~{3,})/.exec(line);
    if (!fence) continue;
    if (!open) open = fence[1];
    else if (fence[1][0] === open[0] && fence[1].length >= open.length && !line.trim().slice(fence[1].length)) open = null;
  }
  return Boolean(open);
};

/** 목록 줄을 들여쓸 칸 수: 위쪽에서 이 줄보다 덜 들여 쓴 가장 가까운 목록 항목의 글 시작 자리까지 (없으면 4칸) */
const listIndentUnit = (lines, index) => {
  const own = LIST_LINE.exec(lines[index]);
  const ownIndent = own ? own[1].length : (/^\s*/.exec(lines[index])[0].length);
  for (let i = index - 1; i >= 0; i -= 1) {
    const line = lines[i];
    if (!line.trim()) continue;
    const match = LIST_LINE.exec(line);
    if (!match) {
      if (!/^\s/.test(line)) break;
      continue;
    }
    if (match[1].length <= ownIndent) {
      const contentStart = match[0].length - (match[5]?.length || 0);
      const unit = contentStart - ownIndent;
      return unit > 0 ? unit : INDENT.length;
    }
  }
  return own ? own[0].length - own[1].length - (own[5]?.length || 0) : INDENT.length;
};

/** 고른 범위가 걸친 줄들 [시작, 끝) */
const coveredLines = (text, start, end) => {
  const from = lineStartOf(text, start);
  // 다음 줄 맨 앞까지 고른 것은 그 줄을 넣지 않는다
  const lastIndex = end > start && text[end - 1] === "\n" ? end - 1 : end;
  const to = lineEndOf(text, lastIndex);
  return { from, to };
};

const indentLines = (text, start, end, outdent) => {
  const { from, to } = coveredLines(text, start, end);
  const all = text.split("\n");
  const firstLine = text.slice(0, from).split("\n").length - 1;
  const block = text.slice(from, to).split("\n");
  const shifts = [];
  const next = block.map((line, offset) => {
    const unit = listIndentUnit(all, firstLine + offset);
    if (!outdent) {
      if (!line.trim() && block.length > 1) {
        shifts.push(0);
        return line;
      }
      shifts.push(unit);
      return " ".repeat(unit) + line;
    }
    const leading = /^[ \t]*/.exec(line)[0];
    let remove = 0;
    if (leading.startsWith("\t")) remove = 1;
    else remove = Math.min(leading.length, unit);
    shifts.push(-remove);
    return line.slice(remove);
  });
  if (shifts.every((shift) => shift === 0)) return null;
  const replacement = next.join("\n");
  // 고른 범위를 바뀐 줄에 맞춘다 (한 줄이면 커서가 글과 함께 움직인다)
  const startShift = Math.max(-(start - from), shifts[0]);
  // 여러 줄을 줄 맨 앞부터 골랐으면 맨 앞에 그대로 둔다 (줄 전체가 고른 채로 남는다)
  const newStart = end !== start && start === from ? from : Math.max(from, start + startShift);
  const newEnd = end === start ? newStart : end + (replacement.length - (to - from));
  return { from, to, text: replacement, selectionStart: newStart, selectionEnd: Math.max(newStart, newEnd) };
};

const continueList = (text, start, end) => {
  if (start !== end || isInsideFence(text, start)) return null;
  const from = lineStartOf(text, start);
  const line = text.slice(from, lineEndOf(text, start));
  const beforeCaret = text.slice(from, start);
  const list = LIST_LINE.exec(line);
  const quote = list ? null : QUOTE_LINE.exec(line);
  const match = list || quote;
  if (!match || beforeCaret.length < match[0].length) return null;
  const rest = line.slice(match[0].length);
  // 기호만 있는 빈 항목: 목록(인용)을 끝낸다. 들여 쓴 항목이면 한 단계 바깥 항목으로
  if (!rest.trim() && start === from + line.length) {
    if (list && list[1].length > 0) {
      const outdented = indentLines(text, start, end, true);
      if (outdented) return outdented;
    }
    return { from, to: from + line.length, text: "", selectionStart: from, selectionEnd: from };
  }
  let prefix;
  if (list) {
    const [, indent, quotes, bullet, gap, task, number, delimiter, numberGap] = list;
    if (bullet) prefix = `${indent}${quotes}${bullet}${gap}${task ? "[ ] " : ""}`;
    else prefix = `${indent}${quotes}${String(Number(number) + 1).padStart(number.length, "0")}${delimiter}${numberGap}`;
  } else prefix = `${quote[1]}${quote[2]}`;
  // 커서 뒤 글은 새 항목으로 옮긴다 (앞쪽 빈칸은 걷는다)
  const after = text.slice(start, lineEndOf(text, start));
  const trimmed = after.replace(/^[ \t]+/, "");
  const insert = `\n${prefix}`;
  return { from: start, to: start + (after.length - trimmed.length), text: insert, selectionStart: start + insert.length, selectionEnd: start + insert.length };
};

const wrap = (text, start, end, mark) => {
  const selected = text.slice(start, end);
  const before = text.slice(Math.max(0, start - mark.length), start);
  const after = text.slice(end, end + mark.length);
  // 기울임(*)이 굵게(**)의 한쪽을 푸는 일은 없게: 바깥 글자도 같은 기호면 굵게로 본다
  const outerBefore = text[start - mark.length - 1];
  const outerAfter = text[end + mark.length];
  if (before === mark && after === mark && !(mark === "*" && (outerBefore === "*" || outerAfter === "*"))) {
    return { from: start - mark.length, to: end + mark.length, text: selected, selectionStart: start - mark.length, selectionEnd: end - mark.length };
  }
  if (selected.startsWith(mark) && selected.endsWith(mark) && selected.length >= mark.length * 2) {
    const inner = selected.slice(mark.length, selected.length - mark.length);
    return { from: start, to: end, text: inner, selectionStart: start, selectionEnd: start + inner.length };
  }
  return { from: start, to: end, text: `${mark}${selected}${mark}`, selectionStart: start + mark.length, selectionEnd: end + mark.length };
};

const link = (text, start, end) => {
  const selected = text.slice(start, end);
  if (/^(https?:\/\/|mailto:|www\.)\S+$/i.test(selected)) {
    return { from: start, to: end, text: `[](${selected})`, selectionStart: start + 1, selectionEnd: start + 1 };
  }
  const caret = start + selected.length + 3;
  return { from: start, to: end, text: `[${selected}]()`, selectionStart: selected ? caret : start + 1, selectionEnd: selected ? caret : start + 1 };
};

const moveLines = (text, start, end, down) => {
  const { from, to } = coveredLines(text, start, end);
  if (down) {
    if (to >= text.length) return null;
    const nextEnd = lineEndOf(text, to + 1);
    const nextLine = text.slice(to + 1, nextEnd);
    const block = text.slice(from, to);
    const shift = nextLine.length + 1;
    return { from, to: nextEnd, text: `${nextLine}\n${block}`, selectionStart: start + shift, selectionEnd: end + shift };
  }
  if (from === 0) return null;
  const prevStart = lineStartOf(text, from - 1);
  const prevLine = text.slice(prevStart, from - 1);
  const block = text.slice(from, to);
  const shift = prevLine.length + 1;
  return { from: prevStart, to, text: `${block}\n${prevLine}`, selectionStart: start - shift, selectionEnd: end - shift };
};

/**
 * 키 하나에 할 편집. 할 것이 없으면 null (입력란 기본 동작).
 * @param {string} text 입력란 글
 * @param {number} start 고른 범위 시작 (selectionStart)
 * @param {number} end 고른 범위 끝 (selectionEnd)
 * @param {{ key: string, shiftKey?: boolean, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean }} event
 * @param {{ isMac?: boolean }} [options]
 * @returns {{ from: number, to: number, text: string, selectionStart: number, selectionEnd: number } | null}
 */
export const markdownKeyEdit = (text, start, end, event, { isMac = false } = {}) => {
  const mod = isMac ? event.metaKey : event.ctrlKey;
  const other = isMac ? event.ctrlKey : event.metaKey;
  const key = event.key;
  if (key === "Tab" && !mod && !other && !event.altKey) {
    // 코드 울타리 안에서 한 줄 커서: 칸만 넣는다 (내어쓰기는 줄 앞 칸을 걷는다)
    if (start === end && !event.shiftKey && isInsideFence(text, start)) {
      return { from: start, to: end, text: INDENT, selectionStart: start + INDENT.length, selectionEnd: start + INDENT.length };
    }
    const lineFrom = lineStartOf(text, start);
    const isList = LIST_LINE.test(text.slice(lineFrom, lineEndOf(text, start)));
    // 목록이 아닌 한 줄에서 커서만 있으면 그 자리에 칸을 넣는다 (Shift+Tab은 줄 앞 칸을 걷는다)
    if (start === end && !event.shiftKey && !isList) {
      return { from: start, to: end, text: INDENT, selectionStart: start + INDENT.length, selectionEnd: start + INDENT.length };
    }
    return indentLines(text, start, end, Boolean(event.shiftKey));
  }
  if (key === "Enter" && !event.shiftKey && !mod && !other && !event.altKey) return continueList(text, start, end);
  if (mod && !other && !event.altKey && !event.shiftKey) {
    const lower = key.toLowerCase();
    if (lower === "b") return wrap(text, start, end, "**");
    if (lower === "i") return wrap(text, start, end, "*");
    if (lower === "k") return link(text, start, end);
  }
  if (event.altKey && !mod && !other && !event.shiftKey && (key === "ArrowUp" || key === "ArrowDown")) {
    return moveLines(text, start, end, key === "ArrowDown");
  }
  return null;
};
