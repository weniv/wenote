import { useState } from "react";

const api = typeof window !== "undefined" ? window.wenote : null;
// 저장소 하나만 고르고 Contents 권한을 주는 토큰(fine-grained)을 만드는 화면
const TOKEN_URL = "https://github.com/settings/personal-access-tokens/new";

/**
 * GitHub 저장소와 폴더 잇기 (파일 → GitHub 저장소 → 폴더 연결…).
 * 로그인 대신 토큰을 한 번 넣어 둔다. 이미 넣어 두었으면 비워 둬도 된다.
 * @param {{ info: { link: object|null, folder: string|null, hasToken: boolean }, onDone: (result: { link?: object, empty?: boolean, disconnected?: boolean } | null) => void }} props
 */
export const GitHubSetupDialog = ({ info, onDone }) => {
  const [folder, setFolder] = useState(info.link?.folder || info.folder || "");
  const [repo, setRepo] = useState(info.link?.repo || "");
  const [branch, setBranch] = useState(info.link?.branch || "");
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  // 고른 폴더가 지금 연결된 폴더일 때만 "연결 풀기"
  const linkedHere = info.link && info.link.folder === folder;

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    const result = await api.github.connect({ folder, repo, branch, token });
    setBusy(false);
    if (result?.error) setError(result.error);
    else onDone(result);
  };

  const disconnect = async () => {
    setBusy(true);
    await api.github.disconnect(info.link.folder);
    setBusy(false);
    onDone({ disconnected: true });
  };

  const pickFolder = async () => {
    const picked = await api.github.pickFolder(folder);
    if (picked) setFolder(picked);
  };

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && !busy && onDone(null)}>
      <form
        className="dialog recovery-dialog github-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="github-title"
        onSubmit={submit}
        onKeyDown={(event) => event.key === "Escape" && !busy && onDone(null)}
      >
        <h2 id="github-title">GitHub 저장소 연결</h2>
        <p>폴더 하나를 GitHub 저장소 하나와 이어, 문서와 그림을 올리고 내려받아요. 로그인 대신 GitHub에서 만든 토큰을 한 번 넣어 두면 돼요.</p>
        <div className="github-fields">
          <label htmlFor="github-folder">폴더</label>
          <div className="github-folder">
            <span id="github-folder" title={folder}>
              {folder || "고른 폴더가 없어요"}
            </span>
            <button type="button" disabled={busy} onClick={pickFolder}>
              다른 폴더…
            </button>
          </div>
          <label htmlFor="github-repo">저장소</label>
          <input
            id="github-repo"
            type="text"
            value={repo}
            placeholder="owner/저장소 이름 또는 https://github.com/…"
            autoFocus
            spellCheck={false}
            onChange={(event) => {
              setRepo(event.target.value);
              setError("");
            }}
          />
          <label htmlFor="github-branch">가지</label>
          <input
            id="github-branch"
            type="text"
            value={branch}
            placeholder="비워 두면 저장소의 기본 가지"
            spellCheck={false}
            onChange={(event) => setBranch(event.target.value)}
          />
          <label htmlFor="github-token">토큰</label>
          <input
            id="github-token"
            type="password"
            value={token}
            placeholder={info.hasToken ? "넣어 둔 토큰을 써요 (바꿀 때만 붙여 넣기)" : "github_pat_… 또는 ghp_…"}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setToken(event.target.value);
              setError("");
            }}
          />
        </div>
        <p className="github-help">
          토큰은 GitHub의{" "}
          <button type="button" className="github-link" onClick={() => api.openLink(TOKEN_URL)}>
            토큰 만들기 화면
          </button>
          에서 이 저장소만 고르고 <strong>Contents</strong> 권한을 <strong>Read and write</strong>로 주어 만들어요. 토큰은 이 컴퓨터에 암호화해
          보관하고 GitHub에만 보내요. 연결을 모두 풀면 함께 지워요. 처음이면{" "}
          <button type="button" className="github-link" onClick={() => api.github.openGuide()}>
            그림으로 보는 연결 안내
          </button>
          를 따라 해 보세요.
        </p>
        {error && <p className="rename-warning">{error}</p>}
        <div className="dialog-actions">
          {linkedHere && (
            <button type="button" className="github-disconnect" disabled={busy} onClick={disconnect}>
              연결 풀기
            </button>
          )}
          <button type="button" disabled={busy} onClick={() => onDone(null)}>
            취소
          </button>
          <button type="submit" className="is-primary" disabled={busy || !folder || !repo.trim() || (!token.trim() && !info.hasToken)}>
            {busy ? "확인하는 중…" : "연결"}
          </button>
        </div>
      </form>
    </div>
  );
};

const nameOf = (key) => key.split("/").pop();

/**
 * 주고받은 뒤 알려 줄 것이 있을 때: 양쪽에서 고친 문서(사본을 남김), 되살린 문서, 남겨 둔 문서.
 * @param {{ result: object, onClose: () => void }} props
 */
export const GitHubResultDialog = ({ result, onClose }) => {
  const uploaded = result.direction === "upload";
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        className="dialog recovery-dialog github-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="github-result-title"
        onKeyDown={(event) => event.key === "Escape" && onClose()}
      >
        <h2 id="github-result-title">{result.copies.length ? "양쪽에서 고친 문서가 있어요" : "확인해 주세요"}</h2>
        {result.copies.length > 0 && (
          <>
            <p>
              이 컴퓨터의 문서는 그대로 두고, GitHub에 있던 내용은 옆에 사본으로 따로 저장했어요.
              {uploaded ? " 두 문서 모두 GitHub에도 올라갔어요." : ""} 두 문서를 비교해 합친 뒤 사본을 지우고 올리면 돼요.
            </p>
            <ul className="rename-edits">
              {result.copies.map((item) => (
                <li key={item.copy}>
                  {item.path}
                  <span className="github-copy-arrow">→</span>
                  <button type="button" className="github-link" onClick={() => api.openPaths([item.copyFile])}>
                    {nameOf(item.copy)}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
        {result.restored.length > 0 && (
          <p className="github-result-note">이 컴퓨터에서 지웠지만 GitHub에서 고친 문서라 다시 받았어요: {result.restored.map(nameOf).join(", ")}</p>
        )}
        {result.kept.length > 0 && (
          <p className="github-result-note">
            GitHub에서 지웠지만 이 컴퓨터에서 고친 문서라 남겨 두었어요{uploaded ? " (GitHub에 다시 올렸어요)" : ""}: {result.kept.map(nameOf).join(", ")}
          </p>
        )}
        <div className="dialog-actions">
          <button type="button" className="is-primary" autoFocus onClick={onClose}>
            확인
          </button>
        </div>
      </div>
    </div>
  );
};
