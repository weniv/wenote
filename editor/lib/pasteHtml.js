// 다른 프로그램에서 붙여 넣는 HTML 다듬기 (ContentEditor의 transformPastedHTML·transformPasted, 2026-11-10)
//
// 날마다 겪던 것 셋:
// 1. 워드에서 복사한 목록이 문단으로 들어와 글머리가 "l  첫째 항목"(Wingdings 글자)·번호가 "1\.      하나"로 남았다.
//    워드는 목록을 <ul>/<ol>로 주지 않고, 문단마다 style="mso-list:l0 level1 lfo1"과 글머리 글자(<![if !supportLists]> …
//    <span style="mso-list:Ignore">l</span> … <![endif]>)를 붙여 준다. → 이어진 목록 문단을 깊이(level)대로 <ul>/<ol>로 감싸고 글머리는 뗀다.
// 2. 체크 상자 목록(깃허브·위니버시티 공개 화면처럼 렌더된 마크다운의 <li><input type="checkbox" checked>, 구글 문서의
//    <li role="checkbox" aria-checked="true">)이 체크 없는 글머리 목록이 되었다. 편집기의 할 일 항목은 li[data-type="taskItem"]만
//    읽는다(Tiptap TaskItem). → 그 모양으로 바꾼다. 체크 상자 없는 항목이 섞이면 체크 상자 없는 할 일 항목(data-plain, MixedTaskItem).
// 3. 구글 문서의 빈 줄(블록 사이 <br>)이 줄바꿈 하나만 든 문단이 되어 마크다운에 "<br>" 한 줄로 저장되었다.
//    → 붙여 넣는 조각에서 줄바꿈만 든 문단은 빈 문단으로 (pastedBlankLines). 손으로 Enter를 친 빈 줄과 같아진다.
// 이어서 (2026-11-11):
// 4. 병합 칸(colspan·rowspan)이 든 표(엑셀 제목 줄·웹 글 표)는 마크다운으로 쓸 수 없어, 저장본에서 아래 칸들이 왼쪽으로 밀렸다
//    (편집 화면은 병합된 채 보여 화면과 저장본·웹 공개 화면이 달랐다). → 병합을 풀고 빈 칸으로 채운다(글은 왼쪽 위 칸에).
// 5. ChatGPT 답을 끌어 복사하면 코드 블록(<pre>) 안의 언어 이름·'코드 복사' 단추 글자가 코드와 섞여, 언어 이름만 든 코드 블록 +
//    '코드 복사' 문단 + 줄마다 글 속 코드로 깨졌다. → <pre> 안에 <code>가 하나뿐이고 그 밖의 글이 짧은 머리(언어·단추)뿐이면
//    <pre>에 그 <code>만 남긴다(언어는 code의 class "language-…"에서 읽힌다).
//    렌더된 마크다운(교재·블로그 공개 화면·ChatGPT)의 코드는 끝에 줄바꿈이 하나 붙어 있어(<code>…\n</code>) 코드 블록 끝에
//    빈 줄이 하나 더 생겼다. → 끝 줄바꿈 하나를 뗀다.
// 6. 웹 문서 제목의 고리 링크가 제목에 붙어 들어왔다: "## 소개[#](#intro)"·"[¶]"(MkDocs)·"[​]"(Docusaurus, 너비 없는 글자)·
//    "## [구문](#syntax)"(MDN), 위키백과는 "## 역사\[[편집](…)\]". → 제목 안 '#…' 링크는 풀고(고리 글자뿐이면 뗀다),
//    위키백과 편집 단추(.mw-editsection)는 뗀다. 제목 밖·바깥 주소 링크는 그대로.
// 편집기 안에서 복사한 것(data-pm-slice가 있다)은 건드리지 않는다. 글자로 붙이기(Ctrl+Shift+V)·마크다운 글자는 여기를 지나지 않는다.
import { Fragment, Slice } from "@tiptap/pm/model";

/** 편집기(ProseMirror)가 복사한 HTML인가 */
export const isEditorClipboardHtml = (html) => /\bdata-pm-slice=/.test(String(html || ""));

// ProseMirror(readHTML)가 표로 감싸 읽는 조각(<tr>·<td>로 시작). 다시 쓰면 그 모양이 깨지므로 건드리지 않는다
const TABLE_FRAGMENT = /^(?:thead|tbody|tfoot|caption|colgroup|col|tr|td|th)$/i;
const LEADING_METAS = /^(\s*<meta [^>]*>)*/i;

/**
 * 붙여 넣는 HTML을 편집기가 읽을 수 있는 모양으로 다듬는다. 고칠 것이 없으면 받은 글 그대로 돌려준다.
 * @param {string} html 클립보드의 text/html
 * @param {Document} [ownerDocument] 화면의 document (조각을 읽을 빈 문서를 만든다. 이미지·스크립트는 읽지도 돌지도 않는다)
 */
export const cleanPastedHtml = (html, ownerDocument = globalThis.document) => {
  if (typeof html !== "string" || !html || isEditorClipboardHtml(html) || !ownerDocument?.implementation) return html;
  const word = /mso-list/i.test(html);
  const tasks = /type\s*=\s*["']?checkbox|role\s*=\s*["']?checkbox/i.test(html);
  const spans = /<t[dh]\b[^>]*\b(?:col|row)span\s*=/i.test(html);
  const codes = /<pre\b/i.test(html);
  const headings = /<h[1-6]\b/i.test(html) && /href\s*=\s*["']?\s*#|mw-editsection/i.test(html);
  if (!word && !tasks && !spans && !codes && !headings) return html;
  const firstTag = /<([a-z][^>\s/]*)/i.exec(html.replace(LEADING_METAS, ""));
  if (firstTag && TABLE_FRAGMENT.test(firstTag[1])) return html;
  let root;
  try {
    const scratch = ownerDocument.implementation.createHTMLDocument("");
    root = scratch.createElement("div");
    root.innerHTML = html;
  } catch {
    return html;
  }
  let changed = false;
  if (word) changed = wrapWordLists(root) || changed;
  if (tasks) changed = markTaskLists(root) || changed;
  if (spans) changed = splitMergedCells(root) || changed;
  if (codes) changed = tidyCodeBlocks(root) || changed;
  if (headings) changed = dropHeadingAnchors(root) || changed;
  return changed ? root.innerHTML : html;
};

// ── 1. 워드 목록 ──────────────────────────────────────────────────────────────

const MSO_LIST = /mso-list:\s*l(\d+)\s+level(\d+)(?:\s+lfo(\d+))?/i;
const MSO_IGNORE = /mso-list:\s*ignore/i;
// 번호 목록으로 볼 번호: 1. 1) (1) 1.2. a. A) i. Ⅱ. 가. (가) ①
const ORDERED_MARKER = /^(?:\(?\d{1,4}(?:\.\d{1,4})*[.)]|\(\d{1,4}\)|\(?[a-z][.)]|\([a-z]\)|\(?[ivxlcdm]{1,6}[.)]|\(?[Ⅰ-ⅿ][.)]|\(?[가-힣][.)]|\([가-힣]\)|[①-⑳])$/i;
/**
 * 워드 글머리의 종류. 한 글자(숫자 아님)는 글머리 기호(Wingdings "l"·"n"·"§", Symbol "·", Courier "o" 등)라 뗀다.
 * "제1조"·"1단계"처럼 마크다운 목록으로 쓸 수 없는 번호는 글로 남긴다(목록으로 바꾸지 않는다).
 */
const markerKind = (marker) => {
  if (ORDERED_MARKER.test(marker)) return "ordered";
  if (Array.from(marker).length <= 1 && !/\d/.test(marker)) return "bullet";
  return "text";
};
// 빈 글(trim()은 &nbsp;도 지운다)·주석
const isBlank = (node) => node.nodeType === 8 || (node.nodeType === 3 && !node.data.trim());
const elementsOf = (root, selector) => Array.from(root.querySelectorAll(selector));

/**
 * 목록 문단에서 워드가 붙인 글머리(번호)를 떼고 그 글을 돌려준다.
 * <![if !supportLists]> … <![endif]> 사이(브라우저는 이 둘을 주석으로 읽는다)가 글머리다. 없으면 mso-list:Ignore 칸.
 */
const takeWordMarker = (paragraph) => {
  let marker = "";
  let found = false;
  const walker = paragraph.ownerDocument.createTreeWalker(paragraph, 128 /* NodeFilter.SHOW_COMMENT */);
  const starts = [];
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (/^\[if !supportLists\]$/i.test(node.data.trim())) starts.push(node);
  for (const start of starts) {
    const removed = [];
    let node = start.nextSibling;
    while (node && !(node.nodeType === 8 && /^\[endif\]$/i.test(node.data.trim()))) {
      removed.push(node);
      node = node.nextSibling;
    }
    // 끝 주석이 같은 자리에 없으면 이 방법은 쓰지 않는다 (아래 mso-list:Ignore 칸으로)
    if (!node) continue;
    found = true;
    marker += removed.map((item) => item.textContent).join("");
    removed.forEach((item) => item.remove());
    start.remove();
    node.remove();
  }
  if (!found) {
    for (const ignore of elementsOf(paragraph, "[style]")) {
      // 앞에서 뗀 칸 안의 것은 건너뛴다 (조각은 문서에 붙지 않아 isConnected가 늘 false라 contains로 본다)
      if (!paragraph.contains(ignore) || !MSO_IGNORE.test(ignore.getAttribute("style"))) continue;
      marker += ignore.textContent;
      ignore.remove();
      found = true;
    }
  }
  return found ? marker.replace(/\s+/g, "") : null;
};

/** 워드 목록 문단을 <ul>/<ol>로 감싼다. 바꾼 것이 있으면 true */
const wrapWordLists = (root) => {
  const doc = root.ownerDocument;
  const items = new Map();
  let changed = false;
  for (const element of elementsOf(root, "p, h1, h2, h3, h4, h5, h6, div")) {
    const match = MSO_LIST.exec(element.getAttribute("style") || "");
    if (!match) continue;
    const marker = takeWordMarker(element);
    if (marker === null) continue;
    changed = true;
    const kind = markerKind(marker);
    // 번호를 붙인 제목·표 칸 안의 목록 문단·목록으로 쓸 수 없는 번호는 목록으로 바꾸지 않는다:
    // 번호는 글로 남기고(띄어쓰기 하나) 글머리 기호는 뗀다
    if (element.tagName !== "P" || element.closest("td, th, li") || kind === "text") {
      if (kind !== "bullet" && marker) element.insertBefore(doc.createTextNode(`${marker} `), element.firstChild);
      continue;
    }
    items.set(element, { level: Math.max(1, Number(match[2]) || 1), key: match[3] ?? match[1], ordered: kind === "ordered", marker });
  }
  if (!items.size) return changed;
  const done = new Set();
  for (const first of items.keys()) {
    if (done.has(first)) continue;
    // 이어진 목록 문단 (사이의 빈 글·주석은 함께 치운다)
    const run = [first];
    const between = [];
    for (let node = first.nextSibling; node; node = node.nextSibling) {
      if (isBlank(node)) {
        between.push(node);
        continue;
      }
      if (node.nodeType === 1 && items.has(node)) {
        run.push(node);
        continue;
      }
      break;
    }
    run.forEach((item) => done.add(item));
    const tops = [];
    const stack = [];
    for (const paragraph of run) {
      const info = items.get(paragraph);
      const tag = info.ordered ? "OL" : "UL";
      // 깊이는 한 단계씩만 들어간다 (워드에서 첫 항목만 골라 복사하면 level2부터 올 수 있다)
      const level = Math.min(info.level, stack.length + 1);
      stack.length = Math.min(stack.length, level);
      let current = stack[level - 1];
      // 같은 깊이에서 글머리 ↔ 번호가 바뀌거나, 맨 위에서 다른 목록(lfo)이 시작되면 새 목록
      if (current && (current.list.tagName !== tag || (level === 1 && current.key !== info.key))) {
        stack.length = level - 1;
        current = null;
      }
      if (!current) {
        const list = doc.createElement(tag);
        const start = info.ordered ? /^\(?(\d{1,4})/.exec(info.marker) : null;
        if (start && Number(start[1]) !== 1) list.setAttribute("start", String(Number(start[1])));
        if (level === 1) tops.push(list);
        else stack[level - 2].list.lastElementChild.appendChild(list);
        current = { list, key: info.key };
        stack[level - 1] = current;
      }
      const item = doc.createElement("li");
      const body = doc.createElement("p");
      while (paragraph.firstChild) body.appendChild(paragraph.firstChild);
      item.appendChild(body);
      current.list.appendChild(item);
    }
    tops.forEach((list) => first.parentNode.insertBefore(list, first));
    between.forEach((node) => node.remove());
    run.forEach((paragraph) => paragraph.remove());
  }
  return true;
};

// ── 2. 체크 상자 목록 ──────────────────────────────────────────────────────────

// 항목 맨 앞(빈 글을 건너뛰고 p·label·span 안으로 들어가며)의 체크 상자
const leadingCheckbox = (element) => {
  let node = element.firstChild;
  while (node) {
    if (isBlank(node)) {
      node = node.nextSibling;
      continue;
    }
    if (node.nodeType !== 1) return null;
    if (node.tagName === "INPUT") return String(node.getAttribute("type") || "").toLowerCase() === "checkbox" ? node : null;
    if (node.tagName === "P" || node.tagName === "LABEL" || node.tagName === "SPAN") {
      node = node.firstChild;
      continue;
    }
    return null;
  }
  return null;
};

/** 할 일 항목이면 체크 여부(체크 상자는 뗀다), 아니면 null */
const taskStateOf = (item) => {
  // 구글 문서: <li role="checkbox" aria-checked="true"><img 체크 상자 그림><p>글</p></li>
  if (String(item.getAttribute("role") || "").toLowerCase() === "checkbox") {
    const checked = item.getAttribute("aria-checked") === "true";
    for (let node = item.firstChild; node; ) {
      const next = node.nextSibling;
      if (isBlank(node)) {
        node = next;
        continue;
      }
      if (node.nodeType === 1 && node.tagName === "IMG") node.remove();
      else break;
      node = next;
    }
    // 체크한 항목에 구글이 저절로 긋는 취소선은 뗀다 (체크 상자가 이미 보여 준다)
    if (checked) {
      for (const styled of [item, ...elementsOf(item, "[style]")]) {
        const style = styled.getAttribute("style");
        if (style && /line-through/i.test(style)) styled.setAttribute("style", style.replace(/text-decoration(?:-line)?\s*:\s*line-through\s*;?/gi, ""));
      }
      for (const strike of elementsOf(item, "s, strike, del")) strike.replaceWith(...strike.childNodes);
    }
    return checked;
  }
  // 렌더된 마크다운(깃허브·위니버시티 공개 화면): <li class="task-list-item"><input type="checkbox" checked disabled> 글</li>
  const box = leadingCheckbox(item);
  if (!box) return null;
  const checked = box.hasAttribute("checked");
  const after = box.nextSibling;
  box.remove();
  if (after?.nodeType === 3) after.data = after.data.replace(/^\s+/, "");
  return checked;
};

/** 체크 상자 목록을 편집기의 할 일 목록 모양으로. 바꾼 것이 있으면 true */
const markTaskLists = (root) => {
  const lists = new Set();
  for (const item of elementsOf(root, "li")) {
    const checked = taskStateOf(item);
    if (checked === null) continue;
    item.setAttribute("data-type", "taskItem");
    item.setAttribute("data-checked", String(checked));
    const list = item.parentElement;
    if (list && (list.tagName === "UL" || list.tagName === "OL")) lists.add(list);
  }
  if (!lists.size) return false;
  for (let list of lists) {
    // 할 일 목록은 <ul>로만 읽는다 (번호 목록에 체크 상자가 든 경우)
    if (list.tagName === "OL") {
      const ul = list.ownerDocument.createElement("ul");
      while (list.firstChild) ul.appendChild(list.firstChild);
      list.replaceWith(ul);
      list = ul;
    }
    list.setAttribute("data-type", "taskList");
    // 체크 상자 없는 항목은 체크 상자 없는 할 일 항목으로 (마크다운에서는 "- 글", editorExtensions.js MixedTaskItem)
    for (const child of Array.from(list.children)) {
      if (child.tagName !== "LI" || child.getAttribute("data-type") === "taskItem") continue;
      child.setAttribute("data-type", "taskItem");
      child.setAttribute("data-checked", "false");
      child.setAttribute("data-plain", "");
    }
  }
  return true;
};

// ── 4. 병합 칸이 든 표 ──────────────────────────────────────────────────────────

// 이보다 넓어지는 표는 손대지 않는다 (잘못 적힌 colspan=1000 같은 것으로 칸을 수천 개 만들지 않게)
const MAX_SPLIT_COLUMNS = 64;

/**
 * 병합 칸(colspan·rowspan)을 풀어 모든 줄의 칸이 제자리에 오게 한다. 글은 병합 칸의 왼쪽 위 칸에 두고 나머지는 빈 칸.
 * 마크다운 표는 칸 병합이 없어, 병합을 둔 채 넣으면 저장할 때 아래 줄의 칸들이 왼쪽으로 밀렸다. 바꾼 것이 있으면 true
 */
const splitMergedCells = (root) => {
  let changed = false;
  for (const table of elementsOf(root, "table")) {
    const rows = Array.from(table.rows);
    if (!rows.some((row) => Array.from(row.cells).some((cell) => cell.colSpan > 1 || cell.rowSpan !== 1))) continue;
    // 줄마다 칸 자리: { cell } 은 원래 칸, { from } 은 위·왼쪽 병합 칸이 덮던 자리
    const grid = rows.map(() => []);
    rows.forEach((row, r) => {
      // 세로 병합은 같은 묶음(thead·tbody) 안에서만 (HTML 규칙)
      let groupEnd = r + 1;
      while (groupEnd < rows.length && rows[groupEnd].parentNode === row.parentNode) groupEnd += 1;
      let c = 0;
      for (const cell of Array.from(row.cells)) {
        while (grid[r][c]) c += 1;
        const colSpan = Math.max(1, cell.colSpan || 1);
        const rowSpan = cell.rowSpan === 0 ? groupEnd - r : Math.min(Math.max(1, cell.rowSpan || 1), groupEnd - r);
        for (let dr = 0; dr < rowSpan; dr += 1) {
          for (let dc = 0; dc < colSpan && c + dc <= MAX_SPLIT_COLUMNS; dc += 1) grid[r + dr][c + dc] = dr || dc ? { from: cell } : { cell };
        }
        c += colSpan;
      }
    });
    if (grid.some((slots) => slots.length > MAX_SPLIT_COLUMNS)) continue;
    const doc = table.ownerDocument;
    rows.forEach((row, r) => {
      const cells = [];
      // 빈 자리(윗줄 병합 칸 사이에 칸이 모자란 줄)도 빈 칸으로 채워 오른쪽 칸이 밀리지 않게
      for (let c = 0; c < grid[r].length; c += 1) {
        const slot = grid[r][c];
        if (slot?.cell) {
          slot.cell.removeAttribute("colspan");
          slot.cell.removeAttribute("rowspan");
          cells.push(slot.cell);
        } else cells.push(doc.createElement(slot?.from.tagName === "TH" ? "th" : "td"));
      }
      row.replaceChildren(...cells);
    });
    changed = true;
  }
  return changed;
};

// ── 5. 머리(언어 이름·복사 단추)가 든 코드 블록 ───────────────────────────────────

// 코드 밖 글이 이보다 길면 머리가 아니라 본문으로 본다 (<pre>실행: <code>npm i</code> 그다음 …</pre> 같은 것은 그대로)
const MAX_CODE_HEADER_CHARS = 40;

/** <pre> 안에서 <code>를 감싼 머리·단추를 떼어 <pre><code>만 남긴다. 바꿨으면 true */
const keepOnlyCode = (pre) => {
  const codes = pre.getElementsByTagName("code");
  if (codes.length !== 1) return false;
  const code = codes[0];
  // 이미 <pre><code>…</code></pre> 꼴이면 그대로
  if (code.parentNode === pre && Array.from(pre.childNodes).every((node) => node === code || isBlank(node))) return false;
  // 머리는 블록(div)·단추 안에 있다. <pre> 바로 아래 글과 섞인 code(글 속 코드)는 본문이라 그대로
  if (!pre.querySelector("div, button")) return false;
  // 머리는 코드 앞에 있다. 코드 뒤에 단추 밖 글이 있으면(<div>$ <code>npm i</code></div><div>added 3 packages</div>) 본문이라 그대로
  // (2026-11-11 독립 검토 지적 2 — 전에는 코드 뒤 글까지 말없이 지웠다)
  const walker = pre.ownerDocument.createTreeWalker(pre, 4 /* NodeFilter.SHOW_TEXT */);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.data.trim() || code.contains(node) || node.parentElement?.closest("button")) continue;
    if (code.compareDocumentPosition(node) & 4 /* Node.DOCUMENT_POSITION_FOLLOWING */) return false;
  }
  const outside = pre.textContent.replace(code.textContent, "").replace(/\s+/g, " ").trim();
  if (outside.length > MAX_CODE_HEADER_CHARS) return false;
  pre.replaceChildren(code);
  return true;
};

/** 코드 끝 줄바꿈 하나를 뗀다 (렌더된 마크다운의 <code>…\n</code>). 뗐으면 true */
const trimTrailingNewline = (pre) => {
  const walker = pre.ownerDocument.createTreeWalker(pre, 4 /* NodeFilter.SHOW_TEXT */);
  let last = null;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) if (node.data) last = node;
  if (!last || !/\r?\n$/.test(last.data) || !pre.textContent.replace(/\r?\n$/, "")) return false;
  last.data = last.data.replace(/\r?\n$/, "");
  return true;
};

/** 붙여 넣는 코드 블록 다듬기. 바꾼 것이 있으면 true */
const tidyCodeBlocks = (root) => {
  let changed = false;
  for (const pre of elementsOf(root, "pre")) {
    if (keepOnlyCode(pre)) changed = true;
    if (trimTrailingNewline(pre)) changed = true;
  }
  return changed;
};

// ── 6. 제목의 고리 링크 ────────────────────────────────────────────────────────

// 고리 링크 글자: 비었거나(그림·svg 아이콘) #·¶·§·🔗와 너비 없는 글자뿐
const ANCHOR_MARK = /^[\s​-‍⁠﻿#¶§🔗]*$/u;

/** 제목 안 '#…' 링크를 풀고(고리 글자뿐이면 뗀다) 위키백과 [편집]을 뗀다. 바꾼 것이 있으면 true */
const dropHeadingAnchors = (root) => {
  let changed = false;
  for (const edit of elementsOf(root, ".mw-editsection")) {
    edit.remove();
    changed = true;
  }
  for (const link of elementsOf(root, "h1 a[href], h2 a[href], h3 a[href], h4 a[href], h5 a[href], h6 a[href]")) {
    // (root는 문서에 붙지 않은 조각이라 isConnected는 늘 false다. 앞에서 뗀 링크인지는 root.contains로 본다)
    if (!root.contains(link) || !link.getAttribute("href").trim().startsWith("#")) continue;
    if (ANCHOR_MARK.test(link.textContent)) link.remove();
    else link.replaceWith(...link.childNodes);
    changed = true;
  }
  return changed;
};

// ── 3. 빈 줄 ─────────────────────────────────────────────────────────────────

const CELL_TYPES = new Set(["tableCell", "tableHeader"]);

/**
 * 붙여 넣는 조각에서 줄바꿈만 든 문단(구글 문서 블록 사이 <br>)을 그 수만큼의 빈 문단으로 바꾼다.
 * 조각 전체가 그런 문단 하나뿐이면(줄바꿈만 복사해 글 가운데 붙이는 경우) 그대로 둔다. 표 칸 안은 그대로 둔다
 * (칸 안 줄은 마크다운에서 <br>로만 쓸 수 있다).
 * @param {import("@tiptap/pm/model").Slice} slice
 * @param {import("@tiptap/pm/model").Schema} schema
 */
export const pastedBlankLines = (slice, schema) => {
  const { paragraph, hardBreak } = schema.nodes;
  if (!paragraph || !hardBreak || !slice?.content?.childCount) return slice;
  const onlyBreaks = (node) => node.type === paragraph && node.childCount > 0 && node.content.content.every((child) => child.type === hardBreak);
  if (slice.content.childCount === 1 && onlyBreaks(slice.content.firstChild)) return slice;
  let changed = false;
  const mapFragment = (fragment, parent) => {
    const nodes = [];
    fragment.forEach((child) => {
      if (onlyBreaks(child) && !CELL_TYPES.has(parent?.type.name)) {
        changed = true;
        for (let index = 0; index < child.childCount; index += 1) nodes.push(paragraph.create());
        return;
      }
      nodes.push(child.isTextblock || child.isLeaf ? child : child.copy(mapFragment(child.content, child)));
    });
    return Fragment.fromArray(nodes);
  };
  const content = mapFragment(slice.content, null);
  return changed ? new Slice(content, slice.openStart, slice.openEnd) : slice;
};
