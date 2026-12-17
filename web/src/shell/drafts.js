// 작성 중인 글 자동 보관본 (편집기 editor/lib/localDrafts.js가 쓰는 localStorage 모양)
// 데스크톱 앱처럼 화면을 띄우기 전에 모두 읽어 두고, 읽기는 메모리에서, 쓰기는 바로 IndexedDB에 한다.
// localStorage(5MB 남짓)보다 넉넉하고, 브라우저 탭을 갑자기 닫아도 마지막으로 쓴 내용이 남는다.
import { withStore } from "./db.js";

// 편집기가 14일 지난 보관본을 버리므로, 그보다 오래 손대지 않은 것은 지운다
const MAX_AGE_MS = 15 * 24 * 60 * 60 * 1000;
const cache = new Map();

export const loadDrafts = async () => {
  try {
    const items = (await withStore("drafts", "readonly", (store) => store.getAll())) || [];
    const now = Date.now();
    for (const item of items) {
      if (typeof item?.key !== "string" || typeof item.value !== "string") continue;
      if (now - (item.updatedAt || 0) > MAX_AGE_MS) {
        withStore("drafts", "readwrite", (store) => store.delete(item.key)).catch(() => {});
        continue;
      }
      cache.set(item.key, item.value);
    }
  } catch (error) {
    console.error("[wenote] 자동 보관본을 읽지 못했어요.", error);
  }
};

export const drafts = {
  getItem: (key) => cache.get(String(key)) ?? null,
  setItem: (key, value) => {
    const item = { key: String(key), value: String(value), updatedAt: Date.now() };
    cache.set(item.key, item.value);
    withStore("drafts", "readwrite", (store) => store.put(item)).catch((error) => console.error("[wenote] 자동 보관본을 쓰지 못했어요.", error));
  },
  removeItem: (key) => {
    if (!cache.delete(String(key))) return;
    withStore("drafts", "readwrite", (store) => store.delete(String(key))).catch(() => {});
  },
  keys: () => [...cache.keys()],
};
