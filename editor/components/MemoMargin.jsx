"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import classNames from "classnames";
import { useEditorState } from "@tiptap/react";
import { listMemos } from "../lib/memos";
import { IconOrText } from "./EditorIcon";
import styles from "./EditorOverlays.module.scss";

// 메모 상자 사이 간격과 상자 폭 (px). 폭은 EditorOverlays.module.scss의 .memoMarginCard(22rem)와 같다.
const GAP = 8;
const LINE_INSET = 12;
const CARD_WIDTH = 220;
// 글 칸과 메모 상자 사이
const CARD_GAP = 16;
// 자리가 모자랄 때 상자 대신 세우는 작은 표시
const MARKER_SIZE = 28;

/** 가로로 넘친 것을 잘라 내는 가장 가까운 바깥 상자의 오른쪽 끝 (없으면 창 오른쪽 끝) */
const clipRightOf = (element) => {
  let right = document.documentElement.clientWidth;
  for (let node = element.parentElement; node && node !== document.body; node = node.parentElement) {
    if (/(hidden|auto|scroll|clip)/.test(window.getComputedStyle(node).overflowX)) right = Math.min(right, node.getBoundingClientRect().right);
  }
  return right;
};

/**
 * 상자 자리 (본문 왼쪽 위 기준 px): 본문 오른쪽 안쪽 여백이 상자를 담을 만큼 넓으면(위룸 웹 화면이 메모 여백으로 비워 둔 자리)
 * 글 칸 바로 옆에, 아니면(쪽 윤곽처럼 여백이 종이 여백일 때) 본문 바깥 오른쪽에 둔다.
 * 그 자리가 창(또는 잘라 내는 바깥 상자) 밖으로 나가면 compact: 상자 대신 글 칸 오른쪽 끝에 작은 표시를 세운다.
 * 전에는 늘 본문 바깥(위룸은 비워 둔 여백 너머)에 두어 글에서 멀리 떨어졌고, 좁은 창에서는 화면 밖으로 나가 가로 스크롤이 생겼다(10/28).
 * 본문 상자에 CSS 변수 --memo-place: text 를 주면 여백을 비워 두지 않아도 글 칸 바로 옆(본문 안쪽 여백 위)에 둔다.
 * 위룸은 메모가 있어도 글 칸 폭·위치를 그대로 두고(10/30 요청: 메모 있는 문서만 여백이 달랐다) 옆자리가 모자라면 작은 표시로 둔다.
 */
const placeOf = (surface, origin, prose) => {
  const surfaceStyle = window.getComputedStyle(surface);
  const padRight = parseFloat(surfaceStyle.paddingRight) || 0;
  const inside = padRight >= CARD_WIDTH + CARD_GAP;
  const nearText = surfaceStyle.getPropertyValue("--memo-place").trim() === "text";
  // 여백 안에 둘 때는 본문(ProseMirror)의 안쪽 여백까지 빼 글 칸 바로 옆에 붙인다
  const proseRect = prose.getBoundingClientRect();
  const proseRight = proseRect.right - (parseFloat(window.getComputedStyle(prose).paddingRight) || 0) - origin.left;
  const textRight = inside ? Math.min(origin.width - padRight, proseRight) : nearText ? proseRight : origin.width;
  const cardLeft = textRight + CARD_GAP;
  const room = clipRightOf(surface) - origin.left;
  const compact = cardLeft + CARD_WIDTH > room;
  const markerLeft = Math.max(0, Math.min(textRight + 4, room - MARKER_SIZE - 4));
  return { textRight, cardLeft, compact, markerLeft };
};

/**
 * 메모 여백 (한글처럼): 본문 오른쪽 여백에 메모마다 상자(쓴 사람·날짜·내용)를 세우고, 메모를 단 글자에서 선을 잇는다.
 * 상자는 그 글자 높이에 두고, 겹치면 아래로 민다. 상자를 누르면 그 메모 카드(MemoPopover)를 열어 고치거나 지운다.
 * onPresence(true/false): 여백에 상자가 있는지 알린다 (데스크톱 앱이 종이를 왼쪽으로 옮겨 자리를 낸다).
 */
const MemoMargin = ({ editor, surfaceRef, onPresence }) => {
  const memos = useEditorState({
    editor,
    selector: ({ editor: current }) => (current ? listMemos(current.state.doc).filter((memo) => memo.anchored) : []),
    equalityFn: (a, b) => JSON.stringify(a) === JSON.stringify(b),
  });
  const [layout, setLayout] = useState({ items: [], width: 0, height: 0 });
  const [tick, setTick] = useState(0);
  const cardRefs = useRef(new Map());
  const presenceRef = useRef(onPresence);
  presenceRef.current = onPresence;

  const count = memos?.length || 0;
  useEffect(() => {
    presenceRef.current?.(count > 0);
  }, [count]);
  useEffect(() => () => presenceRef.current?.(false), []);

  // 본문 모양이 바뀌면(글을 고침, 쪽 나눔, 창 크기, 글꼴) 자리를 다시 잰다
  useEffect(() => {
    if (!editor || !surfaceRef.current) return undefined;
    let frame = 0;
    const remeasure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setTick((value) => value + 1));
    };
    const observer = typeof ResizeObserver === "function" ? new ResizeObserver(remeasure) : null;
    observer?.observe(editor.view.dom);
    observer?.observe(surfaceRef.current);
    editor.on("transaction", remeasure);
    window.addEventListener("resize", remeasure);
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      editor.off("transaction", remeasure);
      window.removeEventListener("resize", remeasure);
    };
  }, [editor, surfaceRef]);

  // 상자를 그린 뒤 높이를 재서 겹치지 않게 쌓는다
  useLayoutEffect(() => {
    const surface = surfaceRef.current;
    if (!editor || !surface || !count) {
      setLayout((current) => (current.items.length ? { items: [], width: 0, height: 0 } : current));
      return;
    }
    const origin = surface.getBoundingClientRect();
    const place = placeOf(surface, origin, editor.view.dom);
    let bottom = -Infinity;
    const items = [];
    for (const memo of memos) {
      const anchors = editor.view.dom.querySelectorAll(`[data-memo="${CSS.escape(memo.id)}"]`);
      if (!anchors.length) continue;
      const first = anchors[0].getBoundingClientRect();
      const last = anchors[anchors.length - 1].getBoundingClientRect();
      const height = place.compact ? MARKER_SIZE : cardRefs.current.get(memo.id)?.offsetHeight || 64;
      const top = Math.max(first.top - origin.top - 6, bottom + GAP);
      bottom = top + height;
      items.push({ id: memo.id, top, anchorX: last.right - origin.left, anchorY: last.bottom - origin.top });
    }
    const next = { items, ...place, width: origin.width, height: Math.max(origin.height, bottom + GAP) };
    setLayout((current) => (JSON.stringify(current) === JSON.stringify(next) ? current : next));
  }, [editor, surfaceRef, memos, count, tick]);

  if (!count) return null;
  const byId = new Map(layout.items.map((item) => [item.id, item]));
  const open = (id) => editor.emit("wenote:show-memo", id);

  if (layout.compact) {
    return (
      <div className={styles.memoMarginLayer} aria-label="메모" role="complementary">
        {memos.map((memo) => {
          const place = byId.get(memo.id);
          return (
            <button
              key={memo.id}
              type="button"
              className={classNames(styles.memoMarker, { [styles.memoMarginPending]: !place })}
              style={{ top: place?.top ?? 0, left: layout.markerLeft }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => open(memo.id)}
              title={`${memo.author || "메모"}: ${memo.text || "메모 내용이 비어 있어요."}${memo.replies?.length ? ` (답장 ${memo.replies.length})` : ""}`}
              aria-label={`메모 보기: ${memo.author || "메모"}`}
            >
              <IconOrText value="hero:chat-bubble-left-ellipsis" />
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className={styles.memoMarginLayer} aria-label="메모" role="complementary">
      <svg className={styles.memoLines} width={layout.cardLeft || 0} height={layout.height} aria-hidden="true">
        {layout.items.map((item) => {
          // 글자 끝 → 글 칸 오른쪽 끝(같은 높이) → 메모 상자 왼쪽 위
          const edge = Math.max(item.anchorX, layout.textRight - LINE_INSET);
          const cardX = layout.cardLeft;
          return (
            <polyline
              key={item.id}
              points={`${item.anchorX},${item.anchorY} ${edge},${item.anchorY} ${cardX},${item.top + 14}`}
              fill="none"
            />
          );
        })}
      </svg>
      {memos.map((memo) => {
        const place = byId.get(memo.id);
        return (
          <button
            key={memo.id}
            type="button"
            ref={(element) => (element ? cardRefs.current.set(memo.id, element) : cardRefs.current.delete(memo.id))}
            className={classNames(styles.memoMarginCard, { [styles.memoMarginPending]: !place })}
            style={{ top: place?.top ?? 0, left: layout.cardLeft }}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => open(memo.id)}
            title="눌러서 메모 고치기"
          >
            <span className={styles.memoMarginHead}>
              <span className={styles.memoMarginAuthor}>{memo.author || "메모"}</span>
              {memo.date && <span className={styles.memoMarginDate}>{memo.date}</span>}
            </span>
            <span className={styles.memoMarginText}>{memo.text || "메모 내용이 비어 있어요."}</span>
            {memo.replies?.length > 0 && <span className={styles.memoMarginReplies}>답장 {memo.replies.length}</span>}
          </button>
        );
      })}
    </div>
  );
};

export default MemoMargin;
