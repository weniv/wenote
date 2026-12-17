"use client";

import { useEffect, useRef, useState } from "react";
import classNames from "classnames";
import EditorIcon from "./EditorIcon";
import styles from "./EditorOverlays.module.scss";

/**
 * 찾기·바꾸기 막대 (Ctrl+F, Ctrl+H). 편집 화면(편집기)과 마크다운 원문 화면(입력란)이 같은 막대를 쓴다.
 * Enter 다음, Shift+Enter 이전, Esc 닫기. 바꿀 말 칸에서 Enter는 지금 것을 바꾸고 다음으로 간다.
 * 찾는 곳이 정규식을 지원하면(backend.supportsRegex) ".*" 단추로 정규식 찾기를 켠다. 바꿀 말에 $1·$&를 쓸 수 있다.
 * 단어 단위를 지원하면(backend.supportsWholeWord) "단어" 단추로 앞뒤가 단어 경계인 것만 찾는다 ("코드"는 "코드를"에 맞지 않는다).
 *
 * @param {object} props
 * @param {{ replace: boolean, seed: string, key: number }} props.request 연 방법 (바꾸기까지 열지, 처음 찾을 말)
 * @param {{ setQuery: Function, next: Function, previous: Function, replace: Function, replaceAll: Function, clear: Function }} props.backend
 * @param {() => void} props.onClose 닫고 편집 화면으로 돌아간다
 * @param {string} [props.className]
 * @param {any} [props.refreshKey] 바뀌면 같은 말로 다시 찾는다 (찾는 곳의 내용을 새로 그렸을 때)
 * @param {{ count: number, index: number }} [props.liveStatus] 찾는 곳이 스스로 알려 주는 지금 개수·위치 (글을 고치면 바뀐다)
 * @param {(action: "undo"|"redo") => void} [props.onHistory] 막대 안에서 Ctrl+Z·Ctrl+Y를 누르면 문서를 되돌린다 (바꾸기를 되돌리게)
 */
const FindBar = ({ request, backend, onClose, className, refreshKey, liveStatus, onHistory }) => {
  const [query, setQuery] = useState(request.seed || "");
  const [replacement, setReplacement] = useState("");
  const [showReplace, setShowReplace] = useState(request.replace);
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [regex, setRegex] = useState(false);
  const useRegex = regex && Boolean(backend.supportsRegex);
  const [wholeWord, setWholeWord] = useState(false);
  const useWholeWord = wholeWord && Boolean(backend.supportsWholeWord);
  const [status, setStatus] = useState({ count: 0, index: -1 });
  const [message, setMessage] = useState("");
  const findRef = useRef(null);
  const replaceRef = useRef(null);

  // 다시 열면(Ctrl+F를 또 누르면) 고른 글자로 찾고 입력란을 고른다
  useEffect(() => {
    if (request.seed) setQuery(request.seed);
    setShowReplace((current) => current || request.replace);
    // 바꾸기로 열었고 찾을 말이 이미 있으면 바꿀 말 칸으로 간다 (바꿀 말 칸은 이 다음 그리기에 생긴다)
    const frame = requestAnimationFrame(() => {
      const input = (request.replace && request.seed ? replaceRef.current : null) || findRef.current;
      input?.focus();
      input?.select();
    });
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request.key]);

  useEffect(() => {
    setStatus(backend.setQuery(query, { caseSensitive, regex: useRegex, wholeWord: useWholeWord }));
    setMessage("");
  }, [backend, query, caseSensitive, useRegex, useWholeWord, refreshKey]);

  // 닫히면 칠한 자리를 지운다
  useEffect(() => () => backend.clear(), [backend]);

  // 바꾸기가 문서(HTML 편집 화면 등)로 포커스를 가져가도 입력란으로 돌아온다
  const run = (action, input = findRef) => {
    setStatus(action());
    setMessage("");
    input.current?.focus();
  };

  const replaceAll = () => {
    const count = backend.replaceAll(replacement);
    setStatus(backend.setQuery(query, { caseSensitive, regex: useRegex, wholeWord: useWholeWord }));
    setMessage(count ? `${count}개를 바꿨어요` : "");
    replaceRef.current?.focus();
  };

  // 막대 안의 Ctrl+Z·Ctrl+Y(Mac Cmd+Z·Cmd+Shift+Z)는 입력란이 아니라 문서를 되돌린다
  const handleHistoryKey = (event) => {
    if (!onHistory || !(event.ctrlKey || event.metaKey) || event.altKey) return false;
    const key = event.key.toLowerCase();
    const action = key === "z" ? (event.shiftKey ? "redo" : "undo") : key === "y" && !event.shiftKey ? "redo" : null;
    if (!action) return false;
    event.preventDefault();
    onHistory(action);
    setStatus(backend.refresh ? backend.refresh() : backend.setQuery(query, { caseSensitive, regex: useRegex, wholeWord: useWholeWord }));
    setMessage("");
    return true;
  };

  const onFindKeyDown = (event) => {
    if (event.nativeEvent.isComposing || handleHistoryKey(event)) return;
    if (event.key === "Enter") {
      event.preventDefault();
      run(event.shiftKey ? backend.previous : backend.next);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  const onReplaceKeyDown = (event) => {
    if (event.nativeEvent.isComposing || handleHistoryKey(event)) return;
    if (event.key === "Enter") {
      event.preventDefault();
      if (event.ctrlKey || event.metaKey) replaceAll();
      else run(() => backend.replace(replacement), replaceRef);
    } else if (event.key === "Escape") {
      event.preventDefault();
      onClose();
    }
  };

  const hasQuery = query.length > 0;
  const shown = hasQuery && liveStatus ? liveStatus : status;
  // 원문 블록 안에서 찾은 것은 블록만 테두리로 보이므로 어디인지 함께 알린다
  const countText = !hasQuery
    ? ""
    : status.invalid
      ? "식이 잘못됐어요"
      : shown.count
        ? `${shown.index + 1}/${shown.count}${shown.inRaw ? " · 원문 블록 안" : ""}`
        : "없음";

  return (
    <div
      className={classNames(styles.popover, styles.findBar, className)}
      role="search"
      aria-label="찾기와 바꾸기"
      // 막대를 눌러도 편집기 선택이 바뀌지 않게 한다 (입력란은 그대로 누를 수 있다)
      onMouseDown={(event) => {
        if (event.target.tagName !== "INPUT") event.preventDefault();
      }}
    >
      <div className={styles.findRow}>
        <button
          type="button"
          className={styles.findIconButton}
          title={showReplace ? "바꾸기 닫기" : "바꾸기 열기 (Ctrl+H)"}
          aria-expanded={showReplace}
          onClick={() => setShowReplace((value) => !value)}
        >
          <EditorIcon name={showReplace ? "chevron-down" : "chevron-right"} />
        </button>
        <input
          ref={findRef}
          className={styles.findInput}
          value={query}
          placeholder="찾기"
          aria-label="찾을 말"
          spellCheck={false}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={onFindKeyDown}
        />
        <span className={classNames(styles.findCount, { [styles.findNone]: hasQuery && !shown.count })} aria-live="polite">
          {message || countText}
        </span>
        <button
          type="button"
          className={classNames(styles.findIconButton, styles.findCase, { [styles.findToggleOn]: caseSensitive })}
          title="대소문자 구분"
          aria-pressed={caseSensitive}
          onClick={() => setCaseSensitive((value) => !value)}
        >
          Aa
        </button>
        {backend.supportsWholeWord && (
          <button
            type="button"
            className={classNames(styles.findIconButton, styles.findCase, { [styles.findToggleOn]: wholeWord })}
            title="단어 단위 (앞뒤가 띄어쓰기·문장 부호일 때만)"
            aria-label="단어 단위"
            aria-pressed={wholeWord}
            onClick={() => setWholeWord((value) => !value)}
          >
            단어
          </button>
        )}
        {backend.supportsRegex && (
          <button
            type="button"
            className={classNames(styles.findIconButton, styles.findCase, { [styles.findToggleOn]: regex })}
            title="정규식 (바꿀 말에 $1 등)"
            aria-label="정규식"
            aria-pressed={regex}
            onClick={() => setRegex((value) => !value)}
          >
            .*
          </button>
        )}
        <button
          type="button"
          className={styles.findIconButton}
          title="이전 (Shift+Enter)"
          disabled={!shown.count}
          onClick={() => run(backend.previous)}
        >
          <EditorIcon name="chevron-up" />
        </button>
        <button type="button" className={styles.findIconButton} title="다음 (Enter)" disabled={!shown.count} onClick={() => run(backend.next)}>
          <EditorIcon name="chevron-down" />
        </button>
        <button type="button" className={styles.findIconButton} title="닫기 (Esc)" onClick={onClose}>
          <EditorIcon name="x-mark" />
        </button>
      </div>
      {showReplace && (
        <div className={styles.findRow}>
          <span className={styles.findSpacer} />
          <input
            ref={replaceRef}
            className={styles.findInput}
            value={replacement}
            placeholder="바꿀 말"
            aria-label="바꿀 말"
            spellCheck={false}
            onChange={(event) => setReplacement(event.target.value)}
            onKeyDown={onReplaceKeyDown}
          />
          <button
            type="button"
            className={styles.findTextButton}
            title="지금 것을 바꾸고 다음으로 (Enter)"
            disabled={!shown.count}
            onClick={() => run(() => backend.replace(replacement), replaceRef)}
          >
            바꾸기
          </button>
          <button
            type="button"
            className={styles.findTextButton}
            title="모두 바꾸기 (Ctrl+Enter)"
            disabled={!shown.count}
            onClick={replaceAll}
          >
            모두 바꾸기
          </button>
        </div>
      )}
    </div>
  );
};

export default FindBar;
