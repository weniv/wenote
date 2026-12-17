// 웹판의 파일 자리 (File System Access API)
//
// 브라우저는 경로로 파일을 열 수 없고, 사용자가 고른 폴더·파일의 "손잡이(handle)"로만 읽고 쓴다.
// 고른 폴더(또는 폴더 없이 고른 파일) 하나를 "뿌리(root)"로 두고 이름을 붙여, 그 안의 파일을 "/뿌리 이름/하위/문서.md"
// 모양의 경로로 부른다. 이 경로 덕분에 데스크톱 앱의 화면과 파일 모듈을 그대로 쓴다 (node/fs.js가 이 파일을 부른다).
// 뿌리의 손잡이는 IndexedDB에 두어 다시 열어도 같은 이름을 쓴다 (권한은 브라우저가 다시 묻는다).

import { withStore } from "./db.js";

const STORE = "roots";
// 폴더 없이 고른 파일의 뿌리는 최근 것부터 이만큼만 기억한다
const MAX_FILE_ROOTS = 40;

/** key → { key, kind: "dir"|"file", handle, usedAt } */
const roots = new Map();
let loading = null;

/** 기억한 뿌리를 읽는다 (처음 한 번) */
export const loadRoots = () => {
  if (!loading) {
    loading = (async () => {
      try {
        const items = await withStore(STORE, "readonly", (store) => store.getAll());
        for (const item of items || []) if (item?.key && item.handle) roots.set(item.key, item);
      } catch (error) {
        console.error("[wenote] 기억한 폴더를 읽지 못했어요.", error);
      }
    })();
  }
  return loading;
};

const saveRoot = (root) => withStore(STORE, "readwrite", (store) => store.put(root)).catch(() => {});
const deleteRoot = (key) => withStore(STORE, "readwrite", (store) => store.delete(key)).catch(() => {});

export const isSupported = () => typeof window !== "undefined" && "showOpenFilePicker" in window && "showDirectoryPicker" in window;

// ── 경로 ────────────────────────────────────────────────────────────

export const fsError = (code, message) => Object.assign(new Error(message || code), { code });

const segmentsOf = (filePath) => String(filePath || "").split("/").filter((part) => part && part !== ".");

/** 경로의 뿌리 이름 ("/노트/a.md" → "노트") */
export const rootKeyOf = (filePath) => segmentsOf(filePath)[0] || null;
export const rootOf = (filePath) => roots.get(rootKeyOf(filePath)) || null;
export const rootPath = (key) => `/${key}`;

/** 기억한 폴더 뿌리 (최근에 쓴 것부터) */
export const directoryRoots = () => [...roots.values()].filter((root) => root.kind === "dir").sort((a, b) => (b.usedAt || 0) - (a.usedAt || 0));

// 폴더 손잡이를 경로마다 잠깐 기억한다 (폴더에서 찾기처럼 많이 읽을 때 매번 뿌리부터 내려가지 않게)
const dirCache = new Map();
export const forgetHandles = (prefix) => {
  for (const key of [...dirCache.keys()]) if (key === prefix || key.startsWith(`${prefix}/`)) dirCache.delete(key);
};

const mapDomError = (error, filePath) => {
  if (typeof error?.code === "string") return error;
  const name = error?.name;
  if (name === "NotFoundError") return fsError("ENOENT", `파일을 찾지 못했어요: ${filePath}`);
  if (name === "TypeMismatchError") return fsError("ENOTDIR", `폴더가 아니에요: ${filePath}`);
  if (name === "NotAllowedError" || name === "SecurityError") return fsError("EACCES", "이 폴더를 쓸 권한이 없어요.");
  if (name === "NoModificationAllowedError" || name === "InvalidModificationError") return fsError("EBUSY", error.message);
  if (name === "QuotaExceededError") return fsError("ENOSPC", "저장할 자리가 모자라요.");
  return Object.assign(new Error(error?.message || String(error)), { code: "EIO", cause: error });
};

/** 가상 맨 위 폴더("/")를 나타내는 표시 */
export const TOP = Symbol("wenote-top");

/**
 * 경로의 손잡이. kind "file"|"dir"|"any". create면 없는 마지막 칸을 만든다 (중간 폴더는 만들지 않는다).
 * "/"는 TOP을 돌려준다 (뿌리들을 담은 가상 폴더, 읽기만 된다).
 */
export const handleOf = async (filePath, { kind = "any", create = false } = {}) => {
  await loadRoots();
  const parts = segmentsOf(filePath);
  if (!parts.length) {
    if (kind === "file") throw fsError("EISDIR", "폴더예요.");
    return TOP;
  }
  const root = roots.get(parts[0]);
  if (!root) throw fsError("ENOENT", `파일을 찾지 못했어요: ${filePath}`);
  try {
    if (root.kind === "file") {
      if (parts.length > 1) throw fsError("ENOENT", `파일을 찾지 못했어요: ${filePath}`);
      if (kind === "dir") throw fsError("ENOTDIR", "폴더가 아니에요.");
      return root.handle;
    }
    if (parts.length === 1) {
      if (kind === "file") throw fsError("EISDIR", "폴더예요.");
      return root.handle;
    }
    // 마지막 칸 바로 위 폴더까지 내려간다
    let dir = root.handle;
    let walked = `/${parts[0]}`;
    for (const part of parts.slice(1, -1)) {
      walked += `/${part}`;
      const cached = dirCache.get(walked);
      if (cached) {
        dir = cached;
        continue;
      }
      dir = await dir.getDirectoryHandle(part);
      dirCache.set(walked, dir);
    }
    const name = parts[parts.length - 1];
    if (kind === "dir") return await dir.getDirectoryHandle(name, { create });
    if (kind === "file") return await dir.getFileHandle(name, { create });
    try {
      return await dir.getFileHandle(name);
    } catch (error) {
      if (error?.name !== "TypeMismatchError") throw error;
      return await dir.getDirectoryHandle(name);
    }
  } catch (error) {
    throw mapDomError(error, filePath);
  }
};

/** 경로의 부모 폴더 손잡이와 마지막 이름. 부모가 가상 맨 위면 쓸 수 없다. */
export const parentOf = async (filePath) => {
  const parts = segmentsOf(filePath);
  const parentPath = `/${parts.slice(0, -1).join("/")}`;
  const dir = await handleOf(parentPath, { kind: "dir" });
  if (dir === TOP) throw fsError("EACCES", "이 위치에는 쓸 수 없어요. 문서가 든 폴더를 열어 주세요.");
  return { dir, name: parts[parts.length - 1], parentPath };
};

export { mapDomError };

// ── 권한 ────────────────────────────────────────────────────────────

const MODE = { mode: "readwrite" };

/** 이 경로(의 뿌리)에 읽고 쓸 수 있는지: "granted" | "prompt" | "denied" | null(모르는 경로) */
export const permissionOf = async (filePath) => {
  await loadRoots();
  const root = rootOf(filePath);
  if (!root) return null;
  try {
    return await root.handle.queryPermission(MODE);
  } catch {
    return "denied";
  }
};

/** 권한이 없으면 묻는다 (누르기·키 입력 직후에만 물을 수 있다). 받으면 true */
export const requestAccess = async (filePath) => {
  const state = await permissionOf(filePath);
  if (state === "granted") return true;
  if (state === null) return false;
  try {
    return (await rootOf(filePath).handle.requestPermission(MODE)) === "granted";
  } catch {
    return false;
  }
};

// ── 뿌리 더하기 ─────────────────────────────────────────────────────

const uniqueKey = (name) => {
  const base = String(name || "폴더").replace(/\//g, "-") || "폴더";
  if (!roots.has(base)) return base;
  for (let index = 2; ; index += 1) {
    const candidate = `${base} (${index})`;
    if (!roots.has(candidate)) return candidate;
  }
};

const touch = (root) => {
  root.usedAt = Date.now();
  saveRoot(root);
};

const canUse = async (root) => {
  try {
    return (await root.handle.queryPermission(MODE)) === "granted";
  } catch {
    return false;
  }
};

/** 이 손잡이가 이미 아는 폴더 안에 있으면 그 경로 (권한이 있는 폴더만 본다) */
const pathInsideKnown = async (handle) => {
  for (const root of directoryRoots()) {
    if (!(await canUse(root))) continue;
    try {
      if (await root.handle.isSameEntry(handle)) return { root, path: rootPath(root.key) };
      const rel = await root.handle.resolve(handle);
      if (rel) return { root, path: `${rootPath(root.key)}/${rel.join("/")}` };
    } catch {
      // 읽을 수 없는 뿌리는 건너뛴다
    }
  }
  return null;
};

/** 고른 폴더를 뿌리로 더하고 그 경로를 돌려준다. 아는 폴더(또는 그 안)면 그 경로 */
export const registerDirectory = async (handle) => {
  await loadRoots();
  const known = await pathInsideKnown(handle);
  if (known) {
    touch(known.root);
    return known.path;
  }
  // 같은 폴더를 예전에 열었으면(권한만 없던 것) 그 이름을 다시 쓴다
  for (const root of directoryRoots()) {
    try {
      if (await root.handle.isSameEntry(handle)) {
        root.handle = handle;
        touch(root);
        return rootPath(root.key);
      }
    } catch {
      // 다음 뿌리
    }
  }
  const root = { key: uniqueKey(handle.name), kind: "dir", handle, usedAt: Date.now() };
  roots.set(root.key, root);
  await saveRoot(root);
  return rootPath(root.key);
};

/** 앱이 정한 이름으로 폴더를 뿌리로 둔다 (브라우저 안 저장소에 푼 예제). 같은 이름이 있으면 바꿔 넣는다 */
export const registerNamedDirectory = async (key, handle) => {
  await loadRoots();
  const root = { key, kind: "dir", handle, usedAt: Date.now() };
  roots.set(key, root);
  await saveRoot(root);
  forgetHandles(rootPath(key));
  return rootPath(key);
};

/** 고른 파일의 경로. 아는 폴더 안이면 그 경로, 아니면 파일 하나짜리 뿌리를 더한다 */
export const registerFile = async (handle) => {
  await loadRoots();
  const known = await pathInsideKnown(handle);
  if (known) {
    touch(known.root);
    return known.path;
  }
  for (const root of roots.values()) {
    if (root.kind !== "file") continue;
    try {
      if (await root.handle.isSameEntry(handle)) {
        touch(root);
        return rootPath(root.key);
      }
    } catch {
      // 다음 뿌리
    }
  }
  const root = { key: uniqueKey(handle.name), kind: "file", handle, usedAt: Date.now() };
  roots.set(root.key, root);
  await saveRoot(root);
  pruneFileRoots();
  return rootPath(root.key);
};

const pruneFileRoots = () => {
  const files = [...roots.values()].filter((root) => root.kind === "file").sort((a, b) => (b.usedAt || 0) - (a.usedAt || 0));
  for (const root of files.slice(MAX_FILE_ROOTS)) {
    roots.delete(root.key);
    deleteRoot(root.key);
  }
};

/** 폴더 없이 연 파일인지 (옆에 그림·하위 문서를 둘 수 없다) */
export const isLoneFile = (filePath) => rootOf(filePath)?.kind === "file";

/** 이 경로의 파일 손잡이가 그 파일과 같은지 (같은 파일을 다른 경로로 연 경우를 찾는다) */
export const sameEntry = async (filePath, handle) => {
  try {
    const own = await handleOf(filePath, { kind: "file" });
    return await own.isSameEntry(handle);
  } catch {
    return false;
  }
};
