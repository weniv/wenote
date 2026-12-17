import { useLayoutEffect, useState } from "react";

// 본문 오른쪽에 붙는 목차 상자의 자리
const WIDTH = 280;
const GAP = 24;
// 메모 여백 폭 (desktop.css의 .mdRenderer[data-memo-margin]: 간격 1.6rem + 메모 상자 22rem + 여유)
const MEMO_MARGIN = 250;

// 상자를 붙일 본문 상자: 쪽 윤곽이면 A4 용지(편집·원문·미리보기 중 보이는 것), 아니면 편집기 틀.
// 다른 보기로 바꾸면 편집 화면은 hidden으로 숨어 크기가 0이 되므로 보이는 상자를 고른다.
const PAGE_BOXES = [
  ".paper-editor .mdRenderer",
  '.paper-editor > div:has(> textarea[aria-label="마크다운 원문"])',
  ".page-paper-sheet",
  ".app-main > *",
];
const pageBox = () => {
  for (const selector of PAGE_BOXES) {
    for (const element of document.querySelectorAll(selector)) {
      if (element.getBoundingClientRect().width > 0) return element;
    }
  }
  return null;
};

/**
 * 본문 상자 오른쪽에 붙일 자리 { left, top, floating }.
 * 위 끝은 본문 상자 위 끝에서 시작하고, 내려도 툴바 바로 아래에 붙어 따라온다.
 * 옆에 자리가 없으면(창이 좁으면) 창 오른쪽 위 모서리에 떠 있다(floating). 스크롤·창 크기·보기가 바뀔 때마다 다시 잰다.
 */
export const usePanelPlace = (refreshKey) => {
  const [place, setPlace] = useState(null);
  useLayoutEffect(() => {
    let frame = 0;
    let observed = null;
    const observer = new ResizeObserver(() => measure());
    const compute = () => {
      const element = pageBox();
      // 보기를 바꿔 본문 상자가 달라지면 새 상자의 크기를 지켜본다
      if (element !== observed) {
        observer.disconnect();
        if (element) observer.observe(element);
        observed = element;
      }
      const rect = element?.getBoundingClientRect();
      // 메모 여백(MemoMargin.jsx, 종이 오른쪽 25rem)이 있으면 그 바깥에 둔다
      const memoMargin = element?.closest?.("[data-memo-margin]") || element?.querySelector?.("[data-memo-margin]") ? MEMO_MARGIN : 0;
      const toolbar = document.querySelector("[role=toolbar]")?.getBoundingClientRect();
      const ceiling = Math.max(toolbar ? toolbar.bottom : 0, 0) + 16;
      const right = rect ? rect.right + memoMargin : 0;
      const fits = Boolean(rect) && window.innerWidth - right >= WIDTH + GAP * 2;
      const left = fits ? right + GAP : window.innerWidth - WIDTH - 16;
      setPlace({ left, top: Math.max(rect && fits ? rect.top : ceiling, ceiling), floating: !fits });
    };
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(compute);
    };
    // 처음(보기가 바뀐 때)은 바로 잰다: 메모장 모드로 바뀌는 장면(App.jsx withViewTransition)이 새 자리를 찍어 가도록
    compute();
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    // 편집·원문·미리보기를 바꾸면 본문 상자가 숨거나 새로 생긴다
    const main = document.querySelector(".app-main");
    const mutations = new MutationObserver(measure);
    if (main) mutations.observe(main, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "data-memo-margin"] });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
      observer.disconnect();
      mutations.disconnect();
    };
  }, [refreshKey]);
  return place;
};
