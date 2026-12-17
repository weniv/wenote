// 웹판이 브라우저(IndexedDB)에 두는 것: 고른 폴더의 손잡이(roots), 작성 중인 글의 자동 보관본(drafts)
const DB_NAME = "wenote-web";
const STORES = { roots: "key", drafts: "key" };

const openDb = () =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 2);
    request.onupgradeneeded = () => {
      for (const [name, keyPath] of Object.entries(STORES)) {
        if (!request.result.objectStoreNames.contains(name)) request.result.createObjectStore(name, { keyPath });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

let dbPromise = null;
const db = () => {
  if (!dbPromise) dbPromise = openDb().catch((error) => {
    dbPromise = null;
    throw error;
  });
  return dbPromise;
};

/** 저장소 하나에서 한 가지 일을 한다. run(store)이 돌려준 요청의 결과를 돌려준다 */
export const withStore = async (name, mode, run) => {
  const database = await db();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(name, mode);
    const request = run(tx.objectStore(name));
    tx.oncomplete = () => resolve(request?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error);
  });
};
