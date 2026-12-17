// 블록·표 메뉴를 화면 안, 서식 도구 줄 아래에 맞춰 띄우는 자리 계산 (BlockHandle.jsx, TableControls.jsx)
//
// 위룸·위니버시티처럼 서식 도구 줄이 본문 위에 붙어 따라오는 화면에서는, 메뉴를 위로 띄우면 윗부분(삭제·복제·옮기기)이
// 도구 줄 밑으로 들어가 눌러도 도구 줄이 눌렸다. 그래서 메뉴는 되도록 아래로 띄우고, 위로 띄울 때도 도구 줄 아래까지만 쓴다.

const EDGE = 8;

/**
 * 화면에 실제로 보이는 아래 끝 (화면 좌표). 아이폰은 글자판이 떠도 innerHeight가 줄지 않아
 * 메뉴가 글자판 뒤로 숨었다 → 보이는 영역(visualViewport) 기준으로 잰다 (10/25 휴대폰 검토)
 */
export const visibleBottom = () => {
  const viewport = typeof window !== "undefined" ? window.visualViewport : null;
  return viewport ? Math.min(window.innerHeight, viewport.offsetTop + viewport.height) : window.innerHeight;
};
// 아래 자리가 이보다 좁고 위가 더 넓을 때만 위로 띄운다 (메뉴 몇 줄은 보이게)
const PREFER_BELOW = 240;
// 자리가 아주 좁아도(크게 확대해 도구 줄이 여러 줄일 때) 메뉴 두어 줄은 보이고 안에서 스크롤한다
const MIN_HEIGHT = 64;

/** 편집기 위에 붙어 따라오는(sticky·fixed) 서식 도구 줄의 아래 끝 (없거나 붙어 있지 않으면 0) */
export const stickyTop = (surface) => {
  const container = surface?.parentElement;
  const toolbar = container?.querySelector(":scope > [role='toolbar'], :scope > * > [role='toolbar']");
  if (!toolbar) return 0;
  let stuck = false;
  for (let node = toolbar; node && node !== container; node = node.parentElement) {
    if (/sticky|fixed/.test(window.getComputedStyle(node).position)) stuck = true;
  }
  const rect = toolbar.getBoundingClientRect();
  return stuck && rect.bottom > 0 && rect.top < window.innerHeight / 2 ? rect.bottom : 0;
};

/** CSS 길이 글자("2.9rem", "29px", "1.5em")를 px로 (못 읽으면 0) */
const cssLength = (value, element) => {
  const match = /^(-?[\d.]+)(px|rem|em)?$/.exec(String(value || "").trim());
  if (!match) return 0;
  const number = Number.parseFloat(match[1]);
  if (!Number.isFinite(number)) return 0;
  if (match[2] === "rem") return number * Number.parseFloat(window.getComputedStyle(document.documentElement).fontSize || "16");
  if (match[2] === "em") return number * Number.parseFloat(window.getComputedStyle(element).fontSize || "16");
  return number;
};

/**
 * 화면 아래에 붙어 본문을 덮는 줄(위룸 상태 줄 등)의 높이. 쓰는 곳이 CSS 변수 --content-editor-sticky-bottom으로 알려 준다 (없으면 0).
 * 메뉴·커서 줄이 그 줄 밑으로 들어가 가려졌다 (10/28 화면 점검).
 */
export const stickyBottom = (surface) => {
  if (!surface) return 0;
  return Math.max(0, cssLength(window.getComputedStyle(surface).getPropertyValue("--content-editor-sticky-bottom"), surface));
};

/**
 * 커서 줄을 화면에 보이게 스크롤할 때 위·아래에 둘 여백 (ProseMirror scrollMargin·scrollThreshold, ContentEditor.jsx).
 * 기본값(5px)으로 재면 맨 아래에서 Enter를 치면 커서 줄이 화면 아래 상태 줄 밑에, 맨 위로 올라가면 서식 도구 줄 밑에 들어갔다.
 * ProseMirror는 고정값만 받으므로 같은 객체(margin)의 값을 스크롤하기 직전마다 새로 채운다.
 */
export const measureScrollMargin = (surface, margin) => {
  const top = stickyTop(surface);
  margin.top = top > 0 ? top + 16 : 16;
  margin.bottom = stickyBottom(surface) + 16;
  return margin;
};

/**
 * @param {HTMLElement} surface 메뉴가 놓이는 표면 (position: relative)
 * @param {number} anchorTop 메뉴를 붙일 자리의 위 끝 (화면 좌표)
 * @param {number} anchorBottom 메뉴를 붙일 자리의 아래 끝 (화면 좌표)
 * @param {number} naturalHeight 메뉴가 다 보일 때의 높이(최대)
 * @returns {{ above: boolean, top: number, maxHeight: number }} top은 표면 기준, above면 translateY(-100%)로 위로 올린다
 */
export const placeMenu = (surface, anchorTop, anchorBottom, naturalHeight) => {
  const surfaceTop = surface.getBoundingClientRect().top;
  const limitTop = Math.max(EDGE, stickyTop(surface) + 4);
  const below = visibleBottom() - EDGE - stickyBottom(surface) - anchorBottom;
  const above = anchorTop - limitTop;
  const placeAbove = below < Math.min(naturalHeight, PREFER_BELOW) && above > below;
  return {
    above: placeAbove,
    top: (placeAbove ? anchorTop : anchorBottom) - surfaceTop,
    maxHeight: Math.max(MIN_HEIGHT, Math.min(naturalHeight, placeAbove ? above : below)),
  };
};

/**
 * 표면 둘레에서 창을 띄울 수 있는 화면 좌표의 위·아래 끝: 위는 붙어 따라오는 서식 도구 줄 아래, 아래는 보이는 화면 끝에서
 * 아래에 붙은 줄(상태 줄)을 뺀 곳.
 */
export const visibleLimits = (surface) => ({
  limitTop: Math.max(EDGE, stickyTop(surface) + 4),
  limitBottom: visibleBottom() - EDGE - stickyBottom(surface),
});

/**
 * 글자·단추(anchorTop~anchorBottom) 옆에 띄울 창(height)을 위·아래 어디에 둘지. 아래에 다 들어가면 아래,
 * 아니면 위가 더 넓을 때 위. 화면 아래쪽에서 메모 입력창·메모 창·표 크기 창이 늘 아래로 열려 단추가 상태 줄 밑·화면 밖에
 * 들어갔다 (10/28 실사용 점검).
 * @returns {"above" | "below"}
 */
export const chooseSide = ({ anchorTop, anchorBottom, height, limitTop, limitBottom, gap = 8 }) => {
  const below = limitBottom - anchorBottom - gap;
  const above = anchorTop - gap - limitTop;
  return below < height && above > below ? "above" : "below";
};

/** 화면 좌표로 띄우는(position: fixed) 창의 위 끝: chooseSide로 고른 쪽에 두고 화면 안(limitTop~limitBottom)으로 당긴다 */
export const placeNear = ({ anchorTop, anchorBottom, height, limitTop, limitBottom, gap = 6 }) => {
  const side = chooseSide({ anchorTop, anchorBottom, height, limitTop, limitBottom, gap });
  const top = side === "below" ? anchorBottom + gap : anchorTop - gap - height;
  return Math.max(limitTop, Math.min(top, limitBottom - height));
};

/**
 * 메뉴가 열린 동안 바깥이 스크롤되면 onScroll을 부른다 (메뉴 안 스크롤은 빼고).
 * 메뉴는 본문과 함께 움직여 서식 도구 줄 밑으로 들어가므로 닫는다.
 */
export const watchOutsideScroll = (isInside, onScroll) => {
  const handler = (event) => {
    if (event.target instanceof Element && isInside(event.target)) return;
    onScroll();
  };
  document.addEventListener("scroll", handler, true);
  return () => document.removeEventListener("scroll", handler, true);
};
