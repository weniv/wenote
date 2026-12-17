// 문서 안 제목 링크 ([개요](#개요)): GitHub과 같은 규칙으로 제목을 주소 이름(slug)으로 바꾼다.
// GitHub·미리보기(rehype-slug)가 쓰는 github-slugger를 그대로 쓴다: 영문은 소문자로, 문장 부호는 빼고,
// 띄어쓰기는 -로. 같은 이름이 또 나오면 -1, -2를 붙인다.
import GithubSlugger, { slug } from "github-slugger";

// 맥에서 온 글(NFD)도 같은 이름이 되도록 NFC로 맞춘다
const clean = (text) => String(text || "").normalize("NFC").trim();

/** 제목 글 → 주소 이름 */
export const headingSlug = (text) => slug(clean(text));

/**
 * 문서 순서의 제목들 → 주소 이름들. GitHub처럼 이미 쓴 이름이면 -1, -2…를 붙이되,
 * 붙인 이름도 이미 있으면 번호를 더 올린다 (a, a-1, a → a, a-1, a-2).
 * @param {string[]} headings
 */
export const headingSlugs = (headings) => {
  const slugger = new GithubSlugger();
  return headings.map((text) => slugger.slug(clean(text)));
};

/**
 * 목차 (슬래시 메뉴 "목차"): 문서의 제목(1~3단계)으로 만든 글머리 목록. 항목은 그 제목으로 가는 링크([제목](#주소)).
 * 맨 앞의 제목 1이 하나뿐이면 문서 제목으로 보고 뺀다. 제목이 없으면 null.
 * @param {import("@tiptap/pm/model").Node} doc
 * @returns {object|null} bulletList 노드 JSON
 */
export const tableOfContents = (doc) => {
  const all = [];
  doc.descendants((node) => {
    if (node.type.name === "heading") all.push({ level: node.attrs.level, text: node.textContent });
    return node.type.name !== "heading";
  });
  const slugs = headingSlugs(all.map((item) => item.text));
  let items = all.map((item, index) => ({ ...item, slug: slugs[index] })).filter((item) => item.level <= 3 && item.text.trim());
  if (items[0]?.level === 1 && items.filter((item) => item.level === 1).length === 1) items = items.slice(1);
  if (!items.length) return null;
  const root = { type: "bulletList", content: [] };
  // 단계마다 목록을 하나씩 쌓아 둔다 (lists[0]: 맨 위 목록). parents[i]: lists[i] 마지막 항목의 제목 단계
  const lists = [root];
  const parents = [];
  for (const item of items) {
    // 이 제목보다 얕은 제목 아래로 들어간다. 한 번에 한 단계씩만(제목 2 다음 제목 4도 바로 아래),
    // 앞 제목이 없거나 같은·더 깊은 단계면 나란히 (### a, ### b, ## c → 셋 다 맨 위)
    while (parents.length && parents.at(-1) >= item.level) parents.pop();
    const depth = parents.length;
    lists.length = depth + 1;
    if (!lists[depth]) {
      const list = { type: "bulletList", content: [] };
      lists[depth - 1].content.at(-1).content.push(list);
      lists[depth] = list;
    }
    parents.push(item.level);
    lists[depth].content.push({
      type: "listItem",
      content: [{ type: "paragraph", content: [{ type: "text", text: item.text, marks: [{ type: "link", attrs: { href: `#${item.slug}` } }] }] }],
    });
  }
  return root;
};

/**
 * 제목들 가운데 주소(#…)가 가리키는 것의 번호. 없으면 -1.
 * 주소 이름이 맞는 것을 먼저 찾고, 없으면 제목 글이 그대로 같은 것을 찾는다.
 * @param {string[]} headings 문서 순서의 제목 글
 * @param {string} fragment "#개요" 또는 "개요" (주소 인코딩 가능)
 */
export const findHeading = (headings, fragment) => {
  let target = String(fragment || "").replace(/^#/, "");
  try {
    target = decodeURIComponent(target);
  } catch {
    // 잘못 인코딩된 주소는 그대로 비교한다
  }
  target = target.normalize("NFC");
  if (!target) return -1;
  const bySlug = headingSlugs(headings).indexOf(target.toLowerCase());
  if (bySlug >= 0) return bySlug;
  return headings.findIndex((text) => text.trim().normalize("NFC") === target.trim());
};
