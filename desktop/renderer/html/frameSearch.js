// "문서 모양 그대로" HTML 편집 화면(iframe)의 찾기·바꾸기. 편집기의 찾기 막대(FindBar)가 부른다.
//
// 찾은 자리는 CSS 강조(Highlight API, ::highlight)로 칠한다. 문서에 요소를 넣지 않으므로 저장할 내용이 바뀌지 않는다.
// 바꾸기는 브라우저 편집 명령(insertText)으로 해서 실행 취소로 돌아간다.
// 글자 노드 하나 안에서만 찾는다 (<b>코</b>드처럼 서식이 갈라 놓은 말은 찾지 못한다).

export const FIND_HIGHLIGHT = "wenote-search";
export const FIND_HIGHLIGHT_CURRENT = "wenote-search-current";

/** iframe 문서에 넣는 강조 서식 (pageShell.js) */
export const FIND_HIGHLIGHT_CSS = `
::highlight(${FIND_HIGHLIGHT}) { background-color: rgb(253 224 71 / 45%); }
::highlight(${FIND_HIGHLIGHT_CURRENT}) { background-color: rgb(251 146 60 / 60%); }`;

const SKIP = "script, style, template, [data-page-gap]";

/**
 * @param {{ getDocument: () => Document|null, onEdit: () => void }} options
 *   onEdit: 바꾼 뒤 부른다 (편집 화면 내용을 원본에 반영)
 */
export const createFrameSearch = ({ getDocument, onEdit }) => {
  let query = "";
  let caseSensitive = false;
  let ranges = [];
  let index = -1;

  const collect = () => {
    ranges = [];
    const doc = getDocument();
    if (!doc?.body || !query) return;
    const walker = doc.createTreeWalker(doc.body, 4 /* NodeFilter.SHOW_TEXT */, {
      acceptNode: (node) => (node.parentElement?.closest(SKIP) ? 2 /* FILTER_REJECT */ : 1 /* FILTER_ACCEPT */),
    });
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const lower = caseSensitive ? node.data : node.data.toLocaleLowerCase();
      // 소문자로 바꾸면 길이가 달라지는 글자가 있으면 그 노드는 대소문자를 가려 찾는다
      const [haystack, needle] = lower.length === node.data.length ? [lower, caseSensitive ? query : query.toLocaleLowerCase()] : [node.data, query];
      for (let at = haystack.indexOf(needle); at >= 0; at = haystack.indexOf(needle, at + needle.length)) {
        const range = doc.createRange();
        range.setStart(node, at);
        range.setEnd(node, at + needle.length);
        ranges.push(range);
      }
    }
  };

  const paint = () => {
    const win = getDocument()?.defaultView;
    const highlights = win?.CSS?.highlights;
    if (!highlights || !win.Highlight) return;
    highlights.delete(FIND_HIGHLIGHT);
    highlights.delete(FIND_HIGHLIGHT_CURRENT);
    if (!ranges.length) return;
    highlights.set(FIND_HIGHLIGHT, new win.Highlight(...ranges));
    if (ranges[index]) highlights.set(FIND_HIGHLIGHT_CURRENT, new win.Highlight(ranges[index]));
  };

  // 지금 자리를 iframe 안에서, 그리고 쪽 윤곽(iframe이 문서 높이만큼 늘어남)이면 앱 창에서 보이게 굴린다
  const reveal = () => {
    const range = ranges[index];
    const win = getDocument()?.defaultView;
    if (!range || !win) return;
    let rect = range.getBoundingClientRect();
    if (rect.top < win.innerHeight * 0.2 || rect.bottom > win.innerHeight * 0.8) {
      win.scrollBy(0, rect.top - win.innerHeight / 3);
      rect = range.getBoundingClientRect();
    }
    const frame = win.frameElement;
    if (!frame) return;
    const top = frame.getBoundingClientRect().top + rect.top;
    if (top < window.innerHeight * 0.25 || top > window.innerHeight * 0.8) window.scrollBy(0, top - window.innerHeight / 3);
  };

  const status = () => ({ count: ranges.length, index });

  const moveTo = (next) => {
    index = ranges.length ? (next + ranges.length) % ranges.length : -1;
    paint();
    reveal();
    return status();
  };

  /** 문서 순서에서 point(Range) 뒤에 처음 오는 것. 문서를 새로 그렸으면 이전 문서의 자리는 쓰지 않는다 */
  const indexAfter = (point) => {
    if (!point || point.startContainer.ownerDocument !== getDocument() || !ranges.length) return ranges.length ? 0 : -1;
    const next = ranges.findIndex((range) => range.compareBoundaryPoints(0 /* START_TO_START */, point) >= 0);
    return next < 0 ? 0 : next;
  };

  /** range가 아직 찾는 말을 가리키는지 (사용자가 그 사이 글자를 고쳤으면 아니다) */
  const stillMatches = (range) => {
    if (!range || range.startContainer.ownerDocument !== getDocument()) return false;
    const text = range.toString();
    return caseSensitive ? text === query : text.toLocaleLowerCase() === query.toLocaleLowerCase();
  };

  /** range 자리를 replacement로 바꾼다 (실행 취소할 수 있게 편집 명령으로) */
  const replaceRange = (range, replacement) => {
    const doc = getDocument();
    // 편집 명령은 포커스가 있는 문서에서만 된다 (찾기 막대가 입력란으로 포커스를 되돌린다)
    doc.defaultView.focus();
    const selection = doc.defaultView.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    if (replacement) doc.execCommand("insertText", false, replacement);
    else doc.execCommand("delete");
    return selection.rangeCount ? selection.getRangeAt(0).cloneRange() : null;
  };

  return {
    setQuery: (nextQuery, options = {}) => {
      const anchor = ranges[index] || null;
      query = nextQuery;
      caseSensitive = !!options.caseSensitive;
      collect();
      return moveTo(indexAfter(anchor));
    },
    next: () => moveTo(index + 1),
    previous: () => moveTo(index - 1),
    replace: (replacement) => {
      // 막대를 연 뒤 글이 바뀌었으면 다시 찾고, 바꾸지 않은 채 지금 자리만 보여 준다
      if (!stillMatches(ranges[index])) {
        const anchor = ranges[index] || null;
        collect();
        return moveTo(indexAfter(anchor));
      }
      const range = ranges[index];
      const after = replaceRange(range, replacement);
      onEdit();
      collect();
      return moveTo(indexAfter(after));
    },
    replaceAll: (replacement) => {
      collect();
      if (!ranges.length) return 0;
      const count = ranges.length;
      // 뒤에서부터 바꿔야 앞쪽 자리가 그대로다
      [...ranges].reverse().forEach((range) => replaceRange(range, replacement));
      onEdit();
      collect();
      index = ranges.length ? 0 : -1;
      paint();
      return count;
    },
    /** 문서가 바뀌었다(되돌리기 등). 다시 찾아 칠하고, 화면은 굴리지 않는다 */
    refresh: () => {
      const anchor = ranges[index] || null;
      collect();
      index = indexAfter(anchor);
      paint();
      return status();
    },
    clear: () => {
      query = "";
      ranges = [];
      index = -1;
      paint();
    },
  };
};
