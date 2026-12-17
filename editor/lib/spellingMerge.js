// 고친 블록에도 원래 표기를 되살린다.
//
// 블록을 고치면 그 블록은 변환기가 새로 마크다운으로 쓴다. 그러면 고친 글자 말고도 원래 표기가 바뀐다:
// 목록 기호(* → -), 들여쓰기(4칸 → 3칸), 밑줄 제목(=== → #), 괄호·물결표 앞의 \, & → &amp;, 맨 주소 → [주소](주소) 등.
// 그래서 세 가지를 견준다 (3-way merge).
//   base   : 고치기 전 블록을 변환기가 쓴 것
//   ours   : 고치기 전 블록의 원문 (파일에 있던 표기)
//   theirs : 고친 블록을 변환기가 쓴 것
// base → theirs에서 바뀐 곳(사용자가 고친 곳)만 ours에 옮겨 적는다. 고친 곳이 원래 표기가 다른 곳과 겹치면
// 그 부분은 변환기 표기를 쓴다. 결과는 쓰는 쪽(accept)이 뜻이 같은지 확인하고, 아니면 null을 돌려준다.
// DOM 없이 동작한다.

// 이보다 많이 다르면 견주지 않는다 (입력마다 부르므로)
const MAX_EDITS = 400;
const MAX_LENGTH = 200000;

/**
 * 두 글의 다른 곳 목록 (Myers 차이 알고리즘). 같지 않은 부분이 이어진 곳마다 { a1, a2, b1, b2 }:
 * a[a1, a2)가 b[b1, b2)로 바뀌었다. 나머지는 같다. 너무 많이 다르면 null.
 * @param {string} a
 * @param {string} b
 * @returns {{ a1: number, a2: number, b1: number, b2: number }[] | null}
 */
export const diffRegions = (a, b, maxEdits = MAX_EDITS) => {
  if (a === b) return [];
  if (a.length > MAX_LENGTH || b.length > MAX_LENGTH) return null;
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA -= 1;
    endB -= 1;
  }
  const n = endA - start;
  const m = endB - start;
  if (!n || !m) return [{ a1: start, a2: endA, b1: start, b2: endB }];
  const limit = Math.min(n + m, maxEdits);
  const offset = limit + 1;
  const v = new Int32Array(2 * limit + 3);
  const trace = [];
  let found = -1;
  for (let d = 0; d <= limit && found < 0; d += 1) {
    trace.push(v.slice());
    for (let k = -d; k <= d; k += 2) {
      let x = k === -d || (k !== d && v[offset + k - 1] < v[offset + k + 1]) ? v[offset + k + 1] : v[offset + k - 1] + 1;
      let y = x - k;
      while (x < n && y < m && a[start + x] === b[start + y]) {
        x += 1;
        y += 1;
      }
      v[offset + k] = x;
      if (x >= n && y >= m) {
        found = d;
        break;
      }
    }
  }
  if (found < 0) return null;
  // 거꾸로 따라가며 바뀐 글자를 모은다 (a 쪽 지운 글자, b 쪽 넣은 글자)
  const removed = new Uint8Array(n);
  const added = new Uint8Array(m);
  let x = n;
  let y = m;
  for (let d = found; d > 0; d -= 1) {
    const before = trace[d];
    const k = x - y;
    const prevK = k === -d || (k !== d && before[offset + k - 1] < before[offset + k + 1]) ? k + 1 : k - 1;
    const prevX = before[offset + prevK];
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      x -= 1;
      y -= 1;
    }
    if (x === prevX) added[prevY] = 1;
    else removed[prevX] = 1;
    x = prevX;
    y = prevY;
  }
  const regions = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && !removed[i] && !added[j]) {
      i += 1;
      j += 1;
      continue;
    }
    const region = { a1: start + i, b1: start + j };
    while ((i < n && removed[i]) || (j < m && added[j])) {
      if (i < n && removed[i]) i += 1;
      else j += 1;
    }
    region.a2 = start + i;
    region.b2 = start + j;
    regions.push(region);
  }
  return regions;
};

// base의 자리 p를 ours의 자리로. side: 그 자리에 ours에만 있는 글자가 끼어 있으면 그 앞("left")인지 뒤("right")인지
const mapPoint = (spelling, p, side) => {
  let shift = 0;
  for (const region of spelling) {
    if (region.a1 > p) break;
    if (region.a1 === p && region.a2 === p) {
      return side === "left" ? region.b1 : region.b2;
    }
    if (region.a1 === p) break;
    // 끝난 곳(region.a2 <= p)
    shift = region.b2 - region.a2;
  }
  return p + shift;
};

const applyEdits = (spelling, edits, ours, theirs, insertSide) => {
  const hunks = edits.map((edit) => ({ ...edit }));
  // 고친 곳이 원래 표기가 다른 곳에 걸치면 그 다른 곳 전체를 고친 곳으로 넓힌다 (그 부분은 변환기 표기)
  for (let changed = true; changed; ) {
    changed = false;
    for (const hunk of hunks) {
      for (const region of spelling) {
        if (region.a1 === region.a2) continue;
        const overlaps =
          hunk.a1 === hunk.a2 ? region.a1 < hunk.a1 && hunk.a1 < region.a2 : hunk.a1 < region.a2 && hunk.a2 > region.a1;
        if (!overlaps) continue;
        if (region.a1 < hunk.a1) {
          hunk.b1 -= hunk.a1 - region.a1;
          hunk.a1 = region.a1;
          changed = true;
        }
        if (region.a2 > hunk.a2) {
          hunk.b2 += region.a2 - hunk.a2;
          hunk.a2 = region.a2;
          changed = true;
        }
      }
    }
    // 넓혀서 겹친 곳은 하나로
    hunks.sort((left, right) => left.a1 - right.a1);
    for (let index = 1; index < hunks.length; index += 1) {
      const prev = hunks[index - 1];
      const hunk = hunks[index];
      if (hunk.a1 < prev.a2 || (hunk.a1 === prev.a2 && (hunk.a1 === hunk.a2 || prev.a1 === prev.a2))) {
        if (hunk.a2 > prev.a2) {
          prev.b2 = hunk.b2;
          prev.a2 = hunk.a2;
        }
        hunks.splice(index, 1);
        index -= 1;
        changed = true;
      }
    }
  }
  let result = "";
  let cursor = 0;
  for (const hunk of hunks) {
    const empty = hunk.a1 === hunk.a2;
    const from = mapPoint(spelling, hunk.a1, empty ? insertSide : "right");
    const to = empty ? from : mapPoint(spelling, hunk.a2, "left");
    if (from < cursor || to < from) return null;
    result += ours.slice(cursor, from) + theirs.slice(hunk.b1, hunk.b2);
    cursor = to;
  }
  return result + ours.slice(cursor);
};

// 표 한 줄을 칸으로 나눈다 (\| 는 칸 안의 글자). 표 줄이 아니면 null
const tableCells = (line) => {
  const text = line.trim();
  if (!text.startsWith("|") || !text.endsWith("|") || text.length < 2) return null;
  const cells = [];
  let cell = "";
  for (let index = 1; index < text.length - 1; index += 1) {
    const char = text[index];
    if (char === "\\" && index + 1 < text.length - 1) {
      cell += char + text[index + 1];
      index += 1;
    } else if (char === "|") {
      cells.push(cell.trim());
      cell = "";
    } else cell += char;
  }
  cells.push(cell.trim());
  return cells;
};

const isTableLine = (line) => tableCells(line) !== null;

/**
 * 표: 변환기는 고친 칸 하나 때문에도 모든 줄의 칸 너비(공백)를 다시 맞춘다. 줄(행) 단위로 견주어
 * 내용이 그대로인 행은 원래 줄을, 고치거나 새로 넣은 행만 칸 너비를 맞추지 않은 짧은 줄로 쓴다.
 * @returns {string|null}
 */
export const mergeTableRows = (base, ours, theirs, accept) => {
  const split = (text) => {
    const lines = text.replace(/^\n+/, "").replace(/\n+$/, "").split("\n");
    const head = [];
    while (lines.length && !isTableLine(lines[0])) head.push(lines.shift());
    return { head, rows: lines };
  };
  const original = split(ours);
  const before = split(base);
  const after = split(theirs);
  // 원래 줄과 변환기 줄은 같은 행끼리 짝이다 (변환기는 칸 너비와 \ 표기만 바꾼다)
  if (!original.rows.length || original.rows.length !== before.rows.length || !after.rows.length) return null;
  if (![...original.rows, ...before.rows, ...after.rows].every(isTableLine)) return null;
  const keyOf = (line) => {
    const cells = tableCells(line);
    // 구분 행(---)은 줄 맞춤(:)만 본다
    if (cells.every((cell) => /^:?-+:?$/.test(cell))) return cells.map((cell) => `${cell.startsWith(":") ? ":" : ""}-${cell.endsWith(":") ? ":" : ""}`).join("\u0000");
    return cells.join("\u0000");
  };
  const beforeKeys = before.rows.map(keyOf);
  const compact = (line) => `| ${tableCells(line).join(" | ")} |`;
  // 원래 행의 줄 머리 공백과 줄 끝(행 끝 공백, CRLF 원고의 \r)을 고친 행에도 그대로 둔다.
  // 전에는 고친 행만 \r이 빠져 그 줄만 \n으로 저장되었다(CRLF 원고의 표).
  const leadOf = (line) => /^[ \t]*/.exec(line)[0];
  const endOf = (line) => /[ \t\r]*$/.exec(line)[0];
  const crlf = original.rows.filter((line) => line.endsWith("\r")).length * 2 > original.rows.length;
  const dressLike = (row, like) => `${leadOf(like)}${row.trim()}${endOf(like)}`;
  const build = (mergeRows) => {
    const used = new Set();
    const rows = after.rows.map((line, index) => {
      const key = keyOf(line);
      // 제목 행·구분 행은 제자리끼리, 나머지 행은 같은 내용의 원래 행 중 아직 쓰지 않은 것 (제자리를 먼저)
      let found = -1;
      if (index < 2) found = beforeKeys[index] === key ? index : -1;
      else if (beforeKeys[index] === key && !used.has(index)) found = index;
      else found = beforeKeys.findIndex((other, at) => at >= 2 && other === key && !used.has(at));
      if (found >= 0) {
        used.add(found);
        return original.rows[found];
      }
      // 같은 자리의 행을 고쳤으면 그 행 안에서도 고친 칸만 바꾼다
      const sameCells = index < before.rows.length && tableCells(before.rows[index]).length === tableCells(line).length;
      if (mergeRows && sameCells && !used.has(index)) {
        const merged = mergeSpelling(compact(before.rows[index]), original.rows[index].trim(), compact(line), () => true);
        if (merged != null) return dressLike(merged, original.rows[index]);
      }
      // 같은 자리의 원래 행 줄 끝을 따른다 (새 행은 원고의 줄바꿈을 따른다)
      return index < original.rows.length ? dressLike(compact(line), original.rows[index]) : compact(line);
    });
    // CRLF 원고: 마지막 행이 아닌 행은 \r로 끝나게, 마지막 행은 원래 마지막 행처럼
    if (crlf) {
      const lastEnd = endOf(original.rows.at(-1)).endsWith("\r");
      rows.forEach((row, index) => {
        const wantsCr = index < rows.length - 1 || lastEnd;
        if (wantsCr && !row.endsWith("\r")) rows[index] = `${row}\r`;
        else if (!wantsCr && row.endsWith("\r")) rows[index] = row.slice(0, -1);
      });
    }
    // 표 위 칸 너비 메모 등 머리 줄도 원래 줄이 같으면 원래 줄 그대로 (줄 끝 \r 포함)
    const head = after.head.map((line, index) => (original.head[index]?.trim() === line.trim() ? original.head[index] : line));
    return [...head, ...rows].join("\n");
  };
  for (const mergeRows of [true, false]) {
    const merged = build(mergeRows);
    if (merged !== theirs && accept(merged)) return merged;
  }
  return null;
};

/**
 * 고친 블록의 마크다운에 원래 표기를 되살린다.
 * @param {string} base 고치기 전 블록을 변환기가 쓴 것
 * @param {string} ours 고치기 전 블록의 원문
 * @param {string} theirs 고친 블록을 변환기가 쓴 것
 * @param {(merged: string) => boolean} accept 합친 결과가 theirs와 뜻이 같은지
 * @returns {string|null} 합친 마크다운. 되살릴 표기가 없거나 뜻이 달라지면 null (theirs를 쓴다)
 */
export const mergeSpelling = (base, ours, theirs, accept) => {
  if (base === ours || base === theirs) return null;
  // 표 줄의 칸 너비(공백·---)를 줄인 것으로 먼저 견준다. 칸 하나를 고치면 변환기가 모든 행의 너비를 다시 맞춰서,
  // 상자(:::div) 안 표처럼 다른 블록에 든 표는 고친 칸 말고 모든 행이 바뀌었다. 뜻이 달라지면(코드 안 | 줄 등) 원래대로 견준다.
  const attempts = [[base, theirs]];
  const compactBase = compactTableLines(base);
  const compactTheirs = compactTableLines(theirs);
  if (compactBase !== base || compactTheirs !== theirs) attempts.unshift([compactBase, compactTheirs]);
  const tried = new Set();
  for (const [from, to] of attempts) {
    if (from === to) continue;
    const spelling = diffRegions(from, ours);
    const edits = spelling && diffRegions(from, to);
    if (!spelling || !edits) continue;
    for (const side of ["left", "right"]) {
      const merged = applyEdits(spelling, edits, ours, to, side);
      if (merged == null || tried.has(merged)) continue;
      tried.add(merged);
      if (merged !== theirs && accept(merged)) return merged;
    }
  }
  return null;
};

/** 표 줄마다 칸 너비 맞춤을 없앤 글 ("| 가   | 나 |" → "| 가 | 나 |", "| ---- | :---: |" → "| --- | :---: |") */
const compactTableLines = (text) =>
  text
    .split("\n")
    .map((line) => {
      const cells = tableCells(line);
      if (!cells) return line;
      const lead = /^[ \t>]*/.exec(line)[0];
      const end = /[ \t\r]*$/.exec(line)[0];
      const separator = cells.every((cell) => /^:?-+:?$/.test(cell));
      const body = separator ? cells.map((cell) => `${cell.startsWith(":") ? ":" : ""}---${cell.endsWith(":") ? ":" : ""}`) : cells;
      return `${lead}| ${body.join(" | ")} |${end.includes("\r") ? "\r" : ""}`;
    })
    .join("\n");
