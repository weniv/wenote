// 쪽 윤곽: 인쇄(PDF)했을 때 쪽이 나뉘는 자리를 찾고, 화면을 종이 단위로 나누는 데 필요한 간격을 정한다.
//
// 본문 폭과 서식을 인쇄할 때와 같게 그려 두고, 블록을 위에서부터 쌓아 가며 쪽 높이를 넘는 곳을 찾는다.
// 브라우저 인쇄 규칙을 따른다.
// - 표·코드·인용·그림·제목처럼 끊지 않는 블록(break-inside: avoid)은 통째로 다음 쪽으로 넘긴다.
// - 제목은 다음 블록과 함께 넘긴다 (break-after: avoid).
// - 글 문단은 줄 사이에서 나누되, 쪽 끝과 다음 쪽 처음에 적어도 두 줄씩 남긴다 (orphans·widows).
//   쪽 끝에 두 줄을 남길 수 없으면 문단을 통째로 넘긴다. 다음 쪽에 두 줄을 남기면 쪽 끝이 두 줄보다 적어지는 때는
//   (세 줄 문단에 두 줄 자리) 인쇄처럼 다음 쪽 규칙을 버린다.
// - break-before/after: page는 그 자리에서 쪽을 나눈다.
//
// 쪽을 나눈 자리(anchor)마다 다음 종이의 위쪽 여백 아래로 내용을 밀어 내린다 (planSpacers, pageGaps.js).
// 밀어 내리는 간격은 화면에만 있고 문서에는 들어가지 않는다. 잴 때는 간격을 숨기고 잰다(:root.paper-measuring).

/** 줄 중간·표 행 사이에 끼우는 간격 요소 */
export const GAP_ATTRIBUTE = "data-page-gap";
/** 블록을 통째로 넘길 때 위쪽 간격을 늘리는 요소 (style의 --page-gap-margin) */
export const GAP_MARGIN_ATTRIBUTE = "data-page-gap-margin";

const AVOID_TAGS = new Set(["TABLE", "TR", "PRE", "BLOCKQUOTE", "IMG", "FIGURE", "SVG", "svg", "VIDEO", "CANVAS"]);
const HEADING = /^H[1-6]$/;
const BLOCK_DISPLAY = /^(block|flow-root|list-item|table|table-row-group|table-header-group|table-footer-group|table-row|flex|grid)$/;
const FORCED_BREAK = /^(page|always|left|right|recto|verso)$/;
// 인쇄(Chromium PDF)는 쪽 본문 높이를 올림한 정수 px까지 한 쪽에 담는다. 잰 값(A4, 위 20·아래 15mm):
// 본문 990.24px → 991.0까지 들어가고 991.1은 넘어감, 987.97px → 988.0, 989.74px → 990.0.
// 화면과 인쇄의 줄 위치는 쪽 끝에서 1px 안팎 다르다(화면에서 쪽 끝 990.7px인 줄을 인쇄는 넘겼고, 988.9px인 줄은 담았다).
// 그 차이만큼 덜 채운다. (예전에는 2px 일찍 나눠, 쪽 끝에 딱 맞게 들어가는 줄을 화면에서만 다음 쪽으로 넘겼다)
const FIT_SLACK = 1;
const printableHeight = (fullPageHeight) => Math.ceil(fullPageHeight - 0.001) - FIT_SLACK;

const isGap = (element) => !!element.hasAttribute?.(GAP_ATTRIBUTE);

// 흐름에 없는 요소: 숨긴 요소, 겹쳐 띄운 요소, 상자 없는 자리표(떠 있는 그림의 .floating-image-anchor, display: contents).
// 쪽 첫 블록의 '앞 블록'이나 제목 다음 블록을 찾을 때 건너뛴다 (자리표의 위치는 0이라 간격을 잘못 잰다).
const isOutOfFlow = (element, view) => {
  if (isGap(element)) return true;
  const style = view.getComputedStyle(element);
  return style.display === "none" || style.display === "contents" || style.position === "absolute" || style.position === "fixed";
};

/**
 * 흐름에 있는 바로 앞 블록. 바깥 블록의 첫 블록(목록의 첫 항목, 그 항목의 첫 문단)이면 바깥 블록의 앞 블록을 본다.
 * 제목 다음 목록의 첫 항목을 넘길 때 제목도 함께 넘기려고 쓴다.
 */
const previousInFlow = (element, root, view) => {
  for (let current = element; current && current !== root; current = current.parentElement) {
    let previous = current.previousElementSibling;
    while (previous && isOutOfFlow(previous, view)) previous = previous.previousElementSibling;
    if (previous) return previous;
  }
  return null;
};

/** 다음 블록과 떨어지면 안 되는 블록: 제목, 칸이 모두 머리 칸(th)인 표 행 */
const keepsWithNext = (element) =>
  HEADING.test(element.tagName) ||
  (element.tagName === "TR" && element.children.length > 0 && Array.from(element.children).every((cell) => cell.tagName === "TH"));

// 겹쳐 띄운 요소(코드 블록 머리줄 등)는 흐름에 없으니 세지 않는다
const hasBlockChildren = (element, view) =>
  Array.from(element.children).some((child) => {
    if (isGap(child)) return false;
    const style = view.getComputedStyle(child);
    return BLOCK_DISPLAY.test(style.display) && style.position !== "absolute" && style.position !== "fixed";
  });

/**
 * 글 블록의 줄들 (위에서부터, root 기준 위치). 글자 상자에 줄 간격(half-leading)을 더해 실제 줄 높이로 잰다.
 * 인쇄는 줄 상자 단위로 쪽을 나누기 때문이다.
 */
const linesOf = (element, origin, lineHeight) => {
  const range = element.ownerDocument.createRange();
  range.selectNodeContents(element);
  const lines = [];
  const rects = Array.from(range.getClientRects())
    .filter((rect) => rect.height > 0)
    .map((rect) => {
      const leading = lineHeight > rect.height ? (lineHeight - rect.height) / 2 : 0;
      return { top: rect.top - origin - leading, bottom: rect.bottom - origin + leading };
    })
    .sort((a, b) => a.top - b.top);
  for (const rect of rects) {
    const last = lines[lines.length - 1];
    // 같은 줄의 글자 조각(굵게·링크 등)은 세로 범위가 겹친다
    if (last && rect.top < last.bottom - 2) {
      last.top = Math.min(last.top, rect.top);
      last.bottom = Math.max(last.bottom, rect.bottom);
    } else lines.push({ ...rect });
  }
  return lines;
};

/** lineTop에서 시작하는 줄의 첫 글자 자리 (글자 노드, 위치). 찾지 못하면 null */
const lineStartOf = (element, lineTop, origin) => {
  const doc = element.ownerDocument;
  const walker = doc.createTreeWalker(element, 4 /* NodeFilter.SHOW_TEXT */);
  const range = doc.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.length || node.parentElement?.closest(`[${GAP_ATTRIBUTE}]`)) continue;
    range.selectNodeContents(node);
    const rects = range.getClientRects();
    if (!rects.length || rects[rects.length - 1].bottom - origin < lineTop + 1) continue;
    for (let offset = 0; offset < node.length; offset += 1) {
      range.setStart(node, offset);
      range.setEnd(node, offset + 1);
      const charRects = range.getClientRects();
      const rect = charRects[charRects.length - 1];
      if (rect && rect.height && rect.top - origin >= lineTop - 0.5) return { node, offset };
    }
  }
  return null;
};

const countOf = (value) => (Number.parseInt(value, 10) > 0 ? Number.parseInt(value, 10) : 2);

/**
 * @param {Element} root 본문이 흐르는 요소 (편집기 본문, iframe의 <html>)
 * @param {number} fullPageHeight 한 쪽 본문 높이 (CSS px)
 * @returns {Array<{ y: number, anchor: object|null }>} root 위쪽에서 잰 쪽 나눔 자리와 그 자리의 요소
 *   anchor: { type: "block", element, top, base } 블록 앞에서 나눈다 (base: 앞 블록 아래, 없으면 이 블록의 바깥 여백 위)
 *           { type: "row", element, top } 표 행 앞에서 나눈다
 *           { type: "line", node, offset, top } 문단의 이 글자부터 다음 쪽이다
 *           null 밀어 내릴 자리가 없다 (한 쪽보다 큰 그림 등)
 */
export const computePageBreaks = (root, fullPageHeight) => {
  if (!root || !(fullPageHeight > 1)) return [];
  const pageHeight = printableHeight(fullPageHeight);
  const view = root.ownerDocument.defaultView;
  const origin = root.getBoundingClientRect().top;
  const breaks = [];
  let pageStart = 0;
  // 글줄은 쪽 안에 들고 상자(안쪽 여백·테두리)만 쪽 끝을 넘은 블록이 있었다: 다음 블록부터 다음 쪽이다
  let breakBeforeNext = false;
  const pushBreak = (y, anchor = null) => {
    if (y > pageStart + 1) {
      breaks.push({ y, anchor });
      pageStart = y;
      return true;
    }
    return false;
  };

  const blockAnchor = (row) => {
    // 표의 첫 행에서 나누면 표를 통째로 넘긴다 (빈 표 테두리만 앞 쪽에 남지 않게)
    const table = row.tagName === "TR" ? row.closest("table") : null;
    const target = table && table.querySelector(`tr:not([${GAP_ATTRIBUTE}])`) === row ? table : row;
    const top = target.getBoundingClientRect().top - origin;
    if (target.tagName === "TR") return { type: "row", element: target, top };
    // 표를 감싼 틀(.tableWrapper)처럼 이 블록 하나만 담은 바깥 요소가 있거나, 바깥 요소의 맨 위에서 시작하는 블록이면
    // (목록 항목의 첫 문단, 체크 목록 항목의 글) 바깥 요소째 넘긴다. 목록 기호·체크 상자가 앞 쪽에 홀로 남지 않게 한다.
    let element = target;
    while (element.parentElement && element.parentElement !== root) {
      const parent = element.parentElement;
      const siblings = Array.from(parent.children).filter((child) => !isGap(child));
      const parentStyle = view.getComputedStyle(parent);
      const contentTop =
        parent.getBoundingClientRect().top + (Number.parseFloat(parentStyle.paddingTop) || 0) + (Number.parseFloat(parentStyle.borderTopWidth) || 0);
      const atStart = element.getBoundingClientRect().top - (Number.parseFloat(view.getComputedStyle(element).marginTop) || 0) <= contentTop + 1;
      if (siblings.length !== 1 && !atStart) break;
      element = parent;
    }
    let previous = element.previousElementSibling;
    while (previous && isOutOfFlow(previous, view)) previous = previous.previousElementSibling;
    const base = previous
      ? previous.getBoundingClientRect().bottom - origin
      : top - (Number.parseFloat(view.getComputedStyle(element).marginTop) || 0);
    return { type: "block", element, top, base };
  };

  const walk = (parent) => {
    const children = Array.from(parent.children).filter((child) => !isGap(child));
    children.forEach((element, index) => {
      const style = view.getComputedStyle(element);
      if (style.display === "none" || style.position === "absolute" || style.position === "fixed") return;
      // 표의 칸 너비 정의(<colgroup>, <col>)는 표 높이만큼 재어지지만 내용이 아니다. 세면 행 사이에서 나누지 못한다.
      if (/^table-column/.test(style.display)) return;
      const rect = element.getBoundingClientRect();
      if (!rect.height) return;
      const top = rect.top - origin;
      const bottom = rect.bottom - origin;
      if (breakBeforeNext) {
        breakBeforeNext = false;
        pushBreak(top, blockAnchor(element));
      }
      if (FORCED_BREAK.test(style.breakBefore)) pushBreak(top, blockAnchor(element));

      // 통째로 다음 쪽으로 넘긴다. 바로 앞이 제목(또는 표의 머리 행)이면 함께 넘긴다.
      // 목록의 첫 항목이면 목록 앞 제목을 본다: 인쇄도 제목 다음(break-after: avoid)에서 나누지 않아 제목이 쪽 끝에 홀로 남지 않는다.
      // 제목이 이어지면(제목 2 바로 다음 제목 3) 맨 앞 제목부터 함께 넘긴다. 인쇄도 이어진 break-after: avoid를 한 덩어리로 본다.
      // 예전에는 바로 앞 제목 하나만 넘겨, 위 제목이 앞 쪽 끝에 홀로 남았다.
      const moveWhole = () => {
        let first = null;
        let firstTop = Infinity;
        for (let previous = previousInFlow(element, root, view); previous && keepsWithNext(previous); previous = previousInFlow(previous, root, view)) {
          const previousTop = previous.getBoundingClientRect().top - origin;
          if (previousTop <= pageStart + 1 || previousTop >= (first ? firstTop : top)) break;
          first = previous;
          firstTop = previousTop;
        }
        return first ? pushBreak(firstTop, blockAnchor(first)) : pushBreak(top, blockAnchor(element));
      };

      const avoid = AVOID_TAGS.has(element.tagName) || HEADING.test(element.tagName) || /avoid/.test(style.breakInside);
      const nested = hasBlockChildren(element, view);
      // 한 쪽보다 큰 끊지 않는 블록(긴 인용·표·코드)도 인쇄(Chromium)는 먼저 다음 쪽 맨 위로 넘긴 뒤 그 안에서 나눈다.
      // 예전에는 그 자리에서 바로 나눠, 큰 인용이 많은 문서가 화면 21쪽·PDF 33쪽처럼 달랐다.
      let movedTall = false;
      let guard = 0;
      while (bottom - pageStart > pageHeight && guard < 1000) {
        guard += 1;
        if (avoid && top > pageStart + 1 && (rect.height <= pageHeight || !movedTall)) {
          if (rect.height > pageHeight) movedTall = true;
          moveWhole();
        } else if (nested) {
          // 안쪽 블록(목록 항목, 표의 행, 구역 안 문단)에서 나눈다
          walk(element);
          break;
        } else if (!avoid) {
          // 글 문단: 넘치는 첫 줄 앞에서 나누되 앞뒤로 두 줄씩 남긴다
          const lines = linesOf(element, origin, Number.parseFloat(style.lineHeight)).filter((line) => line.bottom > pageStart + 1);
          let first = lines.findIndex((line) => line.bottom > pageStart + pageHeight + 0.5);
          if (first < 0) {
            // 글줄은 모두 이 쪽에 든다 (상자의 아래 여백만 넘친다). 여기서 밀어 내릴 자리가 없으니 다음 블록을 다음 쪽으로 보낸다.
            // 밀어 내릴 자리 없이 쪽만 나누면 뒤의 글이 종이 아래 여백과 종이 사이에 그려진다.
            breakBeforeNext = true;
            break;
          }
          const widows = countOf(style.widows);
          const orphans = countOf(style.orphans);
          // 다음 쪽에 두 줄을 남기려다 앞 쪽이 두 줄보다 적어지면, 인쇄(Chromium)는 뒤의 규칙을 버리고 들어가는 만큼 나눈다
          // (세 줄 문단이 두 줄만 들어가면 2 + 1). 문단을 통째로 넘기지 않는다.
          if (lines.length - first < widows && lines.length - widows >= orphans) first = lines.length - widows;
          if (first < orphans && top > pageStart + 1) {
            if (!moveWhole()) pushBreak(pageStart + pageHeight);
            continue;
          }
          const line = lines[Math.max(first, 1)];
          const start = line && lineStartOf(element, line.top, origin);
          if (!line || !pushBreak(line.top, start && { type: "line", ...start, top: line.top })) pushBreak(pageStart + pageHeight);
        } else {
          // 한 쪽보다 큰 그림 같은 블록: 쪽 높이만큼씩 자른다 (화면에서는 밀어 내릴 자리가 없다)
          pushBreak(pageStart + pageHeight);
        }
      }
      if (FORCED_BREAK.test(style.breakAfter)) {
        const next = children[index + 1];
        pushBreak(bottom, next ? blockAnchor(next) : null);
      }
    });
  };

  walk(root);
  return breaks;
};

/**
 * 쪽 나눔 자리마다 얼마나 밀어 내릴지 정한다. k번째 쪽의 본문이 k번째 종이의 위쪽 여백 바로 아래에서 시작하게 한다.
 * 인쇄할 때 쪽 첫 블록의 위쪽 바깥 여백은 없어지므로, 블록의 테두리 위가 종이 본문 위에 오게 맞춘다.
 *
 * @param {Array<{ y: number, anchor: object|null }>} breaks computePageBreaks의 결과 (간격을 숨기고 잰 위치)
 * @param {number} stride 종이 한 장 높이 + 종이 사이 간격 (px)
 * @returns {Array<{ anchor: object, size: number }>}
 *   block: size는 그 블록의 위쪽 바깥 여백(margin-top), line·row: size는 끼울 간격 높이
 */
export const planSpacers = (breaks, stride) => {
  const spacers = [];
  let shift = 0;
  breaks.forEach(({ y, anchor }, index) => {
    if (!anchor) return;
    const target = (index + 1) * stride;
    const from = anchor.type === "block" ? anchor.base : anchor.top;
    spacers.push({ anchor, size: Math.max(0, Math.round((target - (from + shift)) * 10) / 10) });
    // 이 자리 아래 내용은 (target - y)만큼 내려가 있다
    shift = target - y;
  });
  return spacers;
};
