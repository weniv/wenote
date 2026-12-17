// 편집 보기 ↔ 마크다운 원문 보기를 오갈 때 커서 자리를 잇는다.
// 두 보기는 글자 위치가 1:1로 맞지 않는다(원문에는 #·**·목록 기호가 있다). 커서 앞의 글 조각을 다른 쪽에서 찾되,
// 같은 조각이 여러 번 나오면 문서 안 비율이 가장 가까운 곳을 고른다. 찾지 못하면 비율로 어림한다.

const SNIPPET = 24;
const SHORTER = [SNIPPET, 12, 6, 3, 1];

/** 문서의 글 블록마다 { pos: 글 시작 위치, text }. 블록 사이는 \n 하나로 이은 글(flat)과 함께 */
const flatText = (doc) => {
  const blocks = [];
  let flat = "";
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (flat) flat += "\n";
    blocks.push({ pos: pos + 1, start: flat.length, text: node.textBetween(0, node.content.size, "\n", " ") });
    flat += blocks.at(-1).text;
    return false;
  });
  return { blocks, flat };
};

/** text에서 needle이 나오는 곳 가운데 ratio(0~1) 자리에 가장 가까운 시작 위치. 없으면 -1 */
const nearestOccurrence = (text, needle, ratio, anchorAtEnd) => {
  if (!needle) return -1;
  let best = -1;
  let bestDistance = Infinity;
  for (let index = text.indexOf(needle); index >= 0; index = text.indexOf(needle, index + 1)) {
    const at = anchorAtEnd ? index + needle.length : index;
    const distance = Math.abs(at / Math.max(1, text.length) - ratio);
    if (distance < bestDistance) {
      best = index;
      bestDistance = distance;
    }
  }
  return best;
};

/**
 * 편집 보기 커서(head) → 원문 글자 위치.
 * @param {import("@tiptap/pm/model").Node} doc
 * @param {number} head 편집기 커서 위치
 * @param {string} markdown 원문
 */
export const markdownOffsetForPosition = (doc, head, markdown) => {
  const { blocks, flat } = flatText(doc);
  if (!blocks.length || !markdown) return 0;
  let block = blocks[0];
  for (const item of blocks) if (item.pos <= head) block = item;
  const inBlock = Math.max(0, Math.min(block.text.length, doc.textBetween(block.pos, Math.max(block.pos, head), "\n", " ").length));
  const index = block.start + inBlock;
  const ratio = index / Math.max(1, flat.length);
  const before = block.text.slice(0, inBlock);
  const after = block.text.slice(inBlock);
  for (const size of SHORTER) {
    const piece = before.slice(-size);
    if (piece.length === Math.min(size, before.length) && piece) {
      const found = nearestOccurrence(markdown, piece, ratio, true);
      if (found >= 0) return found + piece.length;
    }
    const ahead = after.slice(0, size);
    if (!before && ahead) {
      const found = nearestOccurrence(markdown, ahead, ratio, false);
      if (found >= 0) return found;
    }
  }
  // 못 찾으면 비율로 어림해 그 줄 끝에 둔다
  const guess = Math.round(ratio * markdown.length);
  const lineEnd = markdown.indexOf("\n", guess);
  return lineEnd < 0 ? markdown.length : lineEnd;
};

// 원문 한 줄의 앞쪽 블록 기호(제목·인용·목록·할 일·번호)와 글 안 꾸밈 기호를 걷는다
const BLOCK_MARKS = /^\s*(?:(?:#{1,6}\s+)|(?:>\s?)|(?:[-*+]\s+(?:\[[ xX]\]\s+)?)|(?:\d+[.)]\s+))*/;
const plainOf = (text) => text.replace(/\\(.)/g, "$1").replace(/[*_`~]/g, "");

/**
 * 원문 글자 위치 → 편집 보기 커서 위치.
 * @param {import("@tiptap/pm/model").Node} doc
 * @param {string} markdown
 * @param {number} offset
 */
export const positionForMarkdownOffset = (doc, markdown, offset) => {
  const { blocks, flat } = flatText(doc);
  if (!blocks.length) return 1;
  const at = Math.max(0, Math.min(markdown.length, offset));
  const lineStart = markdown.lastIndexOf("\n", at - 1) + 1;
  const lineEndRaw = markdown.indexOf("\n", at);
  const line = markdown.slice(lineStart, lineEndRaw < 0 ? markdown.length : lineEndRaw);
  const marks = BLOCK_MARKS.exec(line)?.[0].length || 0;
  const before = plainOf(line.slice(Math.min(marks, at - lineStart), at - lineStart));
  const after = plainOf(line.slice(Math.max(marks, at - lineStart)));
  const ratio = at / Math.max(1, markdown.length);
  const toPos = (index) => {
    let block = blocks[0];
    for (const item of blocks) if (item.start <= index) block = item;
    return block.pos + Math.min(block.text.length, Math.max(0, index - block.start));
  };
  for (const size of SHORTER) {
    const piece = before.slice(-size);
    if (piece) {
      const found = nearestOccurrence(flat, piece, ratio, true);
      if (found >= 0) return toPos(found + piece.length);
    } else if (after) {
      const ahead = after.slice(0, size);
      const found = nearestOccurrence(flat, ahead, ratio, false);
      if (found >= 0) return toPos(found);
    }
  }
  return toPos(Math.round(ratio * flat.length));
};
