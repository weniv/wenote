import { useEffect, useRef, useState } from "react";
import { IconOrText } from "../../editor/components/EditorIcon";

// 문서를 새로 불러오거나(편집기가 늦게 그림) 다른 프로그램이 고친 내용을 다시 불러와도 목차가 따라오도록 가끔 다시 읽는다
const REFRESH_MS = 1000;
const COLLAPSED_KEY = "wenote.outline.collapsed";

/**
 * 목차 (위니북스 오른쪽 목차처럼): 본문(A4 용지) 오른쪽 위에서 시작하는 흰 상자. 자리는 ViewDock이 정한다.
 * 아래로 내려도 툴바 바로 아래에 붙어 따라오고, 머리를 누르면 부드럽게 접고 편다. 머리에는 글자 없이 목록 아이콘과 접기 단추만 두고,
 * 접으면 목록 아이콘 하나만 남는다.
 * 제목을 누르면 그 제목으로 간다.
 * 본문 옆에 자리가 없으면(창이 좁으면) 창 오른쪽 위에 떠 있다. 보기 → 목차(Ctrl+Shift+O)로 아예 숨긴다.
 * 지금 읽고 있는 제목(화면 위쪽을 지난 마지막 제목)은 진하게 보인다 (getActive).
 * @param {{ getItems: () => { level: number, text: string, id: number }[], getActive?: () => number, refreshKey: any, onPick: (id: number) => void }} props
 */
const OutlinePanel = ({ getItems, getActive, refreshKey, onPick }) => {
  // 지금 읽고 있는 제목: 굴릴 때마다(한 프레임에 한 번) 다시 잰다
  const [active, setActive] = useState(-1);
  const getActiveRef = useRef(getActive);
  getActiveRef.current = getActive;
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => setActive(getActiveRef.current?.() ?? -1));
    };
    measure();
    window.addEventListener("scroll", measure, true);
    window.addEventListener("resize", measure);
    const timer = setInterval(measure, REFRESH_MS);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", measure, true);
      window.removeEventListener("resize", measure);
      clearInterval(timer);
    };
  }, []);
  const [items, setItems] = useState([]);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return window.localStorage.getItem(COLLAPSED_KEY) === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    let last = "";
    const update = () => {
      const next = getItems() || [];
      const signature = JSON.stringify(next);
      if (signature === last) return;
      last = signature;
      setItems(next);
    };
    update();
    const timer = setInterval(update, REFRESH_MS);
    return () => clearInterval(timer);
  }, [getItems, refreshKey]);

  const toggle = () => {
    setCollapsed((value) => {
      try {
        window.localStorage.setItem(COLLAPSED_KEY, value ? "0" : "1");
      } catch {
        // 저장하지 못해도 이번 창에서는 바꾼다
      }
      return !value;
    });
  };

  const minLevel = items.length ? Math.min(...items.map((item) => item.level)) : 1;
  return (
    <nav className={["outline", collapsed && "is-collapsed"].filter(Boolean).join(" ")} aria-label="목차">
      <button
        type="button"
        className="outline-head"
        onClick={toggle}
        aria-expanded={!collapsed}
        aria-label={collapsed ? "목차 펴기" : "목차 접기"}
        title={collapsed ? "목차 펴기" : "목차 접기"}
      >
        <span className="outline-icon" aria-hidden="true">
          <IconOrText value="hero:list-bullet" />
        </span>
        <span className="outline-toggle" aria-hidden="true">
          <IconOrText value="hero:chevron-up" />
        </span>
      </button>
      {/* 접고 펼 때 높이가 부드럽게 바뀌도록 늘 그려 두고 줄인다 (inert: 접혀 있으면 눌리지 않게) */}
      <div className="outline-body" inert={collapsed}>
        <div className="outline-body-inner">
          {items.length ? (
          <ol className="outline-list">
            {items.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={`outline-item level-${item.level - minLevel}${item.id === active ? " is-active" : ""}`}
                  aria-current={item.id === active ? "location" : undefined}
                  style={{ "--outline-depth": item.level - minLevel }}
                  title={item.text}
                  onClick={() => onPick(item.id)}
                >
                  {item.text || "(빈 제목)"}
                </button>
              </li>
            ))}
          </ol>
          ) : (
            <p className="outline-empty">제목을 넣으면 여기에 목차가 생겨요.</p>
          )}
        </div>
      </div>
    </nav>
  );
};

export default OutlinePanel;
