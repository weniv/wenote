"use client";

// 여백에서 끌어 블록 고르기: 글 바깥(왼쪽·오른쪽 여백, 마지막 블록 아래)을 누른 채 끌면 사각형이 그려지고,
// 사각형 높이에 걸친 블록들이 골라진다. 고른 뒤 Delete·Backspace로 지우고, Ctrl+C·X로 복사·잘라낸다 (lib/blockSelection.js).
// 글 위를 누르면 평소처럼 글자 선택이다.
import { useEffect, useRef, useState } from "react";
import { TextSelection } from "@tiptap/pm/state";
import { rowsOf } from "../lib/blockMove";
import { lineAtEnd } from "../lib/endClick";
import { selectedRows, setBlockSelection, topMostRows } from "../lib/blockSelection";
import { rowBox, scrollParentOf } from "./blockDrag";
import styles from "./EditorOverlays.module.scss";

// 이만큼 움직이기 전에는 끌기가 아니라 누르기다 (누르기는 고른 것만 푼다)
const DRAG_THRESHOLD = 4;
// 화면 위·아래 끝에서 이만큼 안쪽이면 저절로 스크롤한다
const SCROLL_EDGE = 56;

/** 본문의 글 칸(왼쪽·오른쪽 여백을 뺀 자리)과 마지막 블록의 아래 끝 */
const contentBounds = (view) => {
  const rect = view.dom.getBoundingClientRect();
  const style = window.getComputedStyle(view.dom);
  let bottom = rect.top;
  for (const child of view.dom.children) {
    if (child instanceof HTMLElement && child.offsetParent !== null) bottom = Math.max(bottom, child.getBoundingClientRect().bottom);
  }
  return {
    left: rect.left + (parseFloat(style.paddingLeft) || 0),
    right: rect.right - (parseFloat(style.paddingRight) || 0),
    bottom,
  };
};

/** 이 누르기가 글 바깥에서 시작했는가 (본문 여백, 또는 본문을 담은 바깥 자리) */
const startsOutsideText = (view, surface, event) => {
  const { target } = event;
  if (!(target instanceof Element)) return false;
  // 본문 자체(블록 사이·여백) 또는 편집 영역을 담은 바깥 요소만. 메뉴·메모·도구 막대·블록 안은 아니다.
  if (target !== view.dom && !target.contains(surface)) return false;
  const surfaceRect = surface.getBoundingClientRect();
  if (event.clientY < surfaceRect.top || event.clientY > surfaceRect.bottom) return false;
  const bounds = contentBounds(view);
  return event.clientX < bounds.left || event.clientX > bounds.right || event.clientY > bounds.bottom;
};

const BlockSelectBox = ({ editor, surfaceRef }) => {
  const [box, setBox] = useState(null);
  const boxRef = useRef(null);
  boxRef.current = box;

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || !editor) return undefined;
    const { view } = editor;
    const scroller = scrollParentOf(surface);
    const area = scroller === document.scrollingElement || scroller === document.documentElement ? document : scroller;
    let drag = null;
    let frame = 0;
    let scrollTimer = 0;

    // 사각형은 표면(surface) 기준 자리로 기억한다. 스크롤해도 시작점이 문서와 함께 움직인다.
    const toSurface = (x, y) => {
      const rect = surface.getBoundingClientRect();
      return { x: x - rect.left, y: y - rect.top };
    };

    const update = () => {
      frame = 0;
      if (!drag?.started) return;
      const rect = surface.getBoundingClientRect();
      const end = toSurface(drag.pointer.x, drag.pointer.y);
      const next = {
        left: Math.min(drag.start.x, end.x),
        top: Math.min(drag.start.y, end.y),
        width: Math.abs(end.x - drag.start.x),
        height: Math.abs(end.y - drag.start.y),
      };
      setBox(next);
      // 사각형 높이에 걸친 행들 (목록 항목은 자기 줄만 잰다)
      const top = rect.top + next.top;
      const bottom = top + next.height;
      const hits = rowsOf(view.state.doc)
        .filter(({ pos }) => {
          const row = rowBox(view, pos);
          return row && row.bottom > top && row.top < bottom;
        })
        .map(({ pos }) => pos);
      const rows = topMostRows(view.state.doc, hits);
      const current = selectedRows(view.state) || [];
      if (rows.length !== current.length || rows.some((pos, index) => pos !== current[index])) {
        view.dispatch(setBlockSelection(view.state.tr, rows));
      }
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };

    const autoScroll = () => {
      scrollTimer = 0;
      if (!drag?.started) return;
      const bounds = area === document ? { top: 0, bottom: window.innerHeight } : scroller.getBoundingClientRect();
      let step = 0;
      if (drag.pointer.y < bounds.top + SCROLL_EDGE) step = -Math.ceil((bounds.top + SCROLL_EDGE - drag.pointer.y) / 4);
      else if (drag.pointer.y > bounds.bottom - SCROLL_EDGE) step = Math.ceil((drag.pointer.y - (bounds.bottom - SCROLL_EDGE)) / 4);
      if (step) {
        scroller.scrollTop += step;
        schedule();
      }
      scrollTimer = requestAnimationFrame(autoScroll);
    };

    const finish = () => {
      window.removeEventListener("mousemove", onMove, true);
      window.removeEventListener("mouseup", onUp, true);
      window.removeEventListener("keydown", onKey, true);
      cancelAnimationFrame(frame);
      cancelAnimationFrame(scrollTimer);
      frame = 0;
      scrollTimer = 0;
      drag = null;
      setBox(null);
    };
    const onMove = (event) => {
      if (!drag) return;
      drag.pointer = { x: event.clientX, y: event.clientY };
      if (!drag.started) {
        if (Math.hypot(event.clientX - drag.origin.x, event.clientY - drag.origin.y) < DRAG_THRESHOLD) return;
        drag.started = true;
        scrollTimer = requestAnimationFrame(autoScroll);
      }
      schedule();
    };
    const onUp = (event) => {
      const started = drag?.started;
      if (started) update();
      finish();
      // 고른 블록에 키(Delete·복사)가 가도록 본문에 초점을 둔다
      if (started && selectedRows(view.state)) view.focus();
      else if (!started) placeCaret(event);
    };
    // 끌지 않고 누르기만 했으면 그 자리에 쓸 수 있게 한다: 마지막 블록 아래면 새 줄(endClick.js),
    // 왼쪽·오른쪽 여백이면 그 높이의 가장 가까운 글자 자리. 하위 문서 링크·카드처럼 글을 이어 쓸 수 없는 블록 아래에도 쓸 수 있다.
    const placeCaret = (event) => {
      if (!editor.isEditable || editor.isDestroyed) return;
      const bounds = contentBounds(view);
      if (event.clientY > bounds.bottom) {
        view.dispatch(lineAtEnd(view.state));
        view.focus();
        return;
      }
      const left = Math.min(Math.max(event.clientX, bounds.left + 1), bounds.right - 1);
      const found = view.posAtCoords({ left, top: event.clientY });
      if (!found) return;
      const $pos = view.state.doc.resolve(found.pos);
      view.dispatch(view.state.tr.setSelection(TextSelection.near($pos)).scrollIntoView());
      view.focus();
    };
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      finish();
      view.dispatch(setBlockSelection(view.state.tr, null));
    };
    const onDown = (event) => {
      if (event.button !== 0 || !editor.isEditable || drag) return;
      if (!startsOutsideText(view, surface, event)) return;
      // 글자 선택·초점 옮기기를 시작하지 않는다 (본문의 누르기 처리까지 가지 않게 먼저 받는다)
      event.preventDefault();
      event.stopPropagation();
      if (selectedRows(view.state)) view.dispatch(setBlockSelection(view.state.tr, null));
      const origin = { x: event.clientX, y: event.clientY };
      drag = { origin, start: toSurface(origin.x, origin.y), pointer: origin, started: false };
      window.addEventListener("mousemove", onMove, true);
      window.addEventListener("mouseup", onUp, true);
      window.addEventListener("keydown", onKey, true);
    };
    const onScroll = () => drag?.started && schedule();
    // 편집기 바깥(도구 막대·다른 화면)을 누르면 고른 것을 푼다. 핸들·블록 메뉴는 고른 블록을 다루므로 둔다.
    const onDocumentDown = (event) => {
      if (!selectedRows(view.state) || !(event.target instanceof Element)) return;
      if (view.dom.contains(event.target) || event.target.closest(`.${styles.handleBar}, .${styles.blockMenu}`)) return;
      view.dispatch(setBlockSelection(view.state.tr, null));
    };

    area.addEventListener("mousedown", onDown, true);
    area.addEventListener("scroll", onScroll, true);
    document.addEventListener("mousedown", onDocumentDown, true);
    return () => {
      document.removeEventListener("mousedown", onDocumentDown, true);
      area.removeEventListener("mousedown", onDown, true);
      area.removeEventListener("scroll", onScroll, true);
      finish();
    };
  }, [editor, surfaceRef]);

  if (!box) return null;
  return <div className={styles.blockSelectBox} style={box} aria-hidden="true" />;
};

export default BlockSelectBox;
