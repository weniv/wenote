// 하위 페이지 카드 묶음(:::subpages, bookSyntax.js SubpageCards)을 만드는 도우미. DOM·React 없이 동작한다.
//
// 예전 '::subpages{.cards}' 한 줄(SubpagesBlock)은 하위 페이지가 저절로 다 카드가 됐다. 10/27부터는 묶음에 넣은 페이지만
// 카드가 되므로, 쓰는 곳(위룸)이 편집 화면에서 처음 열 때 그때의 바로 아래 페이지 링크로 채운 묶음으로 바꾼다.
// 바꾸기 전까지(보기만 하는 사람만 연 문서 등) 공개 화면은 예전처럼 하위 페이지를 모두 카드로 보인다.

/** 링크 한 줄(페이지 블록) 문단 */
const linkParagraph = (schema, { href, title }) =>
  schema.nodes.paragraph.create(null, schema.text(String(title || "").trim() || "제목 없음", [schema.marks.link.create({ href })]));

/**
 * 링크들로 채운 카드 묶음 노드 (스키마에 묶음이 없으면 null)
 * @param {import("@tiptap/pm/model").Schema} schema
 * @param {Array<{ href: string, title?: string }>} links
 * @param {string} [attrs] 지시문 속성 (기본 {.cards})
 */
export const subpageCardsNode = (schema, links = [], attrs) => {
  const type = schema.nodes.subpageCards;
  if (!type) return null;
  return type.create(attrs ? { attrs } : null, links.filter((link) => link?.href).map((link) => linkParagraph(schema, link)));
};

/** 문서에 예전 한 줄짜리 하위 페이지 카드(::subpages{.cards})가 있는가 */
export const hasLegacySubpages = (doc) => {
  let found = false;
  doc.descendants((node) => {
    if (found) return false;
    if (node.type.name === "subpagesBlock") found = true;
    return !found;
  });
  return found;
};

/**
 * 예전 한 줄짜리 하위 페이지 카드를 links(지금 바로 아래 페이지)로 채운 묶음으로 바꾸는 트랜잭션. 바꿀 것이 없으면 null.
 * 되돌리기 기록에는 넣지 않는다 (사람이 고친 것이 아니다).
 * @param {import("@tiptap/pm/state").EditorState} state
 * @param {Array<{ href: string, title?: string }>} links
 */
export const legacySubpagesToCards = (state, links = []) => {
  const { schema } = state;
  if (!schema.nodes.subpageCards || !schema.nodes.subpagesBlock) return null;
  const targets = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name === "subpagesBlock") targets.push({ node, pos });
    return true;
  });
  if (!targets.length) return null;
  const tr = state.tr;
  // 뒤에서부터 바꿔야 앞 자리가 그대로다
  for (const { node, pos } of targets.reverse()) {
    tr.replaceWith(pos, pos + node.nodeSize, subpageCardsNode(schema, links, node.attrs.attrs || undefined));
  }
  tr.setMeta("addToHistory", false);
  return tr;
};
