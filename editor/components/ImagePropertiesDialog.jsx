"use client";

import { useEffect, useRef, useState } from "react";
import classNames from "classnames";
import { DEFAULT_FLOAT_WIDTH, IMAGE_NODE_TYPES, floatImage, normalizeFloatAttrs, unfloatImage, updateFloatingImage } from "../lib/floatingImages";
import { MAX_IMAGE_WIDTH, MIN_IMAGE_WIDTH, normalizeImageWidth, setImageWidth } from "../lib/imageSize";
import { followImagePos } from "../lib/imageUploadTarget";
import { useEditorNotify } from "./host";
import styles from "./EditorOverlays.module.scss";

const PX_PER_MM = 96 / 25.4;
// 띄울 때 처음 폭의 상한 (floatImage와 같다)
const MAX_INITIAL_WIDTH = 40;
// 이보다 낮으면 인쇄할 때 흐리다고 알리고, 이만큼이 되는 그림 크기를 권한다
const LOW_DPI = 200;
const GOOD_DPI = 300;

const PLACEMENTS = [
  { value: "inline", label: "글자처럼 취급", hint: "글과 함께 흐르는 보통 그림" },
  { value: "front", label: "글 앞으로", hint: "글 위에 겹쳐 자유롭게 놓기 (도장·서명)" },
  { value: "behind", label: "글 뒤로", hint: "글 아래에 깔아 자유롭게 놓기" },
];

const numberOf = (value, fallback) => {
  const number = Number.parseFloat(String(value).replace(",", "."));
  return Number.isFinite(number) ? number : fallback;
};

/** 두 번 누른 <img>의 문서 위치. 고른 그림이면 그 자리, 아니면 DOM에서 찾는다 */
const imagePosOf = (view, img) => {
  const { selection, doc } = view.state;
  const holds = (pos) => {
    const dom = view.nodeDOM(pos);
    return dom === img || Boolean(dom?.contains?.(img));
  };
  if (selection.node && holds(selection.from)) return selection.from;
  let pos;
  try {
    pos = view.posAtDOM(img, 0);
  } catch {
    return null;
  }
  for (const candidate of [pos, pos - 1]) {
    const node = candidate >= 0 ? doc.nodeAt(candidate) : null;
    if (node && IMAGE_NODE_TYPES.has(node.type.name) && holds(candidate)) return candidate;
  }
  return null;
};

/**
 * 그림 속성 (한글의 개체 속성): 그림을 두 번 누르거나 그림 메뉴의 "속성"으로 연다.
 * 배치를 '글자처럼 취급'에서 '글 앞으로'·'글 뒤로'로 바꾸면 그림이 그 자리에 떠서, 마우스로 끌어 아무 데나 놓을 수 있다.
 * 떠 있는 그림은 폭과 기준 문단에서의 가로·세로 거리(mm)를 숫자로 맞출 수 있다.
 */
const ImagePropertiesDialog = ({ editor, floatingImages = true, describeImage = null }) => {
  const [form, setForm] = useState(null);
  // 누가 언제 올린 그림인지 (쓰는 곳이 describeImage를 줄 때만, 10/28 회의록의 '누가 넣었는지 모르는 그림')
  const [origin, setOrigin] = useState(null);
  const dialogRef = useRef(null);
  const notify = useEditorNotify();
  // 창을 연 그림 { pos, src }. 창이 열린 동안 문서가 바뀌면(다른 사람의 편집 등) 그림을 따라간다
  const openedRef = useRef(null);

  useEffect(() => {
    if (!editor) return undefined;
    const show = ({ pos }) => {
      const node = editor.state.doc.nodeAt(pos);
      if (!node || !IMAGE_NODE_TYPES.has(node.type.name) || !editor.isEditable) return;
      const floating = node.type.name === "floatingImage";
      const attrs = floating ? normalizeFloatAttrs(node.attrs) : null;
      const dom = editor.view.nodeDOM(pos);
      const shown = dom?.getBoundingClientRect?.().width;
      // 인쇄 해상도를 알리려고 그림 파일의 가로 픽셀을 잰다
      const img = dom?.tagName === "IMG" ? dom : dom?.querySelector?.("img");
      const width = floating ? attrs.width : shown ? Math.round(Math.min(shown / PX_PER_MM, MAX_INITIAL_WIDTH) * 10) / 10 : DEFAULT_FLOAT_WIDTH;
      openedRef.current = { pos, src: node.attrs.src };
      setOrigin(null);
      if (describeImage && node.attrs.src) {
        const src = node.attrs.src;
        Promise.resolve(describeImage(src))
          .then((info) => openedRef.current?.src === src && info && setOrigin(info))
          .catch(() => {});
      }
      setForm((current) => ({
        // 창을 새로 열 때마다 바뀌는 번호 (초점을 배치 단추로 옮긴다)
        openKey: (current?.openKey || 0) + 1,
        pos,
        floating,
        placement: floating ? attrs.layer : "inline",
        width: String(width),
        x: String(attrs?.x ?? 0),
        y: String(attrs?.y ?? 0),
        naturalWidth: img?.naturalWidth || 0,
        // 글자처럼 취급하는 보통 그림의 폭 (본문 폭에 대한 %, 비우면 원래 크기). 글자 사이 그림은 크기를 두지 않는다
        sizable: node.type.name !== "inlineImage",
        percent: node.type.name === "image" && node.attrs.width ? String(normalizeImageWidth(node.attrs.width)) : "",
        // HTML 그림 줄의 px 폭 (<img … width="300">). %를 새로 넣을 때만 바꾼다
        pixelWidth: node.type.name === "image" && !node.attrs.width ? node.attrs.pixelWidth || null : null,
        // 대체 글(화면 읽기 프로그램·그림이 안 보일 때)과 캡션(보통 그림의 제목, 그림 아래 글)
        alt: node.attrs.alt || "",
        caption: node.type.name === "image" ? node.attrs.title || "" : null,
      }));
    };
    // 떠 있는 그림은 노드 뷰가 알린다 (floatingImageView.js). 보통 그림·글자 사이 그림은 여기서 받는다.
    const onDoubleClick = (event) => {
      const img = event.target instanceof Element ? event.target.closest("img") : null;
      if (!img || img.closest(".floating-image-anchor")) return;
      const pos = imagePosOf(editor.view, img);
      if (pos !== null) show({ pos });
    };
    editor.on("wenote:image-properties", show);
    editor.view.dom.addEventListener("dblclick", onDoubleClick);
    return () => {
      editor.off("wenote:image-properties", show);
      editor.view.dom.removeEventListener("dblclick", onDoubleClick);
    };
  }, [editor, describeImage]);

  // 창이 열린 동안 문서가 바뀌면 그림 위치를 다시 잡는다. 그림이 지워졌으면 창을 닫고 알린다
  // (예전에는 처음 위치를 그대로 써서 남이 위에 글을 넣으면 다른 그림이나 글이 바뀌었다)
  const isOpen = form !== null;
  useEffect(() => {
    if (!editor || !isOpen) return undefined;
    const follow = ({ transaction }) => {
      const opened = openedRef.current;
      if (!opened || !transaction.docChanged) return;
      const pos = followImagePos(editor.state.doc, transaction.mapping, opened.pos, opened.src);
      if (pos === null) {
        openedRef.current = null;
        setForm(null);
        notify("그림이 지워져서 그림 속성 창을 닫았어요.", "info");
        return;
      }
      if (pos === opened.pos) return;
      openedRef.current = { ...opened, pos };
      setForm((current) => (current ? { ...current, pos } : current));
    };
    editor.on("transaction", follow);
    return () => editor.off("transaction", follow);
  }, [editor, isOpen, notify]);

  useEffect(() => {
    // 창을 열 때 고른 배치에 초점을 둔다 (방향키로 배치를 바꾸고 Enter로 설정)
    if (form) dialogRef.current?.querySelector("input:checked")?.focus();
    // 창을 연 때만 옮긴다. form 전체를 넣으면 칸에 글을 칠 때마다 초점이 배치 단추로 튄다
    // (다른 사람의 편집으로 그림 자리만 옮긴 때는 그대로 둔다).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form?.openKey]);

  if (!form) return null;

  const close = () => {
    openedRef.current = null;
    setForm(null);
    editor.view.focus();
  };
  const set = (key) => (event) => setForm((current) => ({ ...current, [key]: event.target.value }));
  const free = form.placement !== "inline";

  const apply = (event) => {
    event?.preventDefault();
    const node = editor.state.doc.nodeAt(form.pos);
    openedRef.current = null;
    setForm(null);
    if (!node || !IMAGE_NODE_TYPES.has(node.type.name)) return;
    const width = numberOf(form.width, DEFAULT_FLOAT_WIDTH);
    // 대체 글·캡션 (떠 있는 그림은 대체 글만)
    const alt = form.alt.trim();
    const caption = form.caption === null ? undefined : form.caption.trim() || null;
    const current = editor.state.doc.nodeAt(form.pos);
    const changed = current && ((current.attrs.alt || "") !== alt || (caption !== undefined && (current.attrs.title || null) !== caption));
    if (changed) {
      const attrs = { ...current.attrs, alt: alt || null, ...(caption !== undefined ? { title: caption } : {}) };
      editor.view.dispatch(editor.state.tr.setNodeMarkup(form.pos, undefined, attrs));
    }
    if (!free) {
      if (form.floating) unfloatImage(editor, form.pos);
      // px 폭 그림은 너비 칸을 비워 둔 채 확인하면 px 폭을 그대로 둔다
      if (form.sizable && !(form.pixelWidth && !form.percent.trim())) {
        setImageWidth(editor, form.pos, form.percent.trim() ? numberOf(form.percent, null) : null);
      }
      editor.view.focus();
    } else if (form.floating) {
      updateFloatingImage(editor, form.pos, { layer: form.placement, width, x: numberOf(form.x, 0), y: numberOf(form.y, 0) });
    } else {
      floatImage(editor, form.pos, { layer: form.placement, width });
    }
  };

  return (
    <div className={styles.dialogBackdrop} onMouseDown={(event) => event.target === event.currentTarget && close()}>
      <form
        ref={dialogRef}
        className={classNames(styles.popover, styles.imageDialog)}
        role="dialog"
        aria-modal="true"
        aria-labelledby="wenote-image-properties-title"
        onSubmit={apply}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            event.preventDefault();
            close();
          }
        }}
      >
        <h2 id="wenote-image-properties-title" className={styles.dialogTitle}>
          그림 속성
        </h2>
        {origin?.uploader && (
          <p className={styles.dialogNote}>
            올린 사람 {origin.uploader}
            {origin.uploadedAt ? ` · ${origin.uploadedAt}` : ""}
          </p>
        )}

        <fieldset className={styles.dialogGroup}>
          <legend className={styles.dialogLegend}>본문과의 배치</legend>
          <div className={styles.placementList}>
            {/* 떠 있는 그림을 끈 편집기는 '글자처럼 취급'만 (이미 떠 있는 그림은 셋 다 보여 되돌릴 수 있게) */}
            {PLACEMENTS.filter((item) => floatingImages || form.floating || item.value === "inline").map((item) => (
              <label key={item.value} className={classNames(styles.placementOption, { [styles.placementActive]: form.placement === item.value })}>
                <input type="radio" name="placement" value={item.value} checked={form.placement === item.value} onChange={set("placement")} />
                <span className={styles.placementLabel}>{item.label}</span>
                <span className={styles.placementHint}>{item.hint}</span>
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className={styles.dialogGroup}>
          <legend className={styles.dialogLegend}>설명</legend>
          <label className={styles.dialogFieldWide}>
            <span>대체 글</span>
            <input className={styles.dialogInput} value={form.alt} onChange={set("alt")} placeholder="그림이 안 보일 때·화면 읽기 프로그램이 읽는 글" />
          </label>
          {form.caption !== null && (
            <label className={styles.dialogFieldWide}>
              <span>캡션</span>
              <input className={styles.dialogInput} value={form.caption} onChange={set("caption")} placeholder="그림 아래에 보일 글 (비우면 없음)" />
            </label>
          )}
        </fieldset>

        {!free && form.sizable && (
          <fieldset className={styles.dialogGroup}>
            <legend className={styles.dialogLegend}>크기</legend>
            <div className={styles.dialogFields}>
              <label className={styles.dialogField}>
                <span>너비</span>
                <input
                  className={styles.dialogInput}
                  type="number"
                  min={MIN_IMAGE_WIDTH}
                  max={MAX_IMAGE_WIDTH}
                  step="1"
                  placeholder={form.pixelWidth ? `${form.pixelWidth}px` : "원래"}
                  value={form.percent}
                  onChange={set("percent")}
                />
                <span className={styles.dialogUnit}>%</span>
              </label>
            </div>
            <p className={styles.dialogNote}>
              {form.pixelWidth
                ? `지금은 ${form.pixelWidth}px로 정해져 있어요. %를 넣으면 본문 폭에 대한 비율로 바뀌어요(그림 메뉴의 '원래'는 px 폭을 지워요).`
                : "본문 폭에 대한 비율이에요. 비우면 원래 크기로 보여요(본문 폭을 넘지 않게)."}
            </p>
          </fieldset>
        )}

        {(free || (!form.sizable && floatingImages)) && (
          <fieldset className={styles.dialogGroup} disabled={!free}>
            <legend className={styles.dialogLegend}>크기와 위치</legend>
            <div className={styles.dialogFields}>
              <label className={styles.dialogField}>
                <span>너비</span>
                <input className={styles.dialogInput} type="number" min="3" max="400" step="0.1" value={form.width} onChange={set("width")} />
                <span className={styles.dialogUnit}>mm</span>
              </label>
              {form.floating && (
                <>
                  <label className={styles.dialogField}>
                    <span>가로</span>
                    <input className={styles.dialogInput} type="number" step="0.1" value={form.x} onChange={set("x")} />
                    <span className={styles.dialogUnit}>mm</span>
                  </label>
                  <label className={styles.dialogField}>
                    <span>세로</span>
                    <input className={styles.dialogInput} type="number" step="0.1" value={form.y} onChange={set("y")} />
                    <span className={styles.dialogUnit}>mm</span>
                  </label>
                </>
              )}
            </div>
            {(() => {
              // 인쇄 해상도 (그림 픽셀 ÷ 인쇄 폭). 도장·서명이 흐리게 나오지 않게 300dpi 안팎을 권한다.
              const width = numberOf(form.width, 0);
              if (!form.naturalWidth || !(width > 0)) return null;
              const dpi = Math.round(form.naturalWidth / (width / 25.4));
              const low = dpi < LOW_DPI;
              return (
                <p className={classNames(styles.dialogNote, { [styles.dialogWarn]: low })}>
                  인쇄 해상도 약 {dpi}dpi (그림 가로 {form.naturalWidth}px).
                  {low && ` 흐리게 보일 수 있어요. 가로 ${Math.ceil((width / 25.4) * GOOD_DPI)}px 이상인 그림을 쓰면 또렷해요.`}
                </p>
              );
            })()}
            <p className={styles.dialogNote}>
              {form.floating
                ? "가로·세로는 그림을 놓은 문단 바로 아래에서 잰 거리예요."
                : "설정하면 그림이 지금 자리에 떠요. 마우스로 끌어 원하는 곳에 놓으세요."}
            </p>
          </fieldset>
        )}

        <p className={styles.dialogHelp}>
          자유 배치한 그림은 마우스로 끌어 옮기고, 방향키로 1mm(Shift 5mm)씩 움직여요. 오른쪽 아래 손잡이로 크기를 바꿔요.
        </p>

        <div className={styles.memoActions}>
          <button type="button" className={styles.memoCancel} onClick={close}>
            취소
          </button>
          <button type="submit" className={styles.inlineSubmit}>
            설정
          </button>
        </div>
      </form>
    </div>
  );
};

export default ImagePropertiesDialog;
