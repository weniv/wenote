// 떠 있는 그림 (도장·서명처럼 글 위나 아래에 겹쳐 놓는 그림). Word의 "텍스트 앞에"·"텍스트 뒤에"와 같다.
//
// 마크다운에는 그림 한 줄(HTML)로 남는다. 글 흐름에서 자리를 차지하지 않고(position: absolute),
// 놓인 자리(앞 블록 바로 아래)에서 margin만큼 옮겨 그린다. 편집 화면과 HTML·PDF에 같은 mm 오프셋을 저장한다.
// 기준은 앞 블록(한글의 '문단 기준')이다. 끌어 놓으면 놓은 자리의 블록으로 기준을 옮긴다 (아래 dropFloatingImage).
// 종이의 절대 좌표나 '(인)' 글자를 따라가지는 않는다. 기준 문단 안에서 글꼴·줄바꿈이 바뀌면 자리를 다시 확인해야 한다.
// 서식을 지우는 곳(GitHub 등)에서는 평범한 그림으로 보인다.
//   <img src="images/도장.png" alt="도장" data-wenote-float="front" style="position: absolute; z-index: 2; width: 25mm; margin-left: 120mm; margin-top: -15mm;">
// layer: front(글 앞, z-index 1 이상) | behind(글 뒤, z-index -1 이하). 글 뒤 그림이 바탕에 가리지 않게 본문은 isolation: isolate로 그린다.
// 그림끼리 겹칠 때의 차례는 z-index 값이다(floatOrder.js). 기본은 글 앞 2·글 뒤 -1이고, 맨 앞으로·앞으로·뒤로·맨 뒤로를 누르면 같은 층 그림들의 값이 1씩 다르게 다시 매겨진다.
import { Node } from "@tiptap/core";
import { NodeSelection, Plugin } from "@tiptap/pm/state";
import { resolveAssetUrl } from "./host";
import { lineStartIndex } from "./blockStart";
import { DEFAULT_Z, ORDER_OPS, normalizeZ, reorderLayer } from "./floatOrder";

export const FLOAT_ATTRIBUTE = "data-wenote-float";
export const FLOAT_LAYERS = ["front", "behind"];
/** 새로 띄우는 그림의 기본 폭 (mm). 도장 크기에 맞춘다 */
export const DEFAULT_FLOAT_WIDTH = 30;
const MIN_WIDTH = 3;
const MAX_WIDTH = 400;
const MAX_OFFSET = 2000;

const round = (value) => Math.round(value * 10) / 10;
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const escapeAttribute = (value) => String(value ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const unescapeAttribute = (value) =>
  value.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");

/** 저장할 값으로 다듬는다 (숫자는 0.1mm 단위) */
export const normalizeFloatAttrs = ({ src = "", alt = "", layer = "front", x = 0, y = 0, width = DEFAULT_FLOAT_WIDTH, z } = {}) => {
  const place = FLOAT_LAYERS.includes(layer) ? layer : "front";
  return {
    src: String(src || ""),
    alt: String(alt || ""),
    layer: place,
    z: normalizeZ(place, z),
    x: round(clamp(Number(x) || 0, -MAX_OFFSET, MAX_OFFSET)),
    y: round(clamp(Number(y) || 0, -MAX_OFFSET, MAX_OFFSET)),
    width: round(clamp(Number(width) || DEFAULT_FLOAT_WIDTH, MIN_WIDTH, MAX_WIDTH)),
  };
};

/** 그림 서식 (style 속성 값). 편집 화면도 같은 값을 쓴다 */
export const floatStyle = ({ layer, x, y, width, z }) =>
  `position: absolute; z-index: ${normalizeZ(layer, z)}; width: ${width}mm; margin-left: ${x}mm; margin-top: ${y}mm;`;

/** 마크다운에 쓰는 한 줄 */
export const formatFloatingImage = (attrs) => {
  const value = normalizeFloatAttrs(attrs);
  return `<img src="${escapeAttribute(value.src)}" alt="${escapeAttribute(value.alt)}" ${FLOAT_ATTRIBUTE}="${value.layer}" style="${floatStyle(value)}">`;
};

const LINE =
  /^<img src="([^"]*)" alt="([^"]*)" data-wenote-float="(front|behind)" style="position: absolute; z-index: (-?\d+); width: (-?[\d.]+)mm; margin-left: (-?[\d.]+)mm; margin-top: (-?[\d.]+)mm;">$/;

/**
 * 떠 있는 그림 한 줄을 읽는다. wenote가 쓴 모양 그대로인 것만 읽는다 (손으로 고친 HTML은 원문 블록으로 지킨다).
 * @returns {object|null} { src, alt, layer, x, y, width }
 */
export const parseFloatingImage = (html) => {
  const match = LINE.exec(String(html || "").trim());
  if (!match) return null;
  const [, src, alt, layer, z, width, x, y] = match;
  const attrs = normalizeFloatAttrs({ src: unescapeAttribute(src), alt: unescapeAttribute(alt), layer, x, y, width, z });
  return formatFloatingImage(attrs) === match[0] ? attrs : null;
};

export const isFloatingImageHtml = (html) => parseFloatingImage(html) !== null;

const lengthOf = (value) => {
  const match = /^(-?[\d.]+)mm$/.exec(String(value || "").trim());
  return match ? Number(match[1]) : undefined;
};

export const FloatingImage = Node.create({
  name: "floatingImage",
  group: "block",
  atom: true,
  selectable: true,
  // 끌면 자리를 옮긴다 (노드 뷰가 직접 처리한다). 문서 안 순서는 블록 핸들로 옮긴다.
  draggable: false,
  addAttributes() {
    return {
      src: { default: "" },
      alt: { default: "" },
      layer: { default: "front" },
      z: { default: DEFAULT_Z.front },
      x: { default: 0 },
      y: { default: 0 },
      width: { default: DEFAULT_FLOAT_WIDTH },
    };
  },
  parseHTML() {
    return [
      {
        tag: `img[${FLOAT_ATTRIBUTE}]`,
        // 블록 이미지의 img[src] 규칙보다 먼저 맞춰 본다
        priority: 70,
        getAttrs: (el) =>
          normalizeFloatAttrs({
            src: el.getAttribute("data-src") || el.getAttribute("src"),
            alt: el.getAttribute("alt"),
            layer: el.getAttribute(FLOAT_ATTRIBUTE),
            z: Number.parseInt(el.style.zIndex, 10),
            x: lengthOf(el.style.marginLeft),
            y: lengthOf(el.style.marginTop),
            width: lengthOf(el.style.width),
          }),
      },
    ];
  },
  renderHTML({ node }) {
    const attrs = normalizeFloatAttrs(node.attrs);
    return ["img", { src: resolveAssetUrl(attrs.src), "data-src": attrs.src, alt: attrs.alt, [FLOAT_ATTRIBUTE]: attrs.layer, style: floatStyle(attrs) }];
  },
  markdownTokenName: "floatingImage",
  markdownTokenizer: {
    name: "floatingImage",
    level: "block",
    start: (src) => lineStartIndex(src, /<img [^\n]*data-wenote-float=/),
    tokenize: (src) => {
      const match = /^(<img [^\n]*>)[ \t]*(?:\n|$)/.exec(src);
      const attrs = match && parseFloatingImage(match[1]);
      return attrs ? { type: "floatingImage", raw: match[0], attrs } : undefined;
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("floatingImage", token.attrs),
  renderMarkdown: (node) => formatFloatingImage(node.attrs),

  // 글 뒤에 깐 그림은 글에 가려 누를 수 없다. Alt(Mac은 Option)를 누른 채 그 자리를 누르면 그림을 고르고 끈다 (floatingImageView.js).
  addProseMirrorPlugins() {
    return [
      new Plugin({
        props: {
          handleDOMEvents: {
            mousedown: (view, event) => {
              if (!event.altKey || event.button !== 0) return false;
              // 겹친 자리에서는 가장 위에 그려진 그림(z-index가 크고, 같으면 문서에서 뒤인 것)을 고른다
              const zOf = (anchor) => Number.parseInt(anchor.querySelector(".floating-image-box")?.style.zIndex, 10) || 0;
              const hit = [...view.dom.querySelectorAll(".floating-image-anchor")]
                .filter((anchor) => {
                  const rect = anchor.querySelector(".floating-image-box")?.getBoundingClientRect();
                  return rect && event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom;
                })
                .reduce((top, anchor) => (!top || zOf(anchor) >= zOf(top) ? anchor : top), null);
              if (!hit) return false;
              hit.dispatchEvent(new CustomEvent("wenote:grab-float", { detail: event }));
              return true;
            },
          },
        },
      }),
    ];
  },

  // 고른 떠 있는 그림을 방향키로 1mm씩(Shift: 5mm) 옮긴다 (도장 자리를 꼼꼼히 맞출 때)
  addKeyboardShortcuts() {
    const nudge = (dx, dy) => () => {
      const { selection } = this.editor.state;
      if (!selection.node || selection.node.type !== this.type) return false;
      const attrs = normalizeFloatAttrs(selection.node.attrs);
      const tr = this.editor.state.tr.setNodeMarkup(selection.from, undefined, normalizeFloatAttrs({ ...attrs, x: attrs.x + dx, y: attrs.y + dy }));
      this.editor.view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, selection.from)));
      fitFloatToPage(this.editor, selection.from);
      return true;
    };
    return {
      ArrowLeft: nudge(-1, 0),
      ArrowRight: nudge(1, 0),
      ArrowUp: nudge(0, -1),
      ArrowDown: nudge(0, 1),
      "Shift-ArrowLeft": nudge(-5, 0),
      "Shift-ArrowRight": nudge(5, 0),
      "Shift-ArrowUp": nudge(0, -5),
      "Shift-ArrowDown": nudge(0, 5),
    };
  },
});

// ── 고른 그림 바꾸기 (그림 메뉴 components/ImageMenu.jsx, 그림 속성 components/ImagePropertiesDialog.jsx) ──
//
// 한글의 개체 배치와 같다. 보통 그림은 '글자처럼 취급'이고, 글 앞으로·글 뒤로를 고르면 그 자리에 그대로 떠서
// 마우스로 끌어 아무 데나 놓을 수 있다. 놓으면 그림 가운데가 걸친(없으면 가장 가까운) 블록(문단 등) 뒤로 그림을 옮기고
// 그 블록을 기준으로 오프셋을 다시 잰다 (한글의 '문단 기준'). 그래서 위에 글을 더 쓰면 그 문단과 함께 내려가고,
// 다른 쪽으로 옮겨도 기준과 그림이 같은 쪽에 있어 편집 화면과 PDF의 자리가 같다.

const PX_PER_MM = 96 / 25.4;
// 띄울 때 그림 폭은 지금 보이는 폭으로 하되 이보다 크게 두지 않는다 (도장·서명이 큰 그림 파일로 들어와도 알맞게)
const MAX_INITIAL_WIDTH = 40;
/** 띄울 수 있는 그림: 블록 그림, 글자 사이 그림, 떠 있는 그림 */
export const IMAGE_NODE_TYPES = new Set(["image", "inlineImage", "floatingImage"]);

// ── 쪽 영역 안으로 제한 (한글과 같다) ──
// PDF로 인쇄할 때 그림이 쪽의 본문 영역(위·아래 여백 안쪽)을 넘으면, 넘은 그림이 앞·뒤 쪽 끝에도 겹쳐 찍힌다 (Chromium 인쇄).
// 그래서 쪽 보기에서는 그림이 한 쪽의 본문 영역 안에 들도록 세로 자리를 맞춘다. 가로(왼쪽·오른쪽 여백)는 그대로 둔다.
// 본문 영역은 데스크톱 쪽 윤곽(Paginator.jsx)이 [data-page-body]로 그린다. 쪽 보기가 아니면 맞추지 않는다.

/** 그림 상자 rect({ top, bottom })가 한 쪽의 본문 영역 안에 들도록 세로로 옮길 거리 (px) */
export const pageFitShift = (view, rect) => {
  const bodies = [...(view.dom.ownerDocument?.querySelectorAll("[data-page-body]") || [])].map((element) => element.getBoundingClientRect());
  const height = rect.bottom - rect.top;
  if (!bodies.length || !(height > 0)) return 0;
  const center = (rect.top + rect.bottom) / 2;
  const distance = (body) => (center < body.top ? body.top - center : center > body.bottom ? center - body.bottom : 0);
  const body = bodies.reduce((best, item) => (distance(item) < distance(best) ? item : best));
  if (rect.top < body.top || height >= body.height) return body.top - rect.top;
  if (rect.bottom > body.bottom) return body.bottom - rect.bottom;
  return 0;
};

/** 떠 있는 그림이 화면에 그려진 상자 (노드 뷰가 없으면 <img> 자체) */
const floatBoxOf = (view, pos) => {
  const dom = view.nodeDOM(pos);
  return dom?.querySelector?.(".floating-image-box") || dom;
};

/** 떠 있는 그림의 왼쪽 위가 화면의 (left, top)에 오도록 오프셋을 고친다 */
const placeFloatAt = (editor, pos, { left, top }) => {
  const { state, view } = editor;
  const node = state.doc.nodeAt(pos);
  const rect = node?.type.name === "floatingImage" ? floatBoxOf(view, pos)?.getBoundingClientRect?.() : null;
  if (!rect) return;
  const attrs = normalizeFloatAttrs(node.attrs);
  const next = normalizeFloatAttrs({ ...attrs, x: attrs.x + (left - rect.left) / PX_PER_MM, y: attrs.y + (top - rect.top) / PX_PER_MM });
  if (next.x === attrs.x && next.y === attrs.y) return;
  const tr = state.tr.setNodeMarkup(pos, undefined, next);
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)));
};

/** 떠 있는 그림이 쪽의 본문 영역을 넘으면 안으로 들인다 (방향키·숫자로 옮긴 뒤) */
const fitFloatToPage = (editor, pos) => {
  const { state, view } = editor;
  const node = state.doc.nodeAt(pos);
  const rect = node?.type.name === "floatingImage" ? floatBoxOf(view, pos)?.getBoundingClientRect?.() : null;
  const shift = rect ? pageFitShift(view, rect) : 0;
  if (!shift) return;
  const attrs = normalizeFloatAttrs(node.attrs);
  const tr = state.tr.setNodeMarkup(pos, undefined, normalizeFloatAttrs({ ...attrs, y: attrs.y + shift / PX_PER_MM }));
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)));
};

/** pos보다 앞에 있는 마지막 블록(떠 있는 그림 제외)의 끝. 없으면 0 */
const anchorEndBefore = (doc, pos) => {
  let end = 0;
  doc.forEach((child, offset) => {
    if (offset < pos && child.type.name !== "floatingImage") end = offset + child.nodeSize;
  });
  return end;
};

/**
 * 화면 높이 y(그림 가운데)에 가장 가까운 블록(떠 있는 그림 제외)의 끝. 없으면 0 (문서 맨 앞).
 * 그림이 걸친 블록, 없으면 가장 가까운 블록이다. 쪽 사이 간격 너머의 블록은 멀어서 고르지 않으므로
 * 기준과 그림이 같은 쪽에 놓인다 (편집 화면의 쪽 간격은 PDF에 없다).
 */
const anchorEndAt = (view, y) => {
  let end = 0;
  let best = Infinity;
  view.state.doc.forEach((child, offset) => {
    if (child.type.name === "floatingImage") return;
    const rect = view.nodeDOM(offset)?.getBoundingClientRect?.();
    if (!rect) return;
    const distance = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
    if (distance < best) {
      best = distance;
      end = offset + child.nodeSize;
    }
  });
  return end;
};

/**
 * 그림을 떠 있는 그림(글 앞으로·글 뒤로)으로 바꾼다. 이미 떠 있으면 앞·뒤와 폭만 바꾼다.
 * 보통 그림은 보이던 자리(가운데)에 그대로 띄운다. 글자 사이 그림은 그 문단 바로 뒤로 옮겨 띄운다.
 * @param {object} options { layer, width(mm, 생략하면 보이는 폭·최대 40mm) }
 */
export const floatImage = (editor, pos, { layer = "front", width } = {}) => {
  const { state, view } = editor;
  const node = state.doc.nodeAt(pos);
  if (!node || !IMAGE_NODE_TYPES.has(node.type.name)) return false;
  const { tr, schema } = state;
  let at = pos;
  let target = null;
  if (node.type.name === "floatingImage") {
    tr.setNodeMarkup(pos, undefined, normalizeFloatAttrs({ ...node.attrs, layer, width: width ?? node.attrs.width }));
  } else {
    const rect = view.nodeDOM(pos)?.getBoundingClientRect?.();
    const attrs = normalizeFloatAttrs({
      src: node.attrs.src,
      alt: node.attrs.alt,
      layer,
      width: width ?? (rect?.width ? Math.min(rect.width / PX_PER_MM, MAX_INITIAL_WIDTH) : DEFAULT_FLOAT_WIDTH),
    });
    const floating = schema.nodes.floatingImage.create(attrs);
    const $pos = state.doc.resolve(pos);
    if ($pos.depth === 0) tr.replaceWith(pos, pos + node.nodeSize, floating);
    else {
      // 문단·표 칸 안의 그림: 그 맨 바깥 블록 뒤에 띄운다 (떠 있는 그림은 맨 바깥 블록이다)
      const after = $pos.after(1);
      tr.delete(pos, pos + node.nodeSize);
      at = tr.mapping.map(after);
      tr.insert(at, floating);
    }
    if (rect?.width) {
      const shownWidth = attrs.width * PX_PER_MM;
      const shownHeight = (rect.height * shownWidth) / rect.width;
      const top = rect.top + (rect.height - shownHeight) / 2;
      target = { left: rect.left + (rect.width - shownWidth) / 2, top, bottom: top + shownHeight };
    }
  }
  tr.setSelection(NodeSelection.create(tr.doc, at));
  view.dispatch(tr);
  // 보이던 자리로 맞추고, 그 자리에 걸친 블록을 기준으로 삼는다 (되돌리기는 띄우기와 한 번에 돌아간다)
  if (target) settleFloat(editor, at, target);
  view.focus();
  return true;
};

/** 고른 그림을 띄운다(layer). 그림 메뉴의 "글 앞"·"글 뒤" */
export const setImageLayer = (editor, layer) => {
  const { selection } = editor.state;
  return selection.node ? floatImage(editor, selection.from, { layer }) : false;
};

/**
 * 떠 있는 그림을 화면의 box 자리에 둔다. 그림 가운데에 가장 가까운 블록이 지금 기준 블록과 다르면 그 블록 뒤로 옮기고
 * 오프셋을 다시 잰다. attrs를 주면 그 값(끈 만큼 바꾼 값, box는 그 값으로 그린 자리)을 먼저 적는다.
 * @returns {number} 그림의 새 위치
 */
const settleFloat = (editor, pos, target, attrs = null) => {
  const { state, view } = editor;
  const node = state.doc.nodeAt(pos);
  // 쪽 보기에서는 한 쪽의 본문 영역 안으로 들인다
  const shift = pageFitShift(view, target);
  const box = shift ? { ...target, top: target.top + shift, bottom: target.bottom + shift } : target;
  const next = attrs ? normalizeFloatAttrs({ ...attrs, y: attrs.y + shift / PX_PER_MM }) : node.attrs;
  const anchorEnd = anchorEndAt(view, (box.top + box.bottom) / 2);
  const moved = anchorEnd !== anchorEndBefore(state.doc, pos);
  if (moved || attrs) {
    const tr = state.tr;
    let at = pos;
    if (!moved) tr.setNodeMarkup(pos, undefined, next);
    else {
      tr.delete(pos, pos + node.nodeSize);
      at = tr.mapping.map(anchorEnd);
      tr.insert(at, node.type.create(next));
    }
    tr.setSelection(NodeSelection.create(tr.doc, at));
    view.dispatch(tr);
    pos = at;
  }
  if (moved || !attrs) placeFloatAt(editor, pos, box);
  return pos;
};

/** 끌어 옮긴 떠 있는 그림을 놓는다. attrs는 끈 만큼 바꾼 값, box는 그 값으로 그린 그림 상자의 화면 자리다 */
export const dropFloatingImage = (editor, pos, attrs, box) => {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || node.type.name !== "floatingImage") return false;
  settleFloat(editor, pos, box, attrs);
  return true;
};

/** 떠 있는 그림의 폭·오프셋을 바꾼다 (그림 속성 창) */
export const updateFloatingImage = (editor, pos, values) => {
  const { state, view } = editor;
  const node = state.doc.nodeAt(pos);
  if (!node || node.type.name !== "floatingImage") return false;
  const tr = state.tr.setNodeMarkup(pos, undefined, normalizeFloatAttrs({ ...node.attrs, ...values }));
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)));
  fitFloatToPage(editor, pos);
  view.focus();
  return true;
};

/** 문서 안의 떠 있는 그림들 (문서 순서) */
export const floatingImagesIn = (doc) => {
  const found = [];
  doc.forEach((node, pos) => {
    if (node.type.name === "floatingImage") found.push({ pos, attrs: normalizeFloatAttrs(node.attrs) });
  });
  return found;
};

/**
 * 겹친 떠 있는 그림의 차례를 바꾼다 (한 번의 거래라 되돌리기 한 번으로 돌아간다).
 * 같은 층(글 앞끼리·글 뒤끼리) 안에서 바꾼다. 글 앞과 글 뒤를 넘나들려면 그림 메뉴의 '위에 띄우기'·'뒤에 깔기'를 쓴다.
 * @param {"front"|"back"|"forward"|"backward"} op 맨 앞으로 | 맨 뒤로 | 앞으로 | 뒤로
 * @returns {boolean} 차례가 바뀌었는지
 */
export const reorderFloatingImage = (editor, pos, op) => {
  const { state, view } = editor;
  if (!ORDER_OPS.includes(op) || state.doc.nodeAt(pos)?.type.name !== "floatingImage") return false;
  const items = floatingImagesIn(state.doc);
  const index = items.findIndex((item) => item.pos === pos);
  const changes = reorderLayer(
    items.map((item) => item.attrs),
    index,
    op,
  );
  if (!changes.size) return false;
  const tr = state.tr;
  changes.forEach((z, at) => tr.setNodeMarkup(items[at].pos, undefined, { ...items[at].attrs, z }));
  view.dispatch(tr.setSelection(NodeSelection.create(tr.doc, pos)));
  view.focus();
  return true;
};

/** 떠 있는 그림을 다시 글과 함께 흐르는 그림으로 (한글의 '글자처럼 취급') */
export const unfloatImage = (editor, pos = editor.state.selection.from) => {
  const node = editor.state.doc.nodeAt(pos);
  if (!node || node.type.name !== "floatingImage") return false;
  const { tr, schema } = editor.state;
  tr.replaceWith(pos, pos + node.nodeSize, schema.nodes.image.create({ src: node.attrs.src, alt: node.attrs.alt }));
  tr.setSelection(NodeSelection.create(tr.doc, pos));
  editor.view.dispatch(tr);
  editor.view.focus();
  return true;
};
