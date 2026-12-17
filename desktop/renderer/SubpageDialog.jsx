import { useEffect, useRef, useState } from "react";

/**
 * 새 문서 이름 묻기. 이 이름이 새 문서의 제목과 파일 이름이 된다.
 * - 하위 문서 (슬래시 메뉴 "하위 문서"): parentName에 위 문서 이름
 * - 폴더에 새 문서 (사이드바의 "새 문서"): folderName에 만들 폴더 이름
 * @param {{ parentName?: string, folderName?: string, onSubmit: (title: string) => void, onCancel: () => void }} props
 */
const SubpageDialog = ({ parentName = "", folderName = null, creates = "document", onSubmit, onCancel }) => {
  // creates "folder": 사이드바의 새 폴더 (같은 창 모양으로 폴더 이름을 묻는다)
  const isFolder = creates === "folder";
  const [title, setTitle] = useState("");
  const inputRef = useRef(null);
  // 편집기가 포커스를 늦게 가져가도 입력란에 바로 쓸 수 있게 그린 뒤에 한 번 더 잡는다
  useEffect(() => {
    const timer = setTimeout(() => inputRef.current?.focus(), 0);
    return () => clearTimeout(timer);
  }, []);
  const stem = parentName.replace(/\.[^.]+$/, "");
  const submit = (event) => {
    event.preventDefault();
    onSubmit(title.trim() || (isFolder ? "새 폴더" : "제목 없음"));
  };
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onCancel()}>
      <form
        className="dialog recovery-dialog subpage-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="subpage-title"
        onSubmit={submit}
        onKeyDown={(event) => event.key === "Escape" && onCancel()}
      >
        <h2 id="subpage-title">{folderName === null ? "하위 문서 만들기" : isFolder ? "새 폴더 만들기" : "새 문서 만들기"}</h2>
        {folderName === null ? (
          <p>
            '{parentName}' 옆 <strong>{stem}</strong> 폴더에 새 문서를 만들고, 이 자리에 그 문서로 가는 링크를 넣어요.
          </p>
        ) : isFolder ? (
          <p>
            <strong>{folderName}</strong> 폴더 안에 새 폴더를 만들어요. 같은 이름이 있으면 뒤에 번호를 붙여요.
          </p>
        ) : (
          <p>
            <strong>{folderName}</strong> 폴더에 새 문서를 만들어 새 탭으로 열어요. 같은 이름이 있으면 뒤에 번호를 붙여요.
          </p>
        )}
        <input
          ref={inputRef}
          type="text"
          value={title}
          placeholder={isFolder ? "새 폴더" : "제목 없음"}
          aria-label={folderName === null ? "하위 문서 제목" : isFolder ? "새 폴더 이름" : "새 문서 제목"}
          maxLength={120}
          autoFocus
          onChange={(event) => setTitle(event.target.value)}
        />
        <div className="dialog-actions">
          <button type="button" onClick={onCancel}>
            취소
          </button>
          <button type="submit" className="is-primary">
            만들기
          </button>
        </div>
      </form>
    </div>
  );
};

export default SubpageDialog;
