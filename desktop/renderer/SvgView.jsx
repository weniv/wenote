import { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { clearLocalDraft, readLocalDraft, writeLocalDraft } from "../../editor/lib/localDrafts";
import { svgDataUrl, svgExportHtml, svgProblem } from "./svg/svgDocument";
import { notify } from "./toast";

const MODES = [
  { value: "edit", label: "원문과 그림" },
  { value: "source", label: "SVG 원문" },
  { value: "preview", label: "그림만" },
];
// 메뉴의 보기 명령(편집·원문·미리보기)을 이 화면의 보기로
const MENU_MODES = { wysiwyg: "edit", markdown: "source", preview: "preview" };
// 치기를 이만큼 멈추면 그림을 다시 그린다
const PREVIEW_DELAY_MS = 200;

/**
 * SVG 그림 문서 화면. 원문을 고치면 옆에 그림이 바로 보인다.
 * 그림은 <img>로 그려 SVG 속 스크립트를 실행하지 않고 바깥 주소도 읽지 않는다 (svg/svgDocument.js).
 * 저장은 원문 그대로다. 고치지 않은 곳은 한 글자도 바뀌지 않는다.
 *
 * @param {object} props
 * @param {{ content: string, loadKey: number, title: string }} props.doc
 */
const SvgView = ({ doc, draftKey, viewRef, onDirtyChange, onStats, onPages }) => {
  const [mode, setMode] = useState("edit");
  const [text, setText] = useState(doc.content);
  const [preview, setPreview] = useState(doc.content);
  const [recovery, setRecovery] = useState(null);
  const [broken, setBroken] = useState(false);
  const sourceRef = useRef(doc.content);
  const savedRef = useRef(doc.content);
  const textareaRef = useRef(null);
  const draftTimerRef = useRef(null);
  const draftKeyRef = useRef(draftKey);
  draftKeyRef.current = draftKey;

  const storeDraft = useCallback(() => {
    clearTimeout(draftTimerRef.current);
    draftTimerRef.current = null;
    const key = draftKeyRef.current;
    if (!key) return;
    if (sourceRef.current === savedRef.current) clearLocalDraft(key);
    else writeLocalDraft(key, sourceRef.current, savedRef.current);
  }, []);

  const changeSource = useCallback(
    (next) => {
      sourceRef.current = next;
      setText(next);
      onDirtyChange(next !== savedRef.current);
      onStats(next.length);
      clearTimeout(draftTimerRef.current);
      draftTimerRef.current = setTimeout(storeDraft, 1000);
    },
    [onDirtyChange, onStats, storeDraft]
  );

  // 그림은 치기를 잠깐 멈춘 뒤에 다시 그린다 (긴 그림을 글자마다 다시 읽지 않게)
  useEffect(() => {
    const timer = setTimeout(() => setPreview(text), PREVIEW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [text]);
  useEffect(() => setBroken(false), [preview]);

  // 다른 파일을 불러왔다
  useEffect(() => {
    sourceRef.current = doc.content;
    savedRef.current = doc.content;
    setText(doc.content);
    setPreview(doc.content);
    setMode("edit");
    onDirtyChange(false);
    onStats(doc.content.length);
    onPages?.(1);
    const draft = readLocalDraft(draftKeyRef.current);
    if (draft && draft.markdown !== doc.content) setRecovery(draft);
    else {
      if (draft) clearLocalDraft(draftKeyRef.current);
      setRecovery(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.loadKey]);

  // 창을 닫을 때 기다리던 보관을 바로 한다
  useEffect(() => {
    const flush = () => draftTimerRef.current && storeDraft();
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, [storeDraft]);

  const changeMode = (next) => {
    if (!MODES.some((item) => item.value === next)) return;
    setMode(next);
    if (next !== "preview") requestAnimationFrame(() => textareaRef.current?.focus());
  };

  useImperativeHandle(viewRef, () => ({
    prepareSave: () => ({ content: sourceRef.current, snapshot: sourceRef.current }),
    markSaved: (snapshot) => {
      savedRef.current = snapshot;
      onDirtyChange(sourceRef.current !== snapshot);
      if (sourceRef.current === snapshot) {
        clearTimeout(draftTimerRef.current);
        clearLocalDraft(draftKeyRef.current);
      }
    },
    checkDirty: () => sourceRef.current !== savedRef.current,
    hasRecovery: () => recovery !== null,
    setMode: (menuMode) => MENU_MODES[menuMode] && changeMode(MENU_MODES[menuMode]),
    getOutline: () => [],
    goToHeading: () => {},
    // 원문에서 찾을 말(없으면 고른 글자)의 다음 자리를 고른다
    openFind: (_replace, seedText) => {
      if (mode === "preview") changeMode("edit");
      const area = textareaRef.current;
      const seed = (seedText || area?.value.slice(area.selectionStart, area.selectionEnd) || "").split("\n")[0];
      if (!area || !seed) {
        notify("SVG 원문에서 찾을 글자를 고른 뒤 Ctrl+F를 누르면 다음 자리로 가요.");
        return;
      }
      const from = area.value.indexOf(seed, area.selectionEnd);
      const at = from >= 0 ? from : area.value.indexOf(seed);
      if (at < 0) {
        notify(`'${seed}'을(를) 찾지 못했어요.`);
        return;
      }
      requestAnimationFrame(() => {
        area.focus();
        area.setSelectionRange(at, at + seed.length);
      });
    },
    exportHtml: async () => svgExportHtml(sourceRef.current, doc.title),
    applyPageSetup: () => {},
  }));

  const restoreDraft = () => {
    const { markdown } = recovery;
    setRecovery(null);
    changeSource(markdown);
    setPreview(markdown);
  };

  // 탭 키는 칸을 옮기지 않고 들여쓰기(빈칸 두 개)를 넣는다
  const onKeyDown = (event) => {
    if (event.key !== "Tab" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
    event.preventDefault();
    document.execCommand("insertText", false, "  ");
  };

  const problem = broken ? svgProblem(preview) || "그림을 그리지 못했어요. 원문을 확인해 주세요." : null;

  return (
    <div className="page-view svg-view">
      <div className="page-modes" role="tablist" aria-label="보기 방식">
        {MODES.map((item) => (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={mode === item.value}
            className={mode === item.value ? "page-mode is-active" : "page-mode"}
            onClick={() => changeMode(item.value)}
          >
            {item.label}
          </button>
        ))}
        <span className="page-hint">SVG 그림 · 원문을 고치면 그림이 바로 바뀌어요 · 스크립트는 실행하지 않아요</span>
      </div>

      {recovery && (
        <div className="dialog-backdrop">
          <div className="dialog recovery-dialog" role="alertdialog" aria-modal="true" aria-labelledby="svg-recovery-title" aria-describedby="svg-recovery-text">
            <h2 id="svg-recovery-title">저장하지 않은 글이 있어요</h2>
            <p id="svg-recovery-text">
              이 컴퓨터에 {new Date(recovery.savedAt).toLocaleString("ko-KR")}에 보관한 글이 남아 있어요. 불러올까요?
            </p>
            <div className="dialog-actions">
              <button
                type="button"
                onClick={() => {
                  clearLocalDraft(draftKeyRef.current);
                  setRecovery(null);
                }}
              >
                버리기
              </button>
              <button type="button" className="is-primary" onClick={restoreDraft} autoFocus>
                불러오기
              </button>
            </div>
          </div>
        </div>
      )}

      <div className={`svg-body is-${mode}`}>
        {mode !== "preview" && (
          <textarea
            ref={textareaRef}
            className="page-source"
            value={text}
            spellCheck={false}
            aria-label="SVG 원문"
            onKeyDown={onKeyDown}
            onChange={(event) => changeSource(event.target.value)}
          />
        )}
        {mode !== "source" && (
          <div className="svg-preview" aria-label="SVG 그림 미리보기">
            {problem ? (
              <p className="svg-problem" role="status">
                {problem}
              </p>
            ) : (
              <img src={svgDataUrl(preview)} alt={doc.title} onError={() => setBroken(true)} />
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default SvgView;
