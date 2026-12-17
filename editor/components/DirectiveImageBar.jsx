"use client";

import { useEffect, useRef, useState } from "react";
import classNames from "classnames";
import { useEditorState } from "@tiptap/react";
import { NodeSelection } from "@tiptap/pm/state";
import { parseDirectiveAttributes, setDirectiveAttribute } from "../lib/bookSyntax";
import styles from "./EditorOverlays.module.scss";

/**
 * 교재 문법 그림(::img{src="…" alt="…" width="…"}, 교재 편집기와 위룸)을 고르면 아래에 대체 글·너비 입력란을 띄운다.
 * 교재 원고의 ::img는 대체 글이 빈 것(alt="")이 많은데, 전에는 편집 화면에서 고칠 길이 원문 탭뿐이었다.
 * 고친 속성만 바꾸고 나머지 속성 표기(순서·따옴표)는 그대로 둔다 (setDirectiveAttribute). Enter 적용, Esc 닫기.
 * 키보드: 그림을 고른 채 Alt+Enter를 누르면 대체 글 칸으로 간다.
 */
const DirectiveImageBar = ({ editor, surfaceRef, isBook = true }) => {
  const state = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const { selection } = current?.state || {};
      const node = selection instanceof NodeSelection ? selection.node : null;
      if (!node || node.type.name !== "directiveImage" || !current.isEditable) return null;
      return { pos: selection.from, attrs: node.attrs.attrs || "" };
    },
  });
  // 고치는 중인 값 (null이면 원래 값)
  const [draft, setDraft] = useState(null);
  const altRef = useRef(null);
  useEffect(() => setDraft(null), [state?.pos, state?.attrs]);
  // 키보드로: 교재 그림을 고른 채 Alt+Enter를 누르면 대체 글 칸으로 간다 (bookSyntax.js DirectiveImage의 Alt-Enter)
  useEffect(() => {
    if (!editor) return undefined;
    const focusAlt = () => requestAnimationFrame(() => altRef.current?.focus());
    editor.on("wenote:directive-image-edit", focusAlt);
    return () => editor.off("wenote:directive-image-edit", focusAlt);
  }, [editor]);

  if (!state || !surfaceRef.current) return null;
  const dom = editor.view.nodeDOM(state.pos);
  if (!(dom instanceof HTMLElement)) return null;
  const rect = dom.getBoundingClientRect();
  const surface = surfaceRef.current.getBoundingClientRect();
  const parsed = parseDirectiveAttributes(state.attrs);
  const current = { alt: parsed.alt || "", width: parsed.width || "" };
  const values = draft ?? current;
  const noAlt = !current.alt.trim();

  const apply = () => {
    if (!draft) return;
    const node = editor.state.doc.nodeAt(state.pos);
    if (!node) return;
    let attrs = state.attrs;
    const alt = draft.alt.trim();
    const width = draft.width.trim().replace(/px$/i, "");
    // 대체 글은 비워도 alt=""를 남긴다 (공개 화면이 장식 그림으로 읽는다). 너비는 비우면 속성을 지운다.
    if (alt !== current.alt) attrs = setDirectiveAttribute(attrs, "alt", alt, { text: true, keepEmpty: true });
    if (width !== current.width && (width === "" || /^\d{1,5}%?$/.test(width))) attrs = setDirectiveAttribute(attrs, "width", width);
    if (attrs !== state.attrs) {
      const tr = editor.state.tr.setNodeMarkup(state.pos, undefined, { ...node.attrs, attrs });
      tr.setSelection(NodeSelection.create(tr.doc, state.pos));
      editor.view.dispatch(tr);
    }
    setDraft(null);
    editor.view.focus();
  };
  const set = (key) => (event) => setDraft({ ...values, [key]: event.target.value });

  return (
    <div
      className={classNames(styles.popover, styles.buttonBar)}
      style={{ top: rect.bottom - surface.top + 6, left: Math.max(rect.left - surface.left, 8) }}
      role="group"
      aria-label={isBook ? "교재 그림 속성" : "그림 속성"}
      // 입력란을 누르면 편집기 포커스가 빠지므로, 그 전에 고치는 상태로 바꿔 막대가 사라지지 않게 한다
      onMouseDown={() => setDraft((value) => value ?? current)}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing) {
          event.preventDefault();
          event.stopPropagation();
          apply();
        } else if (event.key === "Escape") {
          event.preventDefault();
          setDraft(null);
          editor.view.focus();
        }
      }}
    >
      <span className={classNames(styles.inlineLabel, { [styles.formatWarn]: noAlt })}>{noAlt ? "대체 글 없음" : "대체 글"}</span>
      <input
        ref={altRef}
        className={styles.inlineInput}
        value={values.alt}
        onFocus={() => setDraft((value) => value ?? current)}
        onChange={set("alt")}
        placeholder="화면 읽기 프로그램이 읽는 그림 설명"
        aria-label="대체 글"
      />
      <span className={styles.inlineLabel}>너비</span>
      <input
        className={classNames(styles.inlineInput, styles.inlineInputNarrow)}
        value={values.width}
        onChange={set("width")}
        placeholder="원래"
        aria-label="너비 (px 또는 %)"
      />
      <button type="button" className={styles.inlineSubmit} onClick={apply} disabled={!draft}>
        적용
      </button>
    </div>
  );
};

export default DirectiveImageBar;
