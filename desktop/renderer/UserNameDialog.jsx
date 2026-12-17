import { useEffect, useRef, useState } from "react";

/**
 * 사용자 이름 (파일 → 사용자 이름…). 메모를 쓴 사람으로 메모 옆에 보인다 (한글의 사용자 정보).
 * 비워 두면 컴퓨터 사용자 이름을 쓴다.
 * @param {{ current: string, onSubmit: (name: string) => void, onCancel: () => void }} props
 */
const UserNameDialog = ({ current, onSubmit, onCancel }) => {
  const [name, setName] = useState(current || "");
  const inputRef = useRef(null);
  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.select(), 0);
    return () => clearTimeout(timer);
  }, []);
  const submit = (event) => {
    event.preventDefault();
    onSubmit(name.trim());
  };
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onCancel()}>
      <form
        className="dialog recovery-dialog subpage-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="user-name-title"
        onSubmit={submit}
        onKeyDown={(event) => event.key === "Escape" && onCancel()}
      >
        <h2 id="user-name-title">사용자 이름</h2>
        <p>메모를 남기면 이 이름이 메모 옆에 쓴 사람으로 보여요. 비워 두면 컴퓨터 사용자 이름을 써요.</p>
        <input
          ref={inputRef}
          type="text"
          value={name}
          placeholder="컴퓨터 사용자 이름"
          aria-label="사용자 이름"
          maxLength={40}
          autoFocus
          onChange={(event) => setName(event.target.value)}
        />
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            취소
          </button>
          <button type="submit" className="is-primary">
            저장
          </button>
        </div>
      </form>
    </div>
  );
};

export default UserNameDialog;
