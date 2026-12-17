import { useLayoutEffect, useRef } from "react";
import { IconOrText } from "../../editor/components/EditorIcon";
import { usePanelPlace } from "./panelPlace";

/**
 * 본문 오른쪽에 떠 있는 자리: 위에 메모장 모드 단추(아이콘), 그 아래 목차(children).
 * 본문 상자 오른쪽 위에서 시작하고, 옆에 자리가 없으면(창이 좁으면) 창 오른쪽 위에 떠 있다 (panelPlace.js).
 * 메모장 모드에서는 창 오른쪽 끝에 책갈피처럼 붙고, 그 폭(--view-dock-width)만큼 본문이 비켜서 글을 가리지 않는다.
 * 메모장 모드 단추와 목차는 보기 메뉴에서 따로 숨긴다.
 * @param {{ refreshKey: any, memoMode: boolean, showMemoButton: boolean, onToggleMemoMode: () => void, children?: any }} props
 */
const ViewDock = ({ refreshKey, memoMode, showMemoButton, onToggleMemoMode, children }) => {
  const place = usePanelPlace(refreshKey);
  const dockRef = useRef(null);
  const empty = !showMemoButton && !children;

  // 메모장 모드에서 책갈피 줄의 폭을 본문 여백으로 쓴다 (desktop.css html.is-memo-mode .app-main). 목차를 펴고 접을 때도 따라간다.
  useLayoutEffect(() => {
    const root = document.documentElement;
    const element = dockRef.current;
    const update = () => {
      const width = memoMode && element ? Math.ceil(element.getBoundingClientRect().width) : 0;
      root.style.setProperty("--view-dock-width", `${width}px`);
    };
    update();
    if (!memoMode || !element) return undefined;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => {
      observer.disconnect();
      root.style.setProperty("--view-dock-width", "0px");
    };
  }, [memoMode, empty]);

  if (empty) return null;
  // 창 오른쪽 위에 떠 있을 때는 오른쪽 끝에 붙여, 목차를 접으면 모서리 쪽으로 줄어든다
  const style = !place
    ? { visibility: "hidden" }
    : memoMode
      ? { right: 0, top: place.top }
      : place.floating
        ? { right: 16, top: place.top }
        : { left: place.left, top: place.top };
  const className = ["view-dock", memoMode ? "is-rail" : place?.floating && "is-floating"].filter(Boolean).join(" ");
  const label = memoMode ? "메모장 모드 끄기: 쪽 윤곽·서식 도구 다시 보기" : "메모장 모드: 회색 바탕·서식 도구 없이 글만";
  return (
    <div ref={dockRef} className={className} style={style}>
      {showMemoButton && (
        <button
          type="button"
          className={memoMode ? "memo-toggle is-on" : "memo-toggle"}
          onClick={onToggleMemoMode}
          aria-pressed={memoMode}
          aria-label={label}
          title={`${label} (Ctrl+Shift+H)`}
        >
          <IconOrText value={memoMode ? "hero:arrows-pointing-in" : "hero:arrows-pointing-out"} />
        </button>
      )}
      {children}
    </div>
  );
};

export default ViewDock;
