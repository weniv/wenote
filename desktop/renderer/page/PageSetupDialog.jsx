import { useEffect, useRef, useState } from "react";
import { normalizePageSetup, PAPER_SIZES, pageGeometry, validatePageSetup } from "./pageSetup";

const SIDES = [
  { key: "top", label: "위쪽" },
  { key: "bottom", label: "아래쪽" },
  { key: "left", label: "왼쪽" },
  { key: "right", label: "오른쪽" },
];
const ORIENTATIONS = [
  { value: "portrait", label: "세로" },
  { value: "landscape", label: "가로" },
];

/**
 * 편집 용지 (한글의 F7). 용지 종류·방향·여백을 고른다.
 * @param {object} props
 * @param {object} props.setup 지금 설정
 * @param {"markdown"|"html"} props.kind 문서 종류 (설정을 어디에 기억하는지 안내한다)
 * @param {(setup: object, options: { asDefault: boolean }) => void} props.onApply
 */
const PageSetupDialog = ({ setup, kind, onApply, onClose }) => {
  const [draft, setDraft] = useState(() => normalizePageSetup(setup));
  const [asDefault, setAsDefault] = useState(false);
  const formRef = useRef(null);
  const error = validatePageSetup(draft);
  const geometry = pageGeometry(draft);

  useEffect(() => {
    formRef.current?.querySelector("select")?.focus();
    const onKey = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const changePaper = (key) => {
    const paper = PAPER_SIZES.find((item) => item.key === key);
    setDraft((current) => ({ ...current, paper: key, ...(paper ? { width: paper.width, height: paper.height } : {}) }));
  };
  const changeMargin = (side, value) => setDraft((current) => ({ ...current, margin: { ...current.margin, [side]: Number(value) } }));
  const changeSize = (side, value) => setDraft((current) => ({ ...current, [side]: Number(value) }));

  // 미리보기 그림: 긴 변을 120px로
  const scale = 120 / Math.max(geometry.paperWidth, geometry.paperHeight);

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <form
        ref={formRef}
        className="dialog page-setup"
        role="dialog"
        aria-modal="true"
        aria-labelledby="page-setup-title"
        onSubmit={(event) => {
          event.preventDefault();
          if (!error) onApply(normalizePageSetup(draft), { asDefault });
        }}
      >
        <h2 id="page-setup-title">편집 용지</h2>
        <div className="page-setup-body">
          <div className="page-setup-fields">
            <fieldset>
              <legend>용지 종류</legend>
              <select value={draft.paper} onChange={(event) => changePaper(event.target.value)} aria-label="용지 종류">
                {PAPER_SIZES.map((paper) => (
                  <option key={paper.key} value={paper.key}>
                    {paper.label} ({paper.width} × {paper.height}mm)
                  </option>
                ))}
                <option value="custom">사용자 정의</option>
              </select>
              <div className="page-setup-row">
                {[
                  { key: "width", label: "폭" },
                  { key: "height", label: "길이" },
                ].map((item) => (
                  <label key={item.key}>
                    {item.label}
                    <input
                      type="number"
                      min="50"
                      max="2000"
                      step="0.1"
                      value={draft[item.key]}
                      disabled={draft.paper !== "custom"}
                      onChange={(event) => changeSize(item.key, event.target.value)}
                    />
                    mm
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>용지 방향</legend>
              <div className="page-setup-row">
                {ORIENTATIONS.map((item) => (
                  <label key={item.value}>
                    <input
                      type="radio"
                      name="orientation"
                      checked={draft.orientation === item.value}
                      onChange={() => setDraft({ ...draft, orientation: item.value })}
                    />
                    {item.label}
                  </label>
                ))}
              </div>
            </fieldset>
            <fieldset>
              <legend>용지 여백</legend>
              <div className="page-setup-margins">
                {SIDES.map((side) => (
                  <label key={side.key}>
                    {side.label}
                    <input
                      type="number"
                      min="0"
                      max="200"
                      step="0.5"
                      value={draft.margin[side.key]}
                      onChange={(event) => changeMargin(side.key, event.target.value)}
                    />
                    mm
                  </label>
                ))}
              </div>
            </fieldset>
          </div>
          <div className="page-setup-preview" aria-hidden="true">
            <div className="page-setup-paper" style={{ width: geometry.paperWidth * scale, height: geometry.paperHeight * scale }}>
              <div
                className="page-setup-content"
                style={{
                  top: draft.margin.top * scale,
                  right: draft.margin.right * scale,
                  bottom: draft.margin.bottom * scale,
                  left: draft.margin.left * scale,
                }}
              />
            </div>
            <p>
              본문 {Math.round(geometry.contentWidth)} × {Math.round(geometry.contentHeight)}mm
            </p>
          </div>
        </div>
        <p className="page-setup-note">
          {kind === "html"
            ? "HTML 문서에는 인쇄 서식(@page)으로 적어요. 저장하면 문서에 남고, PDF와 브라우저 인쇄에도 쓰여요."
            : "마크다운 문서는 이 컴퓨터에 파일별로 기억해요. 쪽 윤곽과 PDF 내보내기에 쓰여요."}
        </p>
        {error && <p className="page-setup-error">{error}</p>}
        <div className="dialog-actions">
          <label className="page-setup-default">
            <input type="checkbox" checked={asDefault} onChange={(event) => setAsDefault(event.target.checked)} />새 문서에도 이 설정
            쓰기
          </label>
          <button type="button" onClick={onClose}>
            취소
          </button>
          <button type="submit" className="is-primary" disabled={!!error}>
            설정
          </button>
        </div>
      </form>
    </div>
  );
};

export default PageSetupDialog;
