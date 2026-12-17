// 편집 중인 본문을 브라우저(localStorage)에 보관한다.
// 편집 화면 오류·창 닫힘·네트워크 오류로 저장하지 못한 글을 같은 브라우저에서 다시 열 때 되살린다.
// 서버 저장을 대신하지 않는다. 다른 컴퓨터·브라우저와는 공유되지 않는다.
// 저장소는 host.js의 draftStorage로 바꿀 수 있다 (예: 데스크톱 앱은 디스크에 바로 쓴다). 없으면 localStorage다.
import * as host from "./host";

const PREFIX = "editor-draft:";
// 이보다 오래된 보관본은 버린다
const MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

// 예전 host.js에는 draftStorage가 없다
const storage = () => host.draftStorage || window.localStorage;

/**
 * @param {string} key 편집 대상 (예: book-section-756, blog-12, blog-new)
 * @returns {{ markdown: string, base: string|null, savedAt: number } | null}
 */
export const readLocalDraft = (key) => {
  if (!key) return null;
  try {
    const raw = storage().getItem(PREFIX + key);
    if (!raw) return null;
    const draft = JSON.parse(raw);
    if (typeof draft?.markdown !== "string" || !(Date.now() - draft.savedAt < MAX_AGE_MS)) {
      storage().removeItem(PREFIX + key);
      return null;
    }
    return draft;
  } catch {
    return null;
  }
};

/**
 * @param {string} key
 * @param {string} markdown 지금 본문
 * @param {string|null} base 이 편집을 시작할 때 불러온 본문 (되살릴 때 그 뒤 다른 저장이 있었는지 알린다)
 */
export const writeLocalDraft = (key, markdown, base) => {
  if (!key) return;
  try {
    storage().setItem(PREFIX + key, JSON.stringify({ markdown, base, savedAt: Date.now() }));
  } catch {
    // 저장 공간이 없거나 막힌 브라우저에서는 보관하지 않는다
  }
};

/**
 * 보관본을 지운다. savedMarkdown을 주면 보관본이 그 내용과 같을 때만 지운다
 * (저장 요청 중에 더 입력한 내용은 남겨 둔다).
 */
export const clearLocalDraft = (key, savedMarkdown) => {
  if (!key) return;
  try {
    if (savedMarkdown !== undefined && readLocalDraft(key)?.markdown !== savedMarkdown) return;
    storage().removeItem(PREFIX + key);
  } catch {
    // 무시
  }
};
