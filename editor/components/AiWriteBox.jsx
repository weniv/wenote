"use client";

import { useEffect, useRef, useState } from "react";
import useSpeechInput from "../lib/useSpeechInput";
import EditorIcon from "./EditorIcon";
import styles from "./EditorOverlays.module.scss";

/**
 * AI 쓰기 상자 (슬래시 'AI 쓰기'): 부탁을 적거나 말하면 AI가 쓴 글을 먼저 보여 주고, '넣기'를 눌러야 문서에 들어간다.
 * 함께 쓰는 문서에 반쯤 쓴 글이 저장되거나 다른 사람 커서와 부딪히지 않게, 넣기 전까지는 이 화면에만 있다.
 * @param {{ onAsk: (prompt: string) => Promise<{ markdown: string, note?: string }>, onInsert: (markdown: string) => void, onClose: () => void }} props
 */
const AiWriteBox = ({ onAsk, onInsert, onClose }) => {
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const inputRef = useRef(null);
  const askedRef = useRef("");

  const ask = async (text = prompt) => {
    const value = text.trim();
    if (!value || busy) return;
    askedRef.current = value;
    setBusy(true);
    setError("");
    setResult(null);
    try {
      const answer = await onAsk(value);
      if (answer?.markdown) setResult(answer.markdown);
      else setError(answer?.note || "쓸 내용을 조금 더 알려 주세요.");
    } catch (failure) {
      setError(failure?.detail || failure?.message || "AI가 답하지 못했어요. 다시 해 주세요.");
    } finally {
      setBusy(false);
    }
  };
  const speech = useSpeechInput({
    onFinal: (text) => {
      setPrompt(text);
      ask(text);
    },
  });

  useEffect(() => {
    // 위젯이 붙은 뒤에 입력란으로 (바로 하면 편집기가 초점을 다시 가져간다)
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, []);

  const onKeyDown = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      if (result && !busy && document.activeElement !== inputRef.current) onInsert(result);
      else ask();
    }
  };

  return (
    <div className={styles.aiBox} role="dialog" aria-label="AI 쓰기" onKeyDown={onKeyDown}>
      <div className={styles.aiHead}>
        <EditorIcon name="sparkles" />
        <b>AI 쓰기</b>
        <button type="button" className={styles.aiClose} aria-label="닫기" onClick={onClose}>
          <EditorIcon name="x-mark" />
        </button>
      </div>
      <div className={styles.aiAsk}>
        <textarea
          ref={inputRef}
          className={styles.memoInput}
          rows={2}
          maxLength={2000}
          value={speech.listening ? speech.interim || prompt : prompt}
          disabled={busy}
          onChange={(event) => setPrompt(event.target.value)}
          placeholder="무엇을 쓸까요? 예: 이 회의록을 요약해 줘 / 다음 주 워크숍 안내문 초안 / 아래 내용을 표로"
          aria-label="AI에게 부탁할 내용"
        />
        {speech.supported && (
          <button
            type="button"
            className={styles.aiMic}
            data-listening={speech.listening ? "" : undefined}
            aria-label={speech.listening ? "듣기 멈추기" : "말로 부탁하기"}
            title={speech.listening ? "듣기 멈추기" : "말로 부탁하기"}
            disabled={busy}
            onClick={speech.listening ? speech.stop : speech.start}
          >
            <EditorIcon name={speech.listening ? "stop" : "microphone"} />
          </button>
        )}
      </div>
      {(speech.error || error) && (
        <p className={styles.aiError} role="alert">
          {speech.error || error}
        </p>
      )}
      {busy && (
        <p className={styles.aiStatus} role="status">
          쓰는 중…
        </p>
      )}
      {result && !busy && (
        <div className={styles.aiPreview} aria-label="AI가 쓴 글 미리보기" tabIndex={0}>
          {result}
        </div>
      )}
      <div className={styles.aiActions}>
        {result && !busy ? (
          <>
            <button type="button" className={styles.memoCancel} onClick={onClose}>
              버리기
            </button>
            <button type="button" className={styles.memoCancel} onClick={() => ask(askedRef.current || prompt)}>
              다시 쓰기
            </button>
            <button type="button" className={styles.inlineSubmit} onClick={() => onInsert(result)}>
              넣기
            </button>
          </>
        ) : (
          <>
            <button type="button" className={styles.memoCancel} onClick={onClose} disabled={busy}>
              그만두기
            </button>
            <button type="button" className={styles.inlineSubmit} onClick={() => ask()} disabled={busy || !prompt.trim()}>
              쓰기
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default AiWriteBox;
