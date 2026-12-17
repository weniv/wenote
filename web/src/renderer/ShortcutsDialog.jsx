// 웹판 단축키 목록 (desktop/renderer/ShortcutsDialog.jsx 대신 vite.web.config.js가 바꿔 끼운다).
// 브라우저가 먼저 가져가는 키(Ctrl+N·Ctrl+W·Ctrl+Tab)는 Alt 조합으로 바꿨다.
import { useEffect, useRef } from "react";

const isMac = /Mac/i.test(navigator.platform || navigator.userAgent || "");
// Mac은 Ctrl 대신 Cmd, Alt 대신 Option
const key = (combo) => (isMac ? combo.replace(/Ctrl/g, "Cmd").replace(/Alt/g, "Option") : combo);

const GROUPS = [
  {
    title: "파일",
    items: [
      ["새 탭", "Alt+N"],
      ["열기", "Ctrl+O"],
      ["빠르게 열기 (작업 폴더의 문서 이름으로)", "파일 → 빠르게 열기"],
      ["저장", "Ctrl+S"],
      ["다른 이름으로 저장", "Ctrl+Shift+S"],
      ["PDF로 내보내기 (인쇄)", "Ctrl+P"],
      ["편집 용지", "F7"],
      ["문서 서식 (제목·본문 글꼴)", "F6"],
      ["탭 닫기", "Alt+W"],
      ["다음 탭 · 이전 탭", "Alt+PageDown · Alt+PageUp"],
    ],
  },
  {
    title: "편집",
    items: [
      ["실행 취소", "Ctrl+Z"],
      ["다시 실행", isMac ? "Ctrl+Shift+Z" : "Ctrl+Y"],
      ["찾기", "Ctrl+F"],
      ["바꾸기", isMac ? "Ctrl+Alt+F" : "Ctrl+H"],
      ["블록 넣기 메뉴", "빈 줄에서 /"],
      ["블록 옮기기 (하위·병렬·바깥)", "⋮⋮ 끌기 · 좌우로 깊이"],
      ["블록 위·아래로 옮기기", "Ctrl+Shift+↑ · Ctrl+Shift+↓"],
      ["블록 복제", "Ctrl+D"],
      ["서식 없이 붙여넣기", "Ctrl+Shift+V"],
      ["코드 블록 안 모두 선택", "Ctrl+A (한 번 더: 문서 전체)"],
      ["하위 문서 만들기", "/하위"],
      ["목차 넣기 (제목 링크 목록)", "/목차"],
      ["문서 안 제목으로 가기", "#제목 링크를 Ctrl+클릭"],
      ["링크 열기", "Ctrl+클릭 (문서 링크 블록은 클릭)"],
      ["도장·서명 넣기", "/도장"],
      ["그림 속성 (배치·크기·위치)", "그림 두 번 클릭"],
      ["떠 있는 그림 옮기기", "끌기 · 방향키 1mm · Shift+방향키 5mm"],
      ["글 뒤에 깐 그림 고르기", "Alt+클릭"],
      ["같은 문단에서 줄 바꾸기", "Shift+Enter"],
      ["목록 들여쓰기·내어쓰기", "Tab · Shift+Tab"],
      ["코드 블록 언어 정하기", "```js 를 치고 Enter"],
      ["편집기에서 키보드로 나가기", "Esc 다음 Tab"],
    ],
  },
  {
    title: "서식",
    items: [
      ["굵게", "Ctrl+B"],
      ["기울임", "Ctrl+I"],
      ["인라인 코드", "Ctrl+E"],
      ["링크 (고른 글자에)", "Ctrl+K"],
      ["취소선", "Ctrl+Shift+X"],
      ["다른 노트 링크 넣기", "[[ · /페이지 링크"],
      ["제목 1·2·3", "Ctrl+Alt+1 · 2 · 3"],
      ["코드 블록", "Ctrl+Alt+C"],
      ["인용", "Ctrl+Shift+B"],
      ["글머리 목록", "Ctrl+Shift+8"],
      ["번호 목록", "Ctrl+Shift+7"],
      ["체크 목록", "Ctrl+Shift+9"],
    ],
  },
  {
    title: "원문 보기",
    items: [
      ["줄 들여쓰기·내어쓰기 (고른 줄마다)", "Tab · Shift+Tab"],
      ["목록·할 일·인용 잇기 (빈 항목에서 끝내기)", "Enter"],
      ["굵게 · 기울임 · 링크로 감싸기", "Ctrl+B · Ctrl+I · Ctrl+K"],
      ["줄 위·아래로 옮기기", "Alt+↑ · Alt+↓"],
    ],
  },
  {
    title: "보기",
    items: [
      ["편집", "Ctrl+1"],
      ["원문 (마크다운·HTML)", "Ctrl+2"],
      ["미리보기", "Ctrl+3"],
      ["목차 보기·숨기기", "Ctrl+Shift+O"],
      ["사이드바(폴더) 보기·숨기기", "Ctrl+\\"],
      ["사이드바: 다니기 · 펴기·접기", "↑ ↓ · → ←"],
      ["사이드바: 이름 바꾸기 · 지우기", "F2 · Delete"],
      ["메모장 모드 (회색 바탕·서식 도구 없이 글만)", "Ctrl+Shift+H"],
      ["확대 · 축소 (브라우저)", "Ctrl+= · Ctrl+- · Ctrl+휠"],
      ["기본 크기 (브라우저)", "Ctrl+0"],
    ],
  },
];

/** 도움말 → 단축키 (Ctrl+/) */
const ShortcutsDialog = ({ onClose }) => {
  const closeRef = useRef(null);

  useEffect(() => {
    closeRef.current?.focus();
    const onKeyDown = (event) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="dialog shortcuts" role="dialog" aria-modal="true" aria-labelledby="shortcuts-title">
        <h2 id="shortcuts-title">단축키</h2>
        <div className="shortcuts-groups">
          {GROUPS.map((group) => (
            <section key={group.title} className="shortcuts-group">
              <h3>{group.title}</h3>
              <dl>
                {group.items.map(([label, combo]) => (
                  <div key={label} className="shortcuts-row">
                    <dt>{label}</dt>
                    <dd>
                      <kbd>{key(combo)}</kbd>
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <div className="dialog-actions">
          <button ref={closeRef} type="button" className="is-primary" onClick={onClose}>
            닫기
          </button>
        </div>
      </div>
    </div>
  );
};

export default ShortcutsDialog;
