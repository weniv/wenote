"use client";

import styles from "./EditorOverlays.module.scss";

/**
 * 방문자 메모의 비밀번호 4자리 입력란 (위룸 공개 편집, ContentEditor memoPin).
 * 메모·답장을 쓸 때 정하고, 고치거나 지울 때 다시 넣는다 (lib/memos.js makeMemoPin·checkMemoPin). 숫자만 받는다.
 */
const MemoPinField = ({ value, onChange, onEnter, label = "비밀번호 4자리", autoFocus = false, error = "" }) => (
  <label className={styles.memoPin}>
    <span className={styles.memoPinLabel}>{label}</span>
    <input
      autoFocus={autoFocus}
      className={styles.memoPinInput}
      type="password"
      inputMode="numeric"
      autoComplete="off"
      maxLength={4}
      value={value}
      aria-invalid={error ? true : undefined}
      onChange={(event) => onChange(event.target.value.replace(/[^0-9]/g, "").slice(0, 4))}
      onKeyDown={(event) => {
        if (event.key === "Enter" && !event.nativeEvent.isComposing && onEnter) {
          event.preventDefault();
          onEnter();
        }
      }}
    />
    {error && (
      <span className={styles.memoPinError} role="alert">
        {error}
      </span>
    )}
  </label>
);

export default MemoPinField;
