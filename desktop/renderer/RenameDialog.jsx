import { useEffect, useRef, useState } from "react";

const api = typeof window !== "undefined" ? window.wenote : null;

/**
 * 문서·폴더 이름 바꾸기 (사이드바에서 오른쪽 클릭, F2). 두 단계로 묻는다.
 * 1. 새 이름을 적는다.
 * 2. 무엇이 바뀌는지(하위 문서 폴더, 링크를 고칠 문서)를 보여 주고 확인을 받아 바꾼다.
 * 끌어 옮기기(target.destDir)는 1을 건너뛰고 2만 묻는다 (같은 계획·같은 링크 고치기).
 * @param {{ target: { path: string, name: string, kind?: "file"|"folder", scopeRoot: string, destDir?: string, destName?: string }, onDone: (result: object|null) => void }} props
 */
const RenameDialog = ({ target, onDone }) => {
  const moving = typeof target.destDir === "string";
  const isFolder = target.kind === "folder";
  const extension = isFolder ? "" : (target.name.match(/\.[^.]+$/) || [""])[0];
  const [name, setName] = useState(target.name.slice(0, target.name.length - extension.length));
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(moving);
  const inputRef = useRef(null);
  const confirmRef = useRef(null);
  useEffect(() => {
    if (moving) return undefined;
    const timer = setTimeout(() => inputRef.current?.select(), 0);
    return () => clearTimeout(timer);
  }, [moving]);
  // 옮기기: 바로 계획을 본다
  useEffect(() => {
    if (!moving) return undefined;
    let stale = false;
    api.planMove(target.path, target.destDir, target.scopeRoot).then((result) => {
      if (stale) return;
      setBusy(false);
      if (!result || result.error) setError(result?.error || "옮길 수 없어요.");
      else setPlan(result);
    });
    return () => {
      stale = true;
    };
  }, [moving, target]);
  useEffect(() => {
    if (plan && !busy) confirmRef.current?.focus();
  }, [plan, busy]);

  const review = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const result = await api.planRename(target.path, name, target.scopeRoot);
    setBusy(false);
    if (result?.error) setError(result.error);
    else setPlan(result);
  };

  const apply = async () => {
    setBusy(true);
    const result = await api.applyRename(plan.token);
    setBusy(false);
    if (result?.error) {
      setError(result.error);
      setPlan(null);
      return;
    }
    onDone(result);
  };

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !busy && onDone(null)}>
      <form
        className="dialog recovery-dialog rename-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="rename-title"
        onSubmit={plan ? (event) => (event.preventDefault(), apply()) : review}
        onKeyDown={(event) => event.key === "Escape" && !busy && onDone(null)}
      >
        <h2 id="rename-title">{moving ? "옮기기" : "이름 바꾸기"}</h2>
        {moving && !plan && !error && <p>살펴보는 중…</p>}
        {moving && !plan ? null : !plan ? (
          <>
            <p>
              '{target.name}'의 새 이름을 적어 주세요. {isFolder ? "이 폴더 안 문서를 가리키는 링크도" : "이 문서를 가리키는 링크도"} 함께 고쳐요.
            </p>
            <div className="rename-input">
              <input
                ref={inputRef}
                type="text"
                value={name}
                aria-label="새 이름"
                maxLength={120}
                autoFocus
                onChange={(event) => {
                  setName(event.target.value);
                  setError("");
                }}
              />
              {extension && <span className="rename-extension">{extension}</span>}
            </div>
          </>
        ) : (
          <>
            {moving ? (
              <p>
                <strong>{plan.from}</strong>을(를) <strong>{plan.toFolder}</strong> 폴더로 옮겨요.
              </p>
            ) : (
              <p>
                <strong>{plan.from}</strong> → <strong>{plan.to}</strong>
              </p>
            )}
            {plan.folderFrom && (
              <p>
                {moving ? (
                  <>
                    하위 문서 폴더 <strong>{plan.folderFrom}</strong>도 함께 옮겨요.
                  </>
                ) : (
                  <>
                    하위 문서 폴더 이름도 함께 바꿔요: <strong>{plan.folderFrom}</strong> → <strong>{plan.folderTo}</strong>
                  </>
                )}
              </p>
            )}
            {plan.edits.length ? (
              <>
                <p>이 폴더 안 문서 {plan.edits.length}개의 링크를 {moving ? "새 자리로" : "새 이름으로"} 고쳐요.</p>
                <ul className="rename-edits">
                  {plan.edits.slice(0, 8).map((edit) => (
                    <li key={edit.name}>
                      {edit.name} <span>링크 {edit.count}곳</span>
                    </li>
                  ))}
                  {plan.edits.length > 8 && <li>그 밖에 {plan.edits.length - 8}개</li>}
                </ul>
              </>
            ) : (
              <p>이 폴더 안에서 {isFolder ? "이 폴더 안 문서를" : "이 문서를"} 가리키는 링크는 없어요{moving ? " (옮기는 문서 안의 링크도 고칠 것이 없어요)" : ""}.</p>
            )}
            {plan.skipped.length > 0 && (
              <p className="rename-warning">
                다시 저장하면 글자가 바뀔 수 있는 문서는 링크를 고치지 않아요(예전 인코딩·줄바꿈이 섞인 파일):{" "}
                {plan.skipped.map((item) => item.name).join(", ")}
              </p>
            )}
            {plan.truncated && <p>문서가 많아 앞의 3000개만 살폈어요. 나머지 문서의 링크는 그대로예요.</p>}
            {plan.unsaved.length > 0 && (
              <p className="rename-warning">저장하지 않은 고친 내용이 있는 문서가 있어요: {plan.unsaved.join(", ")}. 저장한 뒤에 다시 해 주세요.</p>
            )}
          </>
        )}
        {error && <p className="rename-warning">{error}</p>}
        <div className="dialog-actions">
          <button type="button" disabled={busy && !moving} onClick={() => (plan && !moving ? setPlan(null) : onDone(null))}>
            {plan && !moving ? "뒤로" : "취소"}
          </button>
          <button ref={confirmRef} type="submit" className="is-primary" disabled={busy || (!moving && !name.trim()) || (moving && !plan) || (plan && plan.unsaved.length > 0)}>
            {moving ? "옮기기" : plan ? "바꾸기" : "다음"}
          </button>
        </div>
      </form>
    </div>
  );
};

export default RenameDialog;
