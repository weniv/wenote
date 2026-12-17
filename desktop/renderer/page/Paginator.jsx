import { useEffect, useImperativeHandle, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { computePageBreaks, planSpacers } from "./pageBreaks";
import { MM_TO_PX, pageGeometry } from "./pageSetup";

/** 종이 사이 간격 (px) */
export const SHEET_GAP = 24;

/**
 * 쪽 윤곽: 본문을 종이 단위로 나눠 그린다 (한글처럼).
 * 1. 간격을 숨기고(:root.paper-measuring) 인쇄할 때 쪽이 나뉘는 자리를 잰다.
 * 2. 나뉘는 자리마다 다음 종이의 위쪽 여백 아래로 내용을 밀어 내린다 (backend.apply).
 * 3. 쪽 수만큼 흰 종이를 본문 뒤에 그린다.
 * 같은 작업 안에서 숨기고·재고·다시 보이므로 화면이 깜빡이지 않는다.
 *
 * @param {object} props
 * @param {() => Element|null} props.getContainer 종이를 그릴 요소 (본문을 감싼 용지, position: relative)
 * @param {() => Element|null} props.getRoot 본문이 흐르는 요소 (편집기 본문, iframe의 <html>)
 * @param {(root: Element) => { apply: Function, clear: Function, busy?: Function }} props.getBackend 간격을 적용하는 방법
 * @param {{ current: object|null }} [props.controlRef] run()으로 다시 나누게 한다 (글을 고친 뒤 등)
 */
const Paginator = ({ getContainer, getRoot, getBackend, pageSetup, controlRef, onPages, onLayout }) => {
  const [layout, setLayout] = useState({ container: null, pages: 1 });
  const { paperHeight, contentHeight, margin } = pageGeometry(pageSetup);
  const paperPx = paperHeight * MM_TO_PX;
  const contentPx = contentHeight * MM_TO_PX;
  const stride = paperPx + SHEET_GAP;
  const frameRef = useRef(0);
  const retryRef = useRef(0);
  const rootRef = useRef(null);
  const observerRef = useRef(null);
  const callbacks = useRef({});
  callbacks.current = { getContainer, getRoot, getBackend, onPages, onLayout };

  const run = () => {
    cancelAnimationFrame(frameRef.current);
    clearTimeout(retryRef.current);
    frameRef.current = requestAnimationFrame(() => {
      const { getContainer: container, getRoot: rootOf, getBackend: backendOf } = callbacks.current;
      const sheet = container();
      const root = rootOf();
      if (!sheet || !root || !root.isConnected) return;
      // 보이는 본문이 바뀌었으면(편집 ↔ 미리보기) 크기 지켜보기도 옮긴다
      if (rootRef.current !== root) {
        observerRef.current?.disconnect();
        observerRef.current?.observe(root);
        rootRef.current = root;
      }
      const backend = backendOf(root);
      // 한글 입력을 조합하는 중에는 화면을 건드리지 않는다
      if (backend?.busy?.()) {
        retryRef.current = setTimeout(run, 300);
        return;
      }
      const marker = root.ownerDocument.documentElement;
      const { scrollX, scrollY } = window;
      marker.classList.add("paper-measuring");
      let breaks;
      try {
        breaks = computePageBreaks(root, contentPx);
      } finally {
        marker.classList.remove("paper-measuring");
      }
      backend?.apply(planSpacers(breaks, stride), root);
      if (window.scrollY !== scrollY) window.scrollTo(scrollX, scrollY);
      const pages = breaks.length + 1;
      sheet.style.minHeight = `${pages * stride - SHEET_GAP}px`;
      setLayout((current) => (current.container === sheet && current.pages === pages ? current : { container: sheet, pages }));
      callbacks.current.onPages?.(pages);
      callbacks.current.onLayout?.();
    });
  };

  useImperativeHandle(controlRef, () => ({ run }));

  useEffect(() => {
    // 이미지가 늦게 뜨거나 창 크기가 바뀌어 높이가 달라지면 다시 나눈다. 간격을 넣어 높이가 바뀐 것은 같은 결과가 나와 멈춘다.
    observerRef.current = typeof ResizeObserver === "function" ? new ResizeObserver(run) : null;
    rootRef.current = null;
    run();
    window.addEventListener("resize", run);
    // 보기를 바꿔(편집 ↔ 미리보기) 본문 요소가 바뀌었는지 살핀다
    const timer = setInterval(() => {
      if (callbacks.current.getRoot() !== rootRef.current) run();
    }, 700);
    return () => {
      cancelAnimationFrame(frameRef.current);
      clearTimeout(retryRef.current);
      clearInterval(timer);
      observerRef.current?.disconnect();
      window.removeEventListener("resize", run);
      const currentRoot = callbacks.current.getRoot();
      if (currentRoot) callbacks.current.getBackend(currentRoot)?.clear(currentRoot);
      const sheet = callbacks.current.getContainer();
      if (sheet) sheet.style.minHeight = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stride, contentPx]);

  if (!layout.container?.isConnected) return null;
  return createPortal(
    <div className="paper-sheets" aria-hidden="true">
      {Array.from({ length: layout.pages }, (_, index) => (
        <div key={index} className="paper-sheet" style={{ top: index * stride, height: paperPx }}>
          {/* 인쇄되는 본문 영역. 떠 있는 그림(도장)을 이 안에 두는 데 쓴다 (editor/lib/floatingImages.js의 pageFitShift) */}
          <span className="paper-sheet-body" data-page-body="" style={{ top: margin.top * MM_TO_PX, height: contentPx }} />
          {layout.pages > 1 && <span className="paper-sheet-number">{index + 1}</span>}
        </div>
      ))}
    </div>,
    layout.container
  );
};

export default Paginator;
