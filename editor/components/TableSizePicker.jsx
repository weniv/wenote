"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import classNames from "classnames";
import styles from "./EditorOverlays.module.scss";
import { placeNear } from "./menuPlace";

const MAX_ROWS = 8;
const MAX_COLS = 10;

/**
 * 표 크기 고르기 (한글·워드처럼 칸 위에 마우스를 올려 행·열 수를 고르고 누르면 넣는다)
 * 키보드: 방향키로 고르고 Enter로 넣는다. Esc로 닫는다. 첫 행은 제목 행이 된다.
 *
 * @param {{ position: { anchorTop: number, anchorBottom: number, left: number, limitTop?: number, limitBottom?: number, top?: number },
 *   onPick: (size: { rows: number, cols: number }) => void, onClose: () => void }} props
 *   position은 화면(viewport) 기준 좌표다. 붙일 자리(anchorTop~anchorBottom) 아래에 열고, 아래 자리(limitBottom까지)가 모자라면 위로 연다.
 *   top만 주면 그 자리에 연다.
 */
const TableSizePicker = ({ position, onPick, onClose }) => {
  const [size, setSize] = useState({ rows: 3, cols: 3 });
  const ref = useRef(null);
  // 그린 뒤 제 높이·너비로 화면 안 자리를 정한다 (화면 아래쪽에서 아래로 열려 창 아래가 화면 밖으로 나갔다, 10/28 실사용 점검)
  const [place, setPlace] = useState(null);

  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || position.anchorBottom === undefined) return;
    const height = element.offsetHeight;
    const limitTop = position.limitTop ?? 8;
    const limitBottom = position.limitBottom ?? window.innerHeight - 8;
    const top = placeNear({ anchorTop: position.anchorTop, anchorBottom: position.anchorBottom, height, limitTop, limitBottom });
    const left = Math.max(8, Math.min(position.left, window.innerWidth - element.offsetWidth - 8));
    setPlace((current) => (current?.top === top && current?.left === left ? current : { top, left }));
  }, [position]);

  useEffect(() => {
    ref.current?.focus();
    const close = (event) => {
      if (!ref.current?.contains(event.target)) onClose();
    };
    // 화면 좌표로 띄웠으므로 스크롤하면 닫는다
    const onScroll = (event) => {
      if (!ref.current?.contains(event.target)) onClose();
    };
    document.addEventListener("mousedown", close);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("mousedown", close);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [onClose]);

  const onKeyDown = (event) => {
    const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };
    if (moves[event.key]) {
      event.preventDefault();
      const [dr, dc] = moves[event.key];
      setSize(({ rows, cols }) => ({
        rows: Math.min(Math.max(rows + dr, 1), MAX_ROWS),
        cols: Math.min(Math.max(cols + dc, 1), MAX_COLS),
      }));
    } else if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      onPick(size);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  return (
    <div
      ref={ref}
      className={classNames(styles.popover, styles.tablePicker)}
      style={{
        position: "fixed",
        top: place?.top ?? position.top ?? position.anchorBottom + 6,
        left: place?.left ?? position.left,
        // 자리를 재기 전 한 번은 숨긴다 (아래로 그려졌다가 위로 옮겨 가며 깜빡이지 않게)
        visibility: place || position.anchorBottom === undefined ? undefined : "hidden",
      }}
      role="dialog"
      aria-label="표 크기 고르기"
      tabIndex={-1}
      onKeyDown={onKeyDown}
    >
      <div className={styles.tableGrid} style={{ gridTemplateColumns: `repeat(${MAX_COLS}, 1fr)` }}>
        {Array.from({ length: MAX_ROWS * MAX_COLS }, (_, index) => {
          const row = Math.floor(index / MAX_COLS) + 1;
          const col = (index % MAX_COLS) + 1;
          return (
            <button
              key={index}
              type="button"
              tabIndex={-1}
              className={classNames(styles.tableCell, { [styles.tableCellActive]: row <= size.rows && col <= size.cols })}
              onMouseEnter={() => setSize({ rows: row, cols: col })}
              onClick={() => onPick({ rows: row, cols: col })}
              aria-label={`${row}행 ${col}열 표`}
            />
          );
        })}
      </div>
      <p className={styles.tableSize} aria-live="polite">
        {size.rows}행 × {size.cols}열
      </p>
    </div>
  );
};

export default TableSizePicker;
