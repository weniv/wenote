// 창 왼쪽 사이드바(작업 폴더의 문서 목록)와 탭 줄·문서 화면의 자리
// 사이드바는 창 맨 위부터 아래까지 쓰고, 탭 줄과 문서 화면은 그 오른쪽에 둔다. 그래서 종이는 남은 자리의 가운데에 온다.
// 창이 좁아 문서 화면 자리가 모자라면 사이드바를 옆에 붙이지 않고, 열 때만 문서 위에 떠서 연다.
// 열고 닫을 때는 왼쪽에서 밀려 나오고 들어간다 (reveal: 보이는 몫 0~1).

const SIDEBAR_MIN = 180;
const SIDEBAR_MAX = 480;
const SIDEBAR_DEFAULT = 260;
// 사이드바를 옆에 붙여도 문서 화면에 이만큼은 남아야 한다
const MIN_DOCUMENT_WIDTH = 560;
// 떠서 열 때 오른쪽에 남겨 두는 틈 (닫을 곳이 보이게)
const OVERLAY_GAP = 48;

/** 사이드바 폭을 쓸 수 있는 범위로 맞춘다 (잘못된 값이면 기본 폭) */
const clampSidebarWidth = (width) =>
  Number.isFinite(width) ? Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, width))) : SIDEBAR_DEFAULT;

/** 이 창 폭에서는 사이드바를 옆에 붙이지 못한다 (열면 문서 위에 뜬다) */
const isNarrowWindow = (windowWidth, sidebarWidth) => windowWidth - clampSidebarWidth(sidebarWidth) < MIN_DOCUMENT_WIDTH;

/**
 * 사이드바를 어떻게 보일지: "docked"(옆에 붙임), "overlay"(문서 위에 뜸), null(숨김).
 * @param {{ width: number, sidebarWidth: number, open: boolean, overlayOpen: boolean }} options
 *   open: 넓은 창에서 붙여 보이기 (설정), overlayOpen: 좁은 창에서 띄워 보이기 (그 창만)
 */
const sidebarMode = ({ width, sidebarWidth, open, overlayOpen }) => {
  if (!isNarrowWindow(width, sidebarWidth)) return open ? "docked" : null;
  return overlayOpen ? "overlay" : null;
};

/**
 * 창 안의 자리.
 * @param {{ width: number, height: number, tabBarHeight: number, sidebarWidth: number, mode: "docked"|"overlay"|null, reveal?: number }} options
 *   reveal: 사이드바가 보이는 몫 (밀려 나오는 중이면 0과 1 사이, 기본 1)
 * @returns {{ sidebar: { x: number, y: number, width: number, height: number } | null,
 *   documents: { x: number, y: number, width: number, height: number }, inset: number, overlay: boolean }}
 *   sidebar가 null이면 숨긴다. inset은 탭 줄 왼쪽을 비울 폭(사이드바가 그 위를 덮는다).
 */
const sidebarLayout = ({ width, height, tabBarHeight, sidebarWidth, mode, reveal = 1 }) => {
  const shown = Math.min(1, Math.max(0, reveal));
  const bodyHeight = Math.max(0, height - tabBarHeight);
  const full = { x: 0, y: tabBarHeight, width, height: bodyHeight };
  if (!mode || shown === 0) return { sidebar: null, documents: full, inset: 0, overlay: false };
  if (mode === "docked") {
    const side = clampSidebarWidth(sidebarWidth);
    const visible = Math.round(side * shown);
    return {
      sidebar: { x: visible - side, y: 0, width: side, height },
      documents: { x: visible, y: tabBarHeight, width: width - visible, height: bodyHeight },
      inset: visible,
      overlay: false,
    };
  }
  const side = Math.max(0, Math.min(clampSidebarWidth(sidebarWidth), width - OVERLAY_GAP));
  return { sidebar: { x: Math.round(side * shown) - side, y: 0, width: side, height }, documents: full, inset: 0, overlay: true };
};

module.exports = { MIN_DOCUMENT_WIDTH, SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN, clampSidebarWidth, isNarrowWindow, sidebarLayout, sidebarMode };
