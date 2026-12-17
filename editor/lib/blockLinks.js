import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

// 블록 링크: 문서 안의 블록 하나를 가리키는 짧은 이름표 (위룸 '링크 복사'·블록 즐겨찾기, 11/26)
//
// 문서는 마크다운으로 저장되고 블록마다 붙은 번호가 없다. 번호를 저장하면 마크다운 표기가 바뀌므로(무손실 왕복)
// 블록의 글로 이름표를 만든다: 글의 짧은 값(FNV-1a) + 같은 글이 여럿이면 몇 번째인지.
// 글이 같으면 블록 모양을 바꿔도(문단 → 제목) 그대로 찾고, 글을 고치면 이름표가 바뀐다.
// 그때를 위해 찾는 쪽은 블록 글의 앞부분(label)으로 한 번 더 찾는다 (즐겨찾기는 label을 함께 둔다).

const LABEL_LENGTH = 60;
// 글이 없는 블록의 이름 (그림·구분선 등). 이름표는 모양과 주소로 만든다
const EMPTY_LABELS = {
  image: "그림",
  horizontalRule: "구분선",
  divider: "구분선",
  table: "표",
  codeBlock: "코드",
};
const ATTR_KEYS = ["src", "href", "id", "pageId", "url", "language"];

const normalize = (text) => String(text || "").replace(/\s+/g, " ").trim();

const fnv = (text) => {
  let hash = 2166136261;
  for (const char of text) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(36);
};

/** 블록을 알아보는 글: 글이 있으면 글, 없으면 모양과 주소 */
const fingerprintOf = (node) => {
  const text = normalize(node.textContent);
  if (text) return text;
  const attrs = ATTR_KEYS.map((key) => (node.attrs?.[key] ? `${key}=${node.attrs[key]}` : "")).filter(Boolean).join("&");
  return `\u0000${node.type.name}\u0000${attrs}`;
};

/** 문서의 블록을 차례로 (이름표를 만들 때와 찾을 때 같은 차례를 쓴다) */
const eachBlock = (doc, visit) => {
  doc.descendants((node, pos) => {
    if (!node.isBlock) return false;
    visit(node, pos);
    return true;
  });
};

/** 블록을 사람이 알아볼 짧은 이름 (즐겨찾기 목록에 보인다) */
export const blockLabelOf = (node) => {
  const text = normalize(node?.textContent);
  if (text) return text.length > LABEL_LENGTH ? `${text.slice(0, LABEL_LENGTH)}…` : text;
  return EMPTY_LABELS[node?.type?.name] || "블록";
};

/** pos에서 시작하는 블록의 이름표 ("3k2j9a" 또는 같은 글의 두 번째부터 "3k2j9a-2"). 블록이 없으면 null */
export const blockKeyOf = (doc, pos) => {
  const target = doc.nodeAt(pos);
  if (!target?.isBlock) return null;
  const print = fingerprintOf(target);
  let count = 0;
  let found = 0;
  eachBlock(doc, (node, at) => {
    if (found || fingerprintOf(node) !== print) return;
    count += 1;
    if (at === pos) found = count;
  });
  if (!found) return null;
  const hash = fnv(print);
  return found > 1 ? `${hash}-${found}` : hash;
};

const KEY_PATTERN = /^([0-9a-z]{1,8})(?:-([1-9][0-9]{0,4}))?$/;

/** 이름표처럼 생겼는지 (주소에서 읽은 값을 믿기 전에 본다) */
export const isBlockKey = (key) => KEY_PATTERN.test(String(key || ""));

/**
 * 이름표의 블록 위치를 찾는다. 같은 글이 그 수만큼 없으면 마지막 것을,
 * 글을 고쳐 이름표가 맞지 않으면 label(블록 글의 앞부분)로 시작하는 첫 블록을 고른다. 못 찾으면 null
 * @param {import("@tiptap/pm/model").Node} doc
 * @param {string} key
 * @param {{ label?: string }} [options]
 */
export const findBlockByKey = (doc, key, { label = "" } = {}) => {
  const match = KEY_PATTERN.exec(String(key || ""));
  if (!match) return null;
  const [, hash, nth] = match;
  const wanted = Number(nth || 1);
  let count = 0;
  let last = null;
  let pick = null;
  eachBlock(doc, (node, pos) => {
    if (pick !== null || fnv(fingerprintOf(node)) !== hash) return;
    count += 1;
    last = pos;
    if (count === wanted) pick = pos;
  });
  if (pick !== null) return pick;
  if (last !== null) return last;
  const head = normalize(label).replace(/…$/, "");
  if (!head) return null;
  let byLabel = null;
  // 가장 안쪽이 아니라 처음 맞는(바깥) 블록을 고른다: 목록 항목이면 항목, 문단이면 문단
  eachBlock(doc, (node, pos) => {
    if (byLabel === null && normalize(node.textContent).startsWith(head)) byLabel = pos;
  });
  return byLabel;
};

const FLASH_CLASS = "wenote-block-flash";
const FLASH_MS = 2400;
const flashKey = new PluginKey("wenoteBlockFlash");

/**
 * 블록 링크로 연 블록을 잠깐 밝히는 장식. 블록 DOM에 class를 직접 달면 ProseMirror가 바뀐 속성을 보고
 * 그 블록을 다시 그려 class가 바로 사라졌다. 그래서 장식(Decoration.node)으로 단다 (문서는 바꾸지 않는다).
 * 거래 메타: 위치(number)면 그 블록을 밝히고, null이면 끈다.
 */
export const BlockFlash = Extension.create({
  name: "blockFlash",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: flashKey,
        state: {
          init: () => DecorationSet.empty,
          apply(tr, set) {
            const meta = tr.getMeta(flashKey);
            if (meta === undefined) return set.map(tr.mapping, tr.doc);
            const node = typeof meta === "number" ? tr.doc.nodeAt(meta) : null;
            return node ? DecorationSet.create(tr.doc, [Decoration.node(meta, meta + node.nodeSize, { class: FLASH_CLASS })]) : DecorationSet.empty;
          },
        },
        props: { decorations: (state) => flashKey.getState(state) },
      }),
    ];
  },
});

let flashTimer = 0;
let flashFrame = 0;

/**
 * 이름표의 블록으로 스크롤하고 잠깐 밝힌다. 찾았으면 true (BlockFlash 확장이 있어야 밝힌다)
 * @param {import("@tiptap/core").Editor} editor
 * @param {string} key
 * @param {{ label?: string }} [options]
 */
export const revealBlock = (editor, key, { label = "" } = {}) => {
  if (!editor?.view || editor.isDestroyed) return false;
  const pos = findBlockByKey(editor.state.doc, key, { label });
  if (pos === null) return false;
  const dom = editor.view.nodeDOM(pos);
  if (!(dom instanceof HTMLElement)) return false;
  // 바로 옮긴다: 부드럽게 스크롤하면 뒤따르는 편집기 거래(밝히기·함께 쓰는 사람의 변경)가 크롬에서 스크롤을 멈춰 제자리에 남았다
  dom.scrollIntoView({ block: "center" });
  const { view } = editor;
  clearTimeout(flashTimer);
  cancelAnimationFrame(flashFrame);
  // 같은 블록을 잇달아 열어도 애니메이션을 처음부터: 끄고 다음 그림에서 다시 켠다
  view.dispatch(view.state.tr.setMeta(flashKey, null).setMeta("addToHistory", false));
  flashFrame = requestAnimationFrame(() => {
    if (editor.isDestroyed) return;
    const at = findBlockByKey(view.state.doc, key, { label });
    if (at === null) return;
    view.dispatch(view.state.tr.setMeta(flashKey, at).setMeta("addToHistory", false));
    flashTimer = setTimeout(() => {
      if (!editor.isDestroyed) view.dispatch(view.state.tr.setMeta(flashKey, null).setMeta("addToHistory", false));
    }, FLASH_MS);
  });
  return true;
};
