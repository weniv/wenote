"use client";

import { useState } from "react";
import classNames from "classnames";
import { useEditorState } from "@tiptap/react";
import { IMAGE_NODE_TYPES, floatingImagesIn, normalizeFloatAttrs, reorderFloatingImage, setImageLayer, unfloatImage } from "../lib/floatingImages";
import { reorderLayer } from "../lib/floatOrder";
import { IMAGE_WIDTH_PRESETS, MIN_IMAGE_WIDTH, normalizeImageWidth, setImageWidth } from "../lib/imageSize";
import { followImagePos } from "../lib/imageUploadTarget";
import { useEditorNotify } from "./host";
import styles from "./EditorOverlays.module.scss";
import { IconOrText } from "./EditorIcon";

// 끄는 동안 이 % 안에 들면 단추 크기(25·50·75·100%)에 붙인다
const SNAP = 2;

/** 그림 폭 %의 기준: 그림을 담은 블록의 안쪽 상자 (CSS의 % 폭과 같다). { width, center(화면 x) } */
const contentBoxOf = (img) => {
  const parent = img?.parentElement;
  if (!parent) return null;
  const style = getComputedStyle(parent);
  const left = Number.parseFloat(style.paddingLeft) || 0;
  const right = Number.parseFloat(style.paddingRight) || 0;
  const rect = parent.getBoundingClientRect();
  const width = parent.clientWidth - left - right;
  return { width, center: rect.left + parent.clientLeft + left + width / 2 };
};

const snapWidth = (percent) => {
  const near = IMAGE_WIDTH_PRESETS.find((preset) => Math.abs(preset - percent) <= SNAP);
  return near ?? normalizeImageWidth(percent);
};

/**
 * 그림 메뉴: 그림을 누르면 위에 뜬다. 도장·서명처럼 글 위에 겹쳐 놓을 그림은 "글 앞에"·"글 뒤에"로 띄운다.
 * 떠 있는 그림은 끌어서 옮기고(방향키 1mm, Shift 5mm), 오른쪽 아래 손잡이로 크기를 바꾼다 (floatingImageView.js).
 * 보통 그림(블록 그림)은 크기 단추(25·50·75%·원래)나 오른쪽 아래 손잡이로 본문 폭에 대한 %를 정한다 (imageSize.js).
 * "속성"(또는 그림 두 번 누르기)은 그림 속성 창을 연다 (ImagePropertiesDialog.jsx).
 */
const ImageMenu = ({ editor, surfaceRef, floatingImages = true }) => {
  // 손잡이를 끄는 동안: { width(px), height(px), percent }
  const [drag, setDrag] = useState(null);
  const notify = useEditorNotify();
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const node = current?.state.selection.node;
      if (!node || !IMAGE_NODE_TYPES.has(node.type.name) || !current.isEditable) return null;
      // 그림 줄(:::images) 안의 그림: 폭은 줄이 똑같이 나누고, 띄우면 줄에서 빠져야 한다. 크기 단추·손잡이·띄우기를 숨긴다
      const inRow = current.state.selection.$from.parent.type.name === "imageRow";
      // 겹친 떠 있는 그림의 차례: 같은 층에 다른 그림이 있을 때만 단추를 보이고, 더 갈 데가 없는 쪽은 끈다
      let order = null;
      if (node.type.name === "floatingImage") {
        const items = floatingImagesIn(current.state.doc);
        const index = items.findIndex((item) => item.pos === current.state.selection.from);
        const attrs = items.map((item) => item.attrs);
        if (index >= 0 && attrs.filter((item) => item.layer === attrs[index].layer).length > 1) {
          order = { up: reorderLayer(attrs, index, "front").size > 0, down: reorderLayer(attrs, index, "back").size > 0 };
        }
      }
      return {
        order,
        pos: current.state.selection.from,
        src: node.attrs.src,
        floating: node.type.name === "floatingImage",
        inRow,
        // 크기를 정할 수 있는 보통 그림 (글자 사이 그림은 아직 크기를 두지 않는다)
        sizable: node.type.name === "image" && !inRow,
        layer: node.attrs.layer,
        imageWidth: node.type.name === "image" ? normalizeImageWidth(node.attrs.width) : null,
        // HTML 그림 줄의 px 폭 (<img … width="300">): 크기 단추 어느 것도 켜지 않는다
        pixelWidth: node.type.name === "image" && !node.attrs.width ? node.attrs.pixelWidth || null : null,
        // 대체 글(alt)이 없는 그림: 화면 읽기 프로그램이 읽을 글이 없다 (메뉴 앞에 "설명 없음"을 보인다)
        noAlt: !String(node.attrs.alt || "").trim(),
        // 자리·크기가 바뀌면 메뉴도 따라 옮긴다
        key: JSON.stringify(node.attrs),
      };
    },
  });
  if (!state || !surfaceRef.current) return null;

  const dom = editor.view.nodeDOM(state.pos);
  // 캡션이 있는 그림은 <figure> 안에 있다. 메뉴·손잡이는 그림 자체에 붙인다
  const target = state.floating ? dom?.querySelector?.(".floating-image-box") : dom?.tagName === "FIGURE" ? dom.querySelector("img") : dom;
  if (!target?.getBoundingClientRect) return null;
  const rect = target.getBoundingClientRect();
  const surface = surfaceRef.current.getBoundingClientRect();
  const width = state.floating ? normalizeFloatAttrs(editor.state.selection.node.attrs).width : null;

  const sizeButtons = state.sizable
    ? IMAGE_WIDTH_PRESETS.map((preset) => {
        const value = preset === 100 ? null : preset;
        return {
          key: `width-${preset}`,
          text: preset === 100 ? "원래" : `${preset}%`,
          label:
            preset === 100
              ? `원래 크기 (본문 폭을 넘지 않게)${state.pixelWidth ? ` — 지금은 ${state.pixelWidth}px` : ""}`
              : `본문 폭의 ${preset}%`,
          active: state.imageWidth === value && !state.pixelWidth,
          run: () => setImageWidth(editor, state.pos, value),
        };
      })
    : [];

  // 떠 있는 그림을 끈 편집기(floatingImages=false)는 글 앞·글 뒤로 띄우는 단추를 두지 않는다.
  // 이미 문서에 든 떠 있는 그림은 '글과 함께'로 보통 그림으로 되돌릴 수 있다.
  const canFloat = floatingImages || state.floating;
  // 그림 줄 안 그림은 띄우지 않는다 (띄우면 줄에서 빠져야 한다)
  const showFloat = canFloat && !state.inRow;
  const buttons = [
    state.noAlt && {
      key: "alt",
      text: "설명 없음",
      label: "대체 글이 없어요. 화면 읽기 프로그램이 이 그림을 읽지 못해요. 눌러서 설명 쓰기",
      warn: true,
      run: () => editor.emit("wenote:image-properties", { pos: state.pos }),
    },
    showFloat && {
      key: "front",
      text: "위에 띄우기",
      label: "글 위에 겹쳐 띄우기: 끌어서 아무 데나 놓을 수 있어요 (도장·서명)",
      active: state.floating && state.layer === "front",
      run: () => setImageLayer(editor, "front"),
    },
    showFloat && {
      key: "behind",
      text: "뒤에 깔기",
      label: "글 뒤에 깔기: 글이 그림 위에 보여요 (배경·워터마크)",
      active: state.floating && state.layer === "behind",
      run: () => setImageLayer(editor, "behind"),
    },
    {
      key: "properties",
      text: "속성",
      label: "그림 속성: 배치·크기·위치·대체 글 (그림을 두 번 누르거나 Alt+Enter)",
      run: () => editor.emit("wenote:image-properties", { pos: state.pos }),
    },
    ...(state.floating && state.order
      ? [
          { key: "order-front", text: "맨 앞으로", label: "겹친 그림 중 맨 앞으로 (같은 위·아래 층 안에서)", disabled: !state.order.up, run: () => reorderFloatingImage(editor, state.pos, "front") },
          { key: "order-forward", text: "앞으로", label: "겹친 그림 중 한 칸 앞으로", disabled: !state.order.up, run: () => reorderFloatingImage(editor, state.pos, "forward") },
          { key: "order-backward", text: "뒤로", label: "겹친 그림 중 한 칸 뒤로", disabled: !state.order.down, run: () => reorderFloatingImage(editor, state.pos, "backward") },
          { key: "order-back", text: "맨 뒤로", label: "겹친 그림 중 맨 뒤로 (같은 위·아래 층 안에서)", disabled: !state.order.down, run: () => reorderFloatingImage(editor, state.pos, "back") },
        ]
      : []),
    state.floating && {
      key: "inline",
      text: "글과 함께",
      label: "띄우기 해제: 글 사이에 놓인 보통 그림으로",
      run: () => unfloatImage(editor),
    },
    ...sizeButtons,
    {
      key: "delete",
      text: "hero:trash",
      label: "그림 지우기",
      run: () => editor.chain().focus().deleteSelection().run(),
    },
  ].filter(Boolean);

  // 오른쪽 아래 손잡이: 끄는 동안은 점선 틀로 새 크기만 보이고, 손을 떼면 한 번에 바꾼다 (되돌리기 한 번)
  const startResize = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    const img = target.tagName === "IMG" ? target : target.querySelector("img");
    const box = contentBoxOf(img);
    const content = box?.width;
    if (!content || !rect.width) return;
    // 가운데 놓인 그림은 양쪽으로 줄고 늘므로, 손잡이가 마우스를 따라오게 두 배로 바꾼다
    const centered = Math.abs(rect.left + rect.width / 2 - box.center) < 2;
    const start = { x: event.clientX, width: rect.width, ratio: rect.height / rect.width, pos: state.pos, center: rect.left + rect.width / 2 };
    let percent = null;
    // 끄는 동안 문서가 바뀌면(다른 사람의 편집) 그림을 따라간다. 지워졌으면 그만둔다
    const follow = ({ transaction }) => {
      if (start.pos === null || !transaction.docChanged) return;
      start.pos = followImagePos(editor.state.doc, transaction.mapping, start.pos, state.src);
      if (start.pos === null) {
        stop();
        notify("그림이 지워져서 크기를 바꾸지 못했어요.", "info");
      }
    };
    const move = (moveEvent) => {
      const dx = (moveEvent.clientX - start.x) * (centered ? 2 : 1);
      const px = Math.max((content * MIN_IMAGE_WIDTH) / 100, Math.min(content, start.width + dx));
      percent = snapWidth((px / content) * 100);
      const shown = (content * percent) / 100;
      setDrag({ width: shown, height: shown * start.ratio, percent, left: centered ? start.center - shown / 2 - surface.left : rect.left - surface.left });
    };
    const stop = () => {
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", end);
      editor.off("transaction", follow);
      setDrag(null);
    };
    const end = () => {
      stop();
      if (percent !== null && start.pos !== null) setImageWidth(editor, start.pos, percent);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", end);
    editor.on("transaction", follow);
  };

  const left = rect.left - surface.left;
  const top = rect.top - surface.top;

  return (
    <>
      <div
        className={classNames(styles.popover, styles.formatBar, styles.imageMenu)}
        style={{ top: Math.max(top - 8, 8), left: left + rect.width / 2 }}
        onMouseDown={(event) => event.preventDefault()}
        role="toolbar"
        aria-label="그림"
      >
        {buttons.map((button) => (
          <button
            key={button.key}
            type="button"
            className={classNames(styles.formatButton, { [styles.formatActive]: button.active, [styles.formatWarn]: button.warn })}
            onClick={button.run}
            disabled={button.disabled}
            title={button.label}
            aria-label={button.label}
            aria-pressed={button.warn ? undefined : button.active}
          >
            <IconOrText value={button.text} />
          </button>
        ))}
        {width !== null && (
          <span className={styles.imageMenuHint} title="끌어서 옮기기, 방향키 1mm(Shift 5mm), 오른쪽 아래 손잡이로 크기">
            폭 {width}mm
          </span>
        )}
      </div>
      {state.sizable && (
        <span
          className={styles.imageResizeHandle}
          style={{ top: top + (drag ? drag.height : rect.height), left: drag ? drag.left + drag.width : left + rect.width }}
          onMouseDown={startResize}
          title="끌어서 크기 바꾸기 (본문 폭에 대한 %)"
          aria-hidden="true"
        />
      )}
      {drag && (
        <span className={styles.imageResizeGhost} style={{ top, left: drag.left, width: drag.width, height: drag.height }}>
          <span className={styles.imageResizeLabel}>{drag.percent}%</span>
        </span>
      )}
    </>
  );
};

export default ImageMenu;
