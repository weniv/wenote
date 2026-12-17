// 떠 있는 그림(도장 등)의 노드 뷰: 그림을 끌어 자리를 옮기고, 오른쪽 아래 손잡이를 끌어 크기를 바꾼다.
//
// 자리표(.floating-image-anchor)는 상자를 만들지 않고(display: contents), 그림 상자는 저장하는 <img>와 같은 서식(floatStyle)으로
// 앞 블록 바로 아래에서 margin만큼 옮겨 그린다. 그래서 편집 화면에서 놓은 자리가 미리보기·내보내기에서도 같다.
// 고른 동안에는 같은 자리·크기의 투명한 틀(.floating-image-frame)을 글 위에 띄워, 글 뒤에 깐 그림도 끌고 크기를 바꿀 수 있게 한다.
// 글 뒤 그림은 글에 가려 누를 수 없으므로 Alt(Mac은 Option)를 누른 채 누르면 고른다 (floatingImages.js의 플러그인).
// 끄는 동안은 화면만 바꾸고, 손을 떼면 한 번에 문서에 적는다 (되돌리기 한 번으로 돌아간다).
// 놓은 자리의 문단으로 기준을 옮기는 일은 dropFloatingImage(floatingImages.js)가 한다.
// 두 번 누르면 그림 속성 창을 연다 (ImagePropertiesDialog.jsx, 한글의 개체 속성).
import { NodeSelection } from "@tiptap/pm/state";
import { dropFloatingImage, floatStyle, normalizeFloatAttrs, pageFitShift } from "../lib/floatingImages";
import { resolveAssetUrl } from "../lib/host";

const PX_PER_MM = 96 / 25.4;
// 이만큼 움직이기 전에는 끌기가 아니라 고르기다
const DRAG_THRESHOLD = 3;
// 고른 그림의 틀은 글 앞 그림(z-index 1~99)보다도 위에 둔다
const FRAME_Z_INDEX = 100;

export const createFloatingImageView = () => ({ node, editor, getPos }) => {
  let current = node;
  const dom = document.createElement("div");
  dom.className = "floating-image-anchor";
  dom.contentEditable = "false";
  const box = document.createElement("span");
  box.className = "floating-image-box";
  const image = document.createElement("img");
  image.draggable = false;
  box.appendChild(image);
  const frame = document.createElement("span");
  frame.className = "floating-image-frame";
  frame.title = "끌어서 옮기기 · 방향키 1mm(Shift 5mm) · 두 번 눌러 그림 속성";
  const handle = document.createElement("span");
  handle.className = "floating-image-resize";
  handle.title = "끌어서 크기 바꾸기";
  frame.appendChild(handle);
  dom.append(box, frame);

  const place = (attrs) => {
    const style = floatStyle(attrs);
    box.style.cssText = style;
    frame.style.cssText = `${style} z-index: ${FRAME_Z_INDEX}; height: ${box.offsetHeight || image.offsetHeight}px;`;
  };

  const render = () => {
    const attrs = normalizeFloatAttrs(current.attrs);
    box.dataset.layer = attrs.layer;
    const src = resolveAssetUrl(attrs.src);
    if (image.getAttribute("src") !== src) image.setAttribute("src", src);
    image.alt = attrs.alt;
    place(attrs);
  };
  // 그림이 늦게 뜨면 높이를 그때 안다
  image.addEventListener("load", () => place(normalizeFloatAttrs(current.attrs)));
  render();

  const select = () => {
    const pos = getPos();
    if (typeof pos !== "number") return;
    editor.view.dispatch(editor.state.tr.setSelection(NodeSelection.create(editor.state.doc, pos)));
    editor.view.focus();
  };

  const commit = (attrs, kind) => {
    const pos = getPos();
    const at = typeof pos === "number" ? editor.state.doc.nodeAt(pos) : null;
    if (!at || at.type.name !== "floatingImage") return;
    if (kind === "move") {
      dropFloatingImage(editor, pos, attrs, box.getBoundingClientRect());
      return;
    }
    const tr = editor.state.tr.setNodeMarkup(pos, undefined, attrs);
    tr.setSelection(NodeSelection.create(tr.doc, pos));
    editor.view.dispatch(tr);
  };

  // kind: move(자리 옮기기) | resize(폭 바꾸기, 높이는 비율대로)
  const startDrag = (event, kind) => {
    if (event.button !== 0 || !editor.isEditable) return;
    event.preventDefault();
    event.stopPropagation();
    select();
    const start = { x: event.clientX, y: event.clientY, attrs: normalizeFloatAttrs(current.attrs) };
    let next = null;
    dom.classList.add("is-dragging");
    const move = (moveEvent) => {
      const dx = moveEvent.clientX - start.x;
      const dy = moveEvent.clientY - start.y;
      if (!next && Math.hypot(dx, dy) < DRAG_THRESHOLD) return;
      next =
        kind === "move"
          ? normalizeFloatAttrs({ ...start.attrs, x: start.attrs.x + dx / PX_PER_MM, y: start.attrs.y + dy / PX_PER_MM })
          : normalizeFloatAttrs({ ...start.attrs, width: start.attrs.width + dx / PX_PER_MM });
      place(next);
      // 쪽 보기에서는 한 쪽의 본문 영역 밖으로 나가지 않는다 (PDF에서 쪽 끝에 겹쳐 찍히지 않게)
      const shift = pageFitShift(editor.view, box.getBoundingClientRect());
      if (shift) {
        next = normalizeFloatAttrs({ ...next, y: next.y + shift / PX_PER_MM });
        place(next);
      }
    };
    const end = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", end);
      dom.classList.remove("is-dragging");
      if (next) commit(next, kind);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", end);
  };

  image.addEventListener("mousedown", (event) => startDrag(event, "move"));
  frame.addEventListener("mousedown", (event) => startDrag(event, event.target === handle ? "resize" : "move"));
  // Alt+누르기로 글 뒤 그림을 고를 때 (floatingImages.js가 보낸다)
  dom.addEventListener("wenote:grab-float", (event) => startDrag(event.detail, "move"));
  dom.addEventListener("dblclick", (event) => {
    const pos = getPos();
    if (typeof pos !== "number" || !editor.isEditable) return;
    event.preventDefault();
    editor.emit("wenote:image-properties", { pos });
  });

  return {
    dom,
    update: (next) => {
      if (next.type !== current.type) return false;
      current = next;
      render();
      return true;
    },
    selectNode: () => {
      dom.classList.add("is-selected");
      place(normalizeFloatAttrs(current.attrs));
    },
    deselectNode: () => dom.classList.remove("is-selected"),
    // 끌기·고르기는 이 뷰가 한다 (편집기가 글자 선택이나 끌어 옮기기로 받지 않게)
    stopEvent: (event) => /^(mouse|pointer|drag|click|dblclick)/.test(event.type),
    ignoreMutation: () => true,
  };
};
