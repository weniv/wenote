import { useEffect, useRef, useState } from "react";

const api = typeof window !== "undefined" ? window.wenote : null;

/**
 * 지우기 (사이드바에서 오른쪽 클릭 → 지우기, Delete). 무엇이 사라지는지 먼저 보여 주고 확인을 받는다.
 * - 데스크톱은 휴지통으로 보낸다(되살릴 수 있다). 웹판은 브라우저가 휴지통을 쓸 수 없어 되돌릴 수 없다고 알린다.
 * - 폴더는 안에 든 파일·폴더 수를 보여 준다.
 * - 저장하지 않은 고친 내용이 있는 문서가 걸리면 지우지 않는다. 열린 문서는 탭을 닫는다.
 * - 하위 문서가 딸린 문서는 문서만 지우고 하위 문서 폴더는 그대로 둔다.
 * @param {{ target: { path: string, name: string, scopeRoot: string }, onDone: (result: object|null) => void }} props
 */
const DeleteDialog = ({ target, onDone }) => {
  const [plan, setPlan] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const confirmRef = useRef(null);
  const cancelRef = useRef(null);
  useEffect(() => {
    let stale = false;
    api.planDelete(target.path, target.scopeRoot).then((result) => {
      if (stale) return;
      setBusy(false);
      if (!result || result.error) setError(result?.error || "지울 수 없어요.");
      else setPlan(result);
    });
    return () => {
      stale = true;
    };
  }, [target]);

  // 살펴본 뒤 키보드로 바로 고를 수 있게: 지울 수 있으면 확인 단추, 아니면 취소 단추에 초점
  useEffect(() => {
    if (busy) return;
    (plan && !(plan.unsaved.length > 0) ? confirmRef : cancelRef).current?.focus();
  }, [busy, plan]);

  const apply = async () => {
    setBusy(true);
    const result = await api.applyDelete(plan.token);
    setBusy(false);
    if (result?.error) {
      setError(result.error);
      setPlan(null);
      return;
    }
    onDone({ ...result, trash: plan.trash });
  };

  const blocked = !plan || plan.unsaved.length > 0;
  const where = plan?.trash ? "휴지통으로 보내요. 휴지통에서 되살릴 수 있어요." : "이 브라우저에서는 휴지통을 쓸 수 없어 되돌릴 수 없어요.";
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !busy && onDone(null)}>
      <form
        className="dialog recovery-dialog rename-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="delete-title"
        onSubmit={(event) => {
          event.preventDefault();
          if (!blocked && !busy) apply();
        }}
        onKeyDown={(event) => event.key === "Escape" && !busy && onDone(null)}
      >
        <h2 id="delete-title">{plan?.kind === "folder" ? "폴더 지우기" : "지우기"}</h2>
        {!plan && !error && <p>살펴보는 중…</p>}
        {plan && (
          <>
            <p>
              <strong>{plan.name}</strong>
              {plan.kind === "folder"
                ? `과(와) 그 안의 파일 ${plan.files}${plan.truncated ? "개 이상" : "개"}${plan.folders ? `·폴더 ${plan.folders}개` : ""}를 ${where}`
                : `을(를) ${where}`}
            </p>
            {plan.subpageFolder && (
              <p>
                하위 문서 폴더 <strong>{plan.subpageFolder}</strong>는 지우지 않고 그대로 둬요. 필요 없으면 따로 지워 주세요.
              </p>
            )}
            {plan.open.length > 0 && plan.unsaved.length === 0 && <p>열려 있는 탭을 닫아요: {plan.open.join(", ")}</p>}
            {plan.unsaved.length > 0 && (
              <p className="rename-warning">저장하지 않은 고친 내용이 있는 문서가 있어요: {plan.unsaved.join(", ")}. 저장하거나 닫은 뒤에 지워 주세요.</p>
            )}
          </>
        )}
        {error && <p className="rename-warning">{error}</p>}
        <div className="dialog-actions">
          <button ref={cancelRef} type="button" disabled={busy && !!plan} onClick={() => onDone(null)}>
            취소
          </button>
          <button ref={confirmRef} type="submit" className="is-primary is-danger" disabled={busy || blocked}>
            {plan?.trash === false ? "영구히 지우기" : "휴지통으로 보내기"}
          </button>
        </div>
      </form>
    </div>
  );
};

export default DeleteDialog;
