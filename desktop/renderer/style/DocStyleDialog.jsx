import { useEffect, useMemo, useRef, useState } from "react";
import { useFontChoices } from "../../../editor/lib/useFontChoices.js";
import { fontChoiceByKey } from "../../../editor/lib/fontChoices.js";
import {
  COLOR_CHOICES,
  DEFAULT_DOC_STYLE,
  SIZE_CHOICES,
  SPACE_CHOICES,
  STYLE_TARGETS,
  WEIGHT_CHOICES,
  docStyleToCss,
  normalizeDocStyle,
} from "./docStyle";

const PREVIEW_SCOPE = ".doc-style-preview-body.doc-style-preview-body.doc-style-preview-body";

// 한 칸: "기본"(정하지 않음) + 목록
const Choice = ({ label, value, options, onChange, defaultLabel = "기본" }) => (
  <select aria-label={label} value={value ?? ""} onChange={(event) => onChange(event.target.value === "" ? null : event.target.value)}>
    <option value="">{defaultLabel}</option>
    {options.map((option) => (
      <option key={option.value} value={option.value}>
        {option.label}
      </option>
    ))}
  </select>
);

/**
 * 문서 서식 (한글의 스타일 F6처럼). 제목 1~3과 본문의 글꼴·크기·굵기·색·간격을 고른다.
 * 마크다운 원문은 바뀌지 않고, 이 컴퓨터에 파일별로 기억한다.
 * @param {object} props
 * @param {object} props.style 지금 서식
 * @param {(style: object, options: { asDefault: boolean }) => void} props.onApply
 */
const DocStyleDialog = ({ style, onApply, onClose }) => {
  const fonts = useFontChoices();
  const [draft, setDraft] = useState(() => normalizeDocStyle(style));
  const [asDefault, setAsDefault] = useState(false);
  const formRef = useRef(null);
  const previewCss = useMemo(() => docStyleToCss(draft, PREVIEW_SCOPE), [draft]);

  useEffect(() => {
    formRef.current?.querySelector("select")?.focus();
    const onKey = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const change = (target, field, value) =>
    setDraft((current) => ({ ...current, [target]: { ...current[target], [field]: value } }));

  const savedFonts = Object.values(draft).map((item) => fontChoiceByKey(item.font)).filter((item) => item && !fonts.choices.some((choice) => choice.key === item.key));
  const fontOptions = [...new Map([...fonts.choices, ...savedFonts].map((item) => [item.key, item])).values()].map((item) => ({ value: item.key, label: item.label }));
  const weightOptions = WEIGHT_CHOICES.map((item) => ({ value: item.key, label: item.label }));
  const colorOptions = COLOR_CHOICES.map((item) => ({ value: item.key, label: item.label }));
  const spaceOptions = SPACE_CHOICES.map((value) => ({ value: String(value), label: `${value}pt` }));

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <form
        ref={formRef}
        className="dialog doc-style"
        role="dialog"
        aria-modal="true"
        aria-labelledby="doc-style-title"
        onSubmit={(event) => {
          event.preventDefault();
          onApply(normalizeDocStyle(draft), { asDefault });
        }}
      >
        <h2 id="doc-style-title">문서 서식</h2>
        <button type="button" onClick={fonts.load} disabled={fonts.loading}>{fonts.loading ? "글꼴 불러오는 중…" : fonts.loaded ? "컴퓨터 글꼴 새로고침" : "컴퓨터 글꼴 불러오기…"}</button>
        {fonts.error && <p role="alert">{fonts.error}</p>}
        <div className="doc-style-table-wrap">
          <table className="doc-style-table">
            <thead>
              <tr>
                <th scope="col">
                  <span className="visually-hidden">대상</span>
                </th>
                <th scope="col">글꼴</th>
                <th scope="col">크기</th>
                <th scope="col">굵기</th>
                <th scope="col">색</th>
                <th scope="col">위 간격</th>
                <th scope="col">아래 간격</th>
              </tr>
            </thead>
            <tbody>
              {STYLE_TARGETS.map((target) => {
                const item = draft[target.key];
                const isBody = target.key === "body";
                const sizeOptions = SIZE_CHOICES.map((value) => ({ value: String(value), label: `${value}pt` }));
                return (
                  <tr key={target.key}>
                    <th scope="row">{target.label}</th>
                    <td>
                      <Choice label={`${target.label} 글꼴`} value={item.font} options={fontOptions} onChange={(value) => change(target.key, "font", value)} />
                    </td>
                    <td>
                      <Choice
                        label={`${target.label} 크기`}
                        value={item.size == null ? null : String(item.size)}
                        options={sizeOptions}
                        defaultLabel={`기본 (${target.defaultSize}pt)`}
                        onChange={(value) => change(target.key, "size", value == null ? null : Number(value))}
                      />
                    </td>
                    <td>
                      <Choice label={`${target.label} 굵기`} value={item.weight} options={weightOptions} onChange={(value) => change(target.key, "weight", value)} />
                    </td>
                    <td>
                      <Choice label={`${target.label} 색`} value={item.color} options={colorOptions} onChange={(value) => change(target.key, "color", value)} />
                    </td>
                    {isBody ? (
                      <td colSpan={2} className="doc-style-none">
                        —
                      </td>
                    ) : (
                      <>
                        <td>
                          <Choice
                            label={`${target.label} 위 간격`}
                            value={item.spaceBefore == null ? null : String(item.spaceBefore)}
                            options={spaceOptions}
                            onChange={(value) => change(target.key, "spaceBefore", value == null ? null : Number(value))}
                          />
                        </td>
                        <td>
                          <Choice
                            label={`${target.label} 아래 간격`}
                            value={item.spaceAfter == null ? null : String(item.spaceAfter)}
                            options={spaceOptions}
                            defaultLabel={`기본 (${target.defaultSpaceAfter}pt)`}
                            onChange={(value) => change(target.key, "spaceAfter", value == null ? null : Number(value))}
                          />
                        </td>
                      </>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="doc-style-preview" aria-hidden="true">
          <style>{previewCss}</style>
          <p className="doc-style-preview-label">미리보기</p>
          {/* 쪽 윤곽·PDF와 같은 본문 서식(mdRenderer paper-print)을 줄여 보인다 */}
          <div className="doc-style-preview-sheet mdRenderer paper-print">
            <div className="doc-style-preview-body wmde-markdown wmde-markdown-color">
              <h1>제목 1 문서 제목</h1>
              <p>본문 글은 이렇게 보여요. 문서 서식은 편집 화면과 PDF에 함께 쓰여요.</p>
              <h2>제목 2 큰 단원</h2>
              <p>마크다운 원문은 바뀌지 않아요.</p>
              <h3>제목 3 작은 단원</h3>
              <p>정하지 않은 칸은 원래 서식 그대로예요.</p>
            </div>
          </div>
        </div>

        <p className="page-setup-note">
          마크다운 원문은 바뀌지 않아요. 이 컴퓨터에 파일별로 기억하고, 편집 화면·쪽 윤곽·HTML·PDF 내보내기에 쓰여요.
        </p>
        <div className="dialog-actions">
          <label className="page-setup-default">
            <input type="checkbox" checked={asDefault} onChange={(event) => setAsDefault(event.target.checked)} />
            새 문서에도 이 서식 쓰기
          </label>
          <button type="button" onClick={() => setDraft(normalizeDocStyle(DEFAULT_DOC_STYLE))}>
            모두 기본으로
          </button>
          <button type="button" onClick={onClose}>
            취소
          </button>
          <button type="submit" className="is-primary">
            설정
          </button>
        </div>
      </form>
    </div>
  );
};

export default DocStyleDialog;
