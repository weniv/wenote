// 쪽 윤곽에서 다음 종이로 내용을 밀어 내리는 간격을 화면에 적용한다 (pageBreaks.js의 planSpacers 결과).
// - block: 그 블록의 위쪽 바깥 여백을 늘린다 (--page-gap-margin). 블록 사이에 요소를 끼우지 않으므로
//          "제목 다음 문단" 같은 형제 선택자 서식이 바뀌지 않는다.
// - line:  문단의 그 글자 앞에 높이를 가진 빈 줄(span)을 끼운다.
// - row:   표의 그 행 앞에 빈 행(tr)을 끼운다.
// 편집기(ProseMirror)는 장식(decoration)으로 그리므로 문서에 들어가지 않는다.
// iframe·미리보기는 DOM에 직접 넣고, 저장할 때 걷어 낸다 (htmlSplice.js stripPageGaps).
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { GAP_ATTRIBUTE, GAP_MARGIN_ATTRIBUTE } from "./pageBreaks";

const createGapElement = (doc, tag, size, columns = 1) => {
  const element = doc.createElement(tag);
  element.setAttribute(GAP_ATTRIBUTE, "");
  element.setAttribute("contenteditable", "false");
  element.setAttribute("aria-hidden", "true");
  element.style.setProperty("--page-gap-size", `${size}px`);
  if (tag === "tr") {
    const cell = doc.createElement("td");
    cell.colSpan = Math.max(1, columns);
    element.appendChild(cell);
  }
  return element;
};

// ── 편집기 (ProseMirror 장식) ─────────────────────────────────────────

const gapKey = new PluginKey("wenotePageGaps");

const createGapPlugin = () =>
  new Plugin({
    key: gapKey,
    state: {
      init: () => ({ set: DecorationSet.empty, signature: "" }),
      apply: (tr, value) => tr.getMeta(gapKey) || { set: value.set.map(tr.mapping, tr.doc), signature: tr.docChanged ? "" : value.signature },
    },
    props: { decorations: (state) => gapKey.getState(state)?.set },
  });

const childIndex = (element) => Array.prototype.indexOf.call(element.parentNode.childNodes, element);

/** @param {() => object|null} getEditor Tiptap 편집기 */
export const createEditorGaps = (getEditor) => ({
  busy: () => !!getEditor()?.view?.composing,
  apply: (spacers) => {
    const editor = getEditor();
    if (!editor || editor.isDestroyed) return;
    if (!gapKey.getState(editor.state)) editor.registerPlugin(createGapPlugin());
    const { view } = editor;
    const items = [];
    for (const { anchor, size } of spacers) {
      try {
        if (anchor.type === "line") {
          items.push({ kind: "line", pos: view.posAtDOM(anchor.node, anchor.offset), size });
          continue;
        }
        const pos = view.posAtDOM(anchor.element.parentNode, childIndex(anchor.element));
        if (anchor.type === "row") {
          items.push({ kind: "row", pos, size, columns: anchor.element.children.length });
          continue;
        }
        const node = view.state.doc.nodeAt(pos);
        if (node && !node.isInline) items.push({ kind: "block", pos, end: pos + node.nodeSize, size });
      } catch {
        // 편집기 밖 요소 등 자리를 찾지 못한 간격은 건너뛴다
      }
    }
    const signature = items.map((item) => `${item.kind}:${item.pos}:${item.size}`).join("|");
    if (gapKey.getState(view.state).signature === signature) return;
    const decorations = items.map((item) =>
      item.kind === "block"
        ? Decoration.node(item.pos, item.end, { [GAP_MARGIN_ATTRIBUTE]: "", style: `--page-gap-margin: ${item.size}px` })
        : Decoration.widget(item.pos, (widgetView) => createGapElement(widgetView.dom.ownerDocument, item.kind === "row" ? "tr" : "span", item.size, item.columns), {
            side: -1,
            ignoreSelection: true,
            stopEvent: () => true,
            key: `${item.kind}-${item.pos}-${item.size}`,
          })
    );
    view.dispatch(
      view.state.tr.setMeta(gapKey, { set: DecorationSet.create(view.state.doc, decorations), signature }).setMeta("addToHistory", false)
    );
  },
  clear: () => {
    const editor = getEditor();
    if (editor && !editor.isDestroyed && gapKey.getState(editor.state)) editor.unregisterPlugin(gapKey);
  },
});

// ── iframe·미리보기 (DOM에 직접) ──────────────────────────────────────

// 블록 간격(--page-gap-margin)은 요소의 style을 건드리지 않고 머리의 서식 한 덩어리로 준다.
// style 속성을 고치면 브라우저가 그 속성 글을 다시 쓴다(flex:1.15 → flex: 1.15 1 0%). 그러면 HTML 문서를 고치지 않고
// 저장해도 그 요소가 원문과 달라 요소 전체를 다시 썼다. 표시(data-page-gap-margin="간격")만 달고 서식은 따로 둔다.
const GAP_STYLE_ATTRIBUTE = "data-page-gap-style";

const gapStyleOf = (doc, create) => {
  const head = doc?.head;
  if (!head) return null;
  let style = head.querySelector(`style[${GAP_STYLE_ATTRIBUTE}]`);
  if (!style && create) {
    style = doc.createElement("style");
    style.setAttribute(GAP_STYLE_ATTRIBUTE, "");
    // 편집 화면이 덧붙인 요소 (저장하지 않는다, pageShell.js EDITOR_MARK)
    style.setAttribute("data-wenote-editor", "");
    head.appendChild(style);
  }
  return style;
};

export const clearDomGaps = (root) => {
  if (!root) return;
  const parents = new Set();
  root.querySelectorAll(`[${GAP_ATTRIBUTE}]`).forEach((gap) => {
    parents.add(gap.parentNode);
    gap.remove();
  });
  // 줄 간격을 넣으며 쪼갠 글자 노드를 다시 붙인다
  parents.forEach((parent) => parent?.normalize());
  root.querySelectorAll(`[${GAP_MARGIN_ATTRIBUTE}]`).forEach((element) => element.removeAttribute(GAP_MARGIN_ATTRIBUTE));
  const style = gapStyleOf(root.ownerDocument || root, false);
  if (style) style.textContent = "";
};

/** iframe·미리보기용. composing은 입력기(한글) 조합 중인지 알려 주는 함수 */
export const createDomGaps = ({ composing = () => false } = {}) => {
  let signature = "";
  let lastRoot = null;
  return {
    busy: composing,
    apply: (spacers, root) => {
      if (!root) return;
      const next = spacers.map(({ anchor, size }) => `${anchor.type}:${Math.round(anchor.top)}:${size}`).join("|");
      // 같은 간격이 이미 들어가 있으면 그대로 둔다 (문서가 새로 그려져 간격이 사라졌으면 다시 넣는다)
      const present = !!root.querySelector(`[${GAP_ATTRIBUTE}], [${GAP_MARGIN_ATTRIBUTE}]`);
      if (root === lastRoot && next === signature && present === spacers.length > 0) return;
      clearDomGaps(root);
      const sizes = new Set();
      // 아래쪽부터 넣어야 같은 글자 노드를 여러 번 쪼개도 앞쪽 위치가 그대로다
      [...spacers].reverse().forEach(({ anchor, size }) => {
        const doc = root.ownerDocument;
        if (anchor.type === "block") {
          anchor.element.setAttribute(GAP_MARGIN_ATTRIBUTE, String(size));
          sizes.add(size);
        } else if (anchor.type === "row") {
          anchor.element.parentNode.insertBefore(createGapElement(doc, "tr", size, anchor.element.children.length), anchor.element);
        } else if (anchor.node.isConnected) {
          const after = anchor.offset > 0 ? anchor.node.splitText(anchor.offset) : anchor.node;
          after.parentNode.insertBefore(createGapElement(doc, "span", size), after);
        }
      });
      const style = sizes.size ? gapStyleOf(root.ownerDocument || root, true) : null;
      if (style) style.textContent = [...sizes].map((size) => `[${GAP_MARGIN_ATTRIBUTE}="${size}"]{--page-gap-margin:${size}px}`).join("\n");
      signature = next;
      lastRoot = root;
    },
    clear: (root) => {
      clearDomGaps(root || lastRoot);
      signature = "";
      lastRoot = null;
    },
  };
};

/** 간격 요소의 서식. 앱 화면과 HTML 편집 화면(iframe)에 함께 넣는다. */
export const PAGE_GAP_CSS = `
[${GAP_ATTRIBUTE}] { display: block !important; height: var(--page-gap-size) !important; margin: 0 !important; padding: 0 !important; border: 0 !important; background: transparent !important; }
tr[${GAP_ATTRIBUTE}] { display: table-row !important; height: auto !important; }
tr[${GAP_ATTRIBUTE}] > td { height: var(--page-gap-size) !important; padding: 0 !important; border: 0 !important; background: transparent !important; }
:root.paper-measuring [${GAP_ATTRIBUTE}] { display: none !important; }
:root:not(.paper-measuring) [${GAP_MARGIN_ATTRIBUTE}] { margin-top: var(--page-gap-margin) !important; }
`;
