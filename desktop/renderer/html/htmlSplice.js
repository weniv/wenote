// "문서 모양 그대로" 편집 결과를 원본 HTML에 되돌려 넣는다.
//
// 편집 화면(iframe)의 DOM을 통째로 다시 쓰면 들여쓰기·따옴표·엔터티 같은 원문 표기가 파일 전체에서 바뀐다.
// 그래서 원본을 위치 정보와 함께 읽어 둔 트리(hast)와 편집 뒤 트리를 위에서부터 견주어,
// 같은 부분은 원문 글자를 그대로 쓰고 달라진 부분만 새로 쓴다. 고치지 않은 HTML은 한 글자도 바뀌지 않는다.
// DOM 없이 동작한다 (편집 뒤 트리는 hast-util-from-dom으로 만든다).
import { fromHtml } from "hast-util-from-html";
import { toHtml } from "hast-util-to-html";
import { mergeSpelling } from "../../../editor/lib/spellingMerge.js";

/** 위치 정보가 붙은 문서 트리 */
export const parseHtmlDocument = (source) => fromHtml(source);

export const findElement = (node, tagName) => {
  if (node.type === "element" && node.tagName === tagName) return node;
  for (const child of node.children || []) {
    const found = findElement(child, tagName);
    if (found) return found;
  }
  return null;
};

const RAW_TEXT_PARENTS = new Set(["script", "style"]);

const serialize = (node, parentTag) => {
  if (node.type === "text" && RAW_TEXT_PARENTS.has(parentTag)) return node.value;
  return toHtml(node);
};

const rangeOf = (node) => {
  const start = node.position?.start?.offset;
  const end = node.position?.end?.offset;
  return Number.isInteger(start) && Number.isInteger(end) ? [start, end] : null;
};

/** 편집 중 DOM은 글자 노드가 여러 개로 쪼개지거나 빈 글자 노드가 남는다. 원본 파싱 결과와 같은 모양으로 맞춘다. */
export const mergeTextNodes = (node) => {
  if (!node.children) return node;
  const children = [];
  for (const child of node.children) {
    const merged = mergeTextNodes(child);
    if (merged.type === "text" && !merged.value) continue;
    const last = children[children.length - 1];
    if (merged.type === "text" && last?.type === "text") children[children.length - 1] = { type: "text", value: last.value + merged.value };
    else children.push(merged);
  }
  return { ...node, children };
};

const withoutGapMargin = (node) => {
  if (node.type !== "element" || !node.properties || !("dataPageGapMargin" in node.properties)) return node;
  const { dataPageGapMargin: _mark, style, ...properties } = node.properties;
  const rest = String(style || "").replace(/--page-gap-margin\s*:[^;]*;?/g, "").trim();
  return { ...node, properties: rest ? { ...properties, style: rest } : properties };
};

// 쪽 윤곽 간격과, 편집 화면이 덧붙인 요소(data-wenote-editor: <base>·서식·보안 정책). <head> 앞에 글이 있는 문서(템플릿)는
// 파서가 덧붙인 요소를 <body>에 두기도 한다.
const isAddedByEditor = (node) =>
  node.type === "element" && !!node.properties && ("dataPageGap" in node.properties || "dataWenoteEditor" in node.properties);

/**
 * 쪽 윤곽이 편집 화면에 넣은 간격(data-page-gap 요소, data-page-gap-margin 표시와 --page-gap-margin)을 걷어 낸다.
 * 편집 화면이 덧붙인 요소(data-wenote-editor)도 걷는다. 편집 뒤 트리를 원본과 견주기 전에 부른다.
 */
export const stripPageGaps = (node) => {
  // 쪽 첫 블록이 <body> 자신일 때도 있다 (간격 표시가 <body>에 붙는다)
  const self = withoutGapMargin(node);
  if (!self.children) return self;
  const children = self.children.filter((child) => !isAddedByEditor(child)).map((child) => stripPageGaps(child));
  return { ...self, children };
};

const sameStartTag = (a, b) => toHtml({ ...a, children: [] }) === toHtml({ ...b, children: [] });

/**
 * 원본 자식들과 편집 뒤 자식들을 견주어 이어 붙인다. 이어 붙일 수 없으면 null.
 * @param {[number, number]} outer 원본에서 자식들이 들어 있는 범위 (자식 사이·앞뒤 글자를 그대로 쓰는 데 쓴다)
 */
const spliceChildren = (source, originals, edited, outer, parentTag) => {
  if (!originals.length) return null;
  const ranges = originals.map(sourceRangeOf);
  let cursor = outer[0];
  for (const range of ranges) {
    // 순서대로, 겹치지 않고, 바깥 범위 안에 있어야 원문을 이어 붙일 수 있다 (표 안 글자처럼 자리를 옮긴 노드는 안 된다)
    if (!range || range[0] < cursor || range[1] > outer[1]) return null;
    cursor = range[1];
  }
  const pairs = alignChildren(originals, edited, parentTag);
  if (!pairs) return null;
  // 원본 자식 사이 글자(보통 비어 있다)는 이웃한 두 원본 자식을 모두 남길 때만 쓴다
  let out = source.slice(outer[0], ranges[0][0]);
  let previous = -1;
  for (const [originalIndex, editedIndex] of pairs) {
    if (originalIndex !== undefined && originalIndex === previous + 1 && previous >= 0) out += source.slice(ranges[previous][1], ranges[originalIndex][0]);
    if (originalIndex === undefined) out += serialize(edited[editedIndex], parentTag);
    else if (editedIndex !== undefined) out += spliceNode(source, originals[originalIndex], edited[editedIndex], parentTag);
    if (originalIndex !== undefined && editedIndex !== undefined) previous = originalIndex;
  }
  return out + source.slice(ranges[ranges.length - 1][1], outer[1]);
};

// 이 크기를 넘으면 자식 맞추기를 하지 않고 통째로 다시 쓴다
const MAX_ALIGN_CELLS = 250000;

/**
 * 원본 자식과 편집 뒤 자식을 짝짓는다. 같은 것끼리 먼저 짝짓고(최장 공통 부분열),
 * 그 사이에 남은 것은 개수가 같으면 차례로 짝지어 안쪽을 견준다. 짝이 없으면 넣거나 지운 것이다.
 * @returns {Array<[number|undefined, number|undefined]>|null} [원본 번호, 편집 번호] (지운 것은 편집 번호가 없다)
 */
const alignChildren = (originals, edited, parentTag) => {
  if (originals.length === edited.length) return originals.map((_, index) => [index, index]);
  const n = originals.length;
  const m = edited.length;
  if (n * m > MAX_ALIGN_CELLS) return null;
  const a = originals.map((node) => serialize(node, parentTag));
  const b = edited.map((node) => serialize(node, parentTag));
  const table = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i -= 1) {
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i][j] = a[i] === b[j] ? table[i + 1][j + 1] + 1 : Math.max(table[i + 1][j], table[i][j + 1]);
    }
  }
  const pairs = [];
  let pendingOriginal = [];
  let pendingEdited = [];
  const flush = () => {
    if (pendingOriginal.length === pendingEdited.length) pendingOriginal.forEach((index, k) => pairs.push([index, pendingEdited[k]]));
    else {
      pendingOriginal.forEach((index) => pairs.push([index, undefined]));
      pendingEdited.forEach((index) => pairs.push([undefined, index]));
    }
    pendingOriginal = [];
    pendingEdited = [];
  };
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && a[i] === b[j]) {
      flush();
      pairs.push([i, j]);
      i += 1;
      j += 1;
    } else if (j >= m || (i < n && table[i + 1][j] >= table[i][j + 1])) {
      pendingOriginal.push(i);
      i += 1;
    } else {
      pendingEdited.push(j);
      j += 1;
    }
  }
  flush();
  return pairs;
};

const childrenRange = (node) => {
  const ranges = (node.children || []).map(sourceRangeOf);
  return ranges.length && ranges.every(Boolean) ? [ranges[0][0], ranges[ranges.length - 1][1]] : null;
};

// 파서가 끼워 넣은 요소는 위치가 없으므로 자식들이 차지한 범위를 쓴다
function sourceRangeOf(node) {
  return rangeOf(node) ?? (node.type === "element" ? childrenRange(node) : null);
}

// 글자 조각을 읽은 글자 (요소가 끼면 null)
const textOfFragment = (html) => {
  const tree = fromHtml(html, { fragment: true });
  return tree.children.every((child) => child.type === "text") ? tree.children.map((child) => child.value).join("") : null;
};

/**
 * 고친 글자 노드를 쓴다. 고친 곳만 바꾸고 나머지는 원래 표기(&nbsp;·&amp;·줄바꿈 등)를 지킨다 (spellingMerge.js).
 * 통째로 다시 쓰면 hast-util-to-html 표기(U+00A0 글자, &#x26;)로 바뀌어 고치지 않은 글자까지 표기가 바뀐다.
 */
const spliceText = (source, original, edited, parentTag) => {
  const theirs = serialize(edited, parentTag);
  const range = rangeOf(original);
  if (!range || RAW_TEXT_PARENTS.has(parentTag)) return theirs;
  const ours = source.slice(range[0], range[1]);
  return mergeSpelling(serialize(original, parentTag), ours, theirs, (merged) => textOfFragment(merged) === edited.value) ?? theirs;
};

// Firefox는 편집 화면(designMode)에서 빈 칸(<td></td> 등)에 커서를 둘 수 있게 <br>을 하나 넣는다. 원문에 없던 그 <br>은 뺀다
// (고치지 않고 저장해도 빈 칸마다 <br>이 생겼다).
const withoutPaddingBreak = (original, edited) =>
  original.type === "element" &&
  edited.type === "element" &&
  !original.children?.length &&
  edited.children?.length === 1 &&
  edited.children[0].type === "element" &&
  edited.children[0].tagName === "br" &&
  !Object.keys(edited.children[0].properties || {}).length
    ? { ...edited, children: [] }
    : edited;

const spliceNode = (source, original, editedNode, parentTag) => {
  const edited = withoutPaddingBreak(original, editedNode);
  const range = rangeOf(original);
  const editedHtml = serialize(edited, parentTag);
  if (range && serialize(original, parentTag) === editedHtml) return source.slice(range[0], range[1]);
  if (original.type === "text" && edited.type === "text") return spliceText(source, original, edited, parentTag);
  // 파서가 끼워 넣은 요소(표의 <tbody> 등)는 원문에 태그가 없다. 태그 없이 내용만 쓰면 다시 읽을 때 같은 요소가 생긴다.
  if (!range && original.type === "element" && edited.type === "element" && original.tagName === edited.tagName && sameStartTag(original, edited)) {
    const inner = childrenRange(original);
    return (
      (inner && spliceChildren(source, original.children, edited.children, inner, original.tagName)) ??
      edited.children.map((child) => serialize(child, original.tagName)).join("")
    );
  }
  if (!range || original.type !== "element" || edited.type !== "element" || original.tagName !== edited.tagName) {
    return editedHtml;
  }
  if (!sameStartTag(original, edited)) return editedHtml;
  return spliceChildren(source, original.children, edited.children, range, original.tagName) ?? editedHtml;
};

/**
 * @param {string} source 편집 화면을 만든 원본 HTML
 * @param {object} tree parseHtmlDocument(source)
 * @param {object} editedBody 편집 뒤 <body>의 hast (hast-util-from-dom)
 * @returns {string|null} 새 HTML. 원본에서 <body> 자리를 찾지 못하면 null
 */
export const spliceBody = (source, tree, editedBody) => {
  const found = findElement(tree, "body");
  if (!found) return null;
  let body = found;
  let edited = mergeTextNodes(stripPageGaps(editedBody));
  const range = rangeOf(body);
  // </body>·</html> 뒤의 공백도 파서는 <body> 끝 글자에 붙인다. 원문에서 </body> 앞까지만 <body> 안 글자로 친다.
  const last = body.children[body.children.length - 1];
  const lastRange = last && rangeOf(last);
  const editedLast = edited.children[edited.children.length - 1];
  if (range && last.type === "text" && lastRange && lastRange[1] > range[1] && editedLast?.type === "text" && editedLast.value === last.value) {
    const closing = source.slice(range[0], range[1]).match(/<\/body\s*>$/i);
    const insideEnd = closing ? range[1] - closing[0].length : range[1];
    const inside = lastRange[0] < insideEnd ? source.slice(lastRange[0], insideEnd) : "";
    const trim = (node, keep) => ({ ...node, children: [...node.children.slice(0, -1), ...(keep ? [keep] : [])] });
    body = trim(body, inside && { type: "text", value: inside, position: { start: { offset: lastRange[0] }, end: { offset: insideEnd } } });
    edited = trim(edited, inside && { type: "text", value: inside });
  }
  if (range) return source.slice(0, range[0]) + spliceNode(source, body, edited, "html") + source.slice(range[1]);
  // <body> 태그 없이 내용만 있는 HTML: 내용이 차지한 범위만 바꾼다
  const childRanges = body.children.map(rangeOf).filter(Boolean);
  if (!childRanges.length) return null;
  const outer = [childRanges[0][0], childRanges[childRanges.length - 1][1]];
  const inner =
    spliceChildren(source, body.children, edited.children, outer, "body") ??
    edited.children.map((child) => serialize(child, "body")).join("");
  return source.slice(0, outer[0]) + inner + source.slice(outer[1]);
};
