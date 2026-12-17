"use client";

// 고른 블록 표시: 통째로 고른 블록(lib/blockSelection.js) 위에 옅은 파란 판을 겹친다.
// 블록에 바탕색을 칠하면 판이 글자 끝에 딱 붙고, 목록은 글머리 점·번호가 판 밖에 남았다.
// 블록의 여백·자리는 그대로 두고 판만 조금 넓게 잡는다: 목록 항목은 점·번호까지, 옆으로 PAD_X, 위아래로 PAD_Y.
// 이어서 고른 블록들은 판을 블록마다 두되, 사이 빈칸을 반씩 나눠 채우고 GAP만큼만 띄운다 (살짝 떨어진 판).
// 블록 자리 그대로 판을 두면 문단 사이 여백만큼 넓은 줄무늬가 졌고(11/7), 판 하나로 합치면 블록 경계가 보이지 않았다.
import { useEffect, useState } from "react";
import { ITEM_TYPES, rowsOf } from "../lib/blockMove";
import { selectedRows } from "../lib/blockSelection";
import styles from "./EditorOverlays.module.scss";

const PAD_X = 6;
const PAD_Y = 3;
// 이어서 고른 블록 판 사이 틈 (px)
const GAP = 4;

/** 행이 화면에서 차지하는 자리. 목록 항목은 하위 항목까지, 왼쪽은 글머리 점·번호가 그려지는 목록 왼쪽 끝부터 */
const rowRect = (view, pos) => {
  const node = view.state.doc.nodeAt(pos);
  const dom = view.nodeDOM(pos);
  if (!node || !(dom instanceof HTMLElement)) return null;
  const rect = dom.getBoundingClientRect();
  if (!rect.width && !rect.height) return null;
  let { left } = rect;
  if (ITEM_TYPES.has(node.type.name) && dom.parentElement) left = Math.min(left, dom.parentElement.getBoundingClientRect().left);
  return { top: rect.top, bottom: rect.bottom, left, right: rect.right };
};

/** 고른 행들의 판 자리 (표면 기준). 이어서 고른 행들은 사이 빈칸을 가운데에서 나누고 GAP만큼 띄운다 */
const measureMarks = (view, surface, rows) => {
  const { doc } = view.state;
  const order = rowsOf(doc).map((row) => row.pos);
  const base = surface.getBoundingClientRect();
  const marks = [];
  let last = null;
  for (const pos of rows) {
    const rect = rowRect(view, pos);
    if (!rect) continue;
    const mark = { top: rect.top - PAD_Y, bottom: rect.bottom + PAD_Y, left: rect.left - PAD_X, right: rect.right + PAD_X };
    // 사이에 고르지 않은 행이 없고(앞 행의 하위 항목은 빼고), 화면에서 앞 행들 아래에 놓였으면 사이 빈칸을 나눈다.
    // 옆으로 나란한 행(단 나누기·그림 줄)이 이어서 골라졌으면 그중 가장 아래 끝(last.bottom)과 그 판을 기준으로 한다
    const contiguous = last && !order.some((other) => other >= last.end && other < pos);
    const joins = contiguous && rect.top >= last.bottom - 0.5;
    if (joins) {
      const middle = (last.bottom + rect.top) / 2;
      last.mark.bottom = Math.max(last.mark.top + 1, middle - GAP / 2);
      mark.top = Math.min(mark.bottom - 1, middle + GAP / 2);
    }
    marks.push(mark);
    const end = pos + doc.nodeAt(pos).nodeSize;
    last = contiguous && !joins && last.bottom > rect.bottom ? { ...last, end } : { end, bottom: rect.bottom, mark };
  }
  return marks.map(({ top, bottom, left, right }) => ({
    top: Math.round(top - base.top),
    left: Math.round(left - base.left),
    width: Math.round(right - left),
    height: Math.round(bottom - top),
  }));
};

const sameMarks = (a, b) =>
  a.length === b.length && a.every((mark, index) => ["top", "left", "width", "height"].every((key) => mark[key] === b[index][key]));

const BlockSelectMarks = ({ editor, surfaceRef }) => {
  const [marks, setMarks] = useState([]);

  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || !editor) return undefined;
    let frame = 0;
    const update = () => {
      frame = 0;
      if (editor.isDestroyed) return;
      const rows = selectedRows(editor.view.state);
      const next = rows ? measureMarks(editor.view, surface, rows) : [];
      setMarks((current) => (sameMarks(current, next) ? current : next));
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    // 고른 것이 바뀌거나 남의 변경(협업)으로 글이 움직이면, 그림이 늦게 뜨거나 창 크기가 바뀌어 줄이 다시 나뉘면 다시 잰다
    editor.on("transaction", schedule);
    const observer = new ResizeObserver(schedule);
    observer.observe(editor.view.dom);
    schedule();
    return () => {
      editor.off("transaction", schedule);
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [editor, surfaceRef]);

  return marks.map((mark, index) => <div key={index} className={styles.blockSelectMark} style={mark} aria-hidden="true" />);
};

export default BlockSelectMarks;
