// 브라우저에서 쓰는 node:fs. 데스크톱 메인 프로세스의 파일 모듈(desktop/main/textFile.cjs, folderTree.cjs,
// subpages.cjs, images.cjs, renameDocument.cjs, exporter.cjs의 내보내기, settings.cjs)이 쓰는 만큼만
// File System Access API(shell/vfs.js)로 옮긴다. 경로는 "/뿌리 이름/하위/문서.md" 모양이다.
//
// - 파일 쓰기(createWritable)는 브라우저가 다 쓴 뒤 한 번에 바꿔 넣으므로, textFile.cjs가 만드는 임시 파일은
//   디스크에 만들지 않고 메모리에만 두었다가 rename 때 대상 파일에 쓴다 (사용자 폴더에 임시 파일이 보이지 않게).
// - 설정(settings.cjs)의 "/__userdata/" 아래 파일은 localStorage에 둔다.
import { Buffer } from "./buffer.js";
import { TOP, forgetHandles, fsError, handleOf, mapDomError, parentOf } from "../shell/vfs.js";

const USER_DATA = "/__userdata/";
const STORAGE_PREFIX = "wenote.file:";
const TEMP_FILE = /\.wenote-[^/]*\.tmp$/;
/** 메모리에만 있는 임시 파일: 경로 → 바이트 */
const tempFiles = new Map();

const normalizePath = (filePath) => `/${String(filePath).split("/").filter((part) => part && part !== ".").join("/")}`;
const encodingOf = (options) => (typeof options === "string" ? options : options?.encoding) || null;
const flagOf = (options) => (typeof options === "object" && options?.flag) || "w";

const toBytes = (data, encoding) => {
  if (typeof data === "string") return Buffer.from(data, encoding || "utf8");
  if (ArrayBuffer.isView(data) || data instanceof ArrayBuffer) return Buffer.from(data);
  return Buffer.from(String(data));
};

const makeStat = ({ file = null, dir = false }) => ({
  isFile: () => !dir,
  isDirectory: () => dir,
  isSymbolicLink: () => false,
  size: file ? file.size : 0,
  mtimeMs: file ? file.lastModified : 0,
  mtime: new Date(file ? file.lastModified : 0),
  mode: dir ? 0o755 : 0o644,
});

const makeDirent = (name, kind) => ({
  name,
  isFile: () => kind === "file",
  isDirectory: () => kind === "directory",
  isSymbolicLink: () => false,
});

const stat = async (filePath) => {
  const target = normalizePath(filePath);
  if (tempFiles.has(target)) return makeStat({ file: { size: tempFiles.get(target).length, lastModified: Date.now() } });
  const handle = await handleOf(target);
  if (handle === TOP || handle.kind === "directory") return makeStat({ dir: true });
  try {
    return makeStat({ file: await handle.getFile() });
  } catch (error) {
    throw mapDomError(error, target);
  }
};

const readFile = async (filePath, options) => {
  const target = normalizePath(filePath);
  const encoding = encodingOf(options);
  let bytes = tempFiles.get(target);
  if (!bytes) {
    const handle = await handleOf(target, { kind: "file" });
    try {
      bytes = Buffer.from(await (await handle.getFile()).arrayBuffer());
    } catch (error) {
      throw mapDomError(error, target);
    }
  }
  return encoding ? bytes.toString(encoding) : bytes;
};

const exists = async (target) => {
  try {
    await handleOf(target);
    return true;
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return false;
    throw error;
  }
};

const writeBytes = async (target, bytes, { exclusive = false } = {}) => {
  const { dir, name } = await parentOf(target);
  if (exclusive) {
    let found = true;
    try {
      await dir.getFileHandle(name);
    } catch (error) {
      if (error?.name === "TypeMismatchError") throw fsError("EEXIST", `이미 있어요: ${target}`);
      found = false;
    }
    if (found) throw fsError("EEXIST", `이미 있어요: ${target}`);
  }
  try {
    const handle = await dir.getFileHandle(name, { create: true });
    const writable = await handle.createWritable({ keepExistingData: false });
    try {
      await writable.write(bytes);
      await writable.close();
    } catch (error) {
      await writable.abort?.().catch?.(() => {});
      throw error;
    }
  } catch (error) {
    throw mapDomError(error, target);
  }
};

const writeFile = async (filePath, data, options) => {
  const target = normalizePath(filePath);
  const bytes = toBytes(data, encodingOf(options));
  if (TEMP_FILE.test(target)) {
    tempFiles.set(target, bytes);
    return;
  }
  await writeBytes(target, bytes, { exclusive: flagOf(options).includes("x") });
};

const access = async (filePath) => {
  const target = normalizePath(filePath);
  if (tempFiles.has(target)) return;
  await handleOf(target);
};

const mkdir = async (filePath, options = {}) => {
  const target = normalizePath(filePath);
  const parts = target.split("/").filter(Boolean);
  if (options.recursive) {
    // 있는 데까지 내려간 뒤 없는 폴더를 만든다 (뿌리는 만들 수 없다)
    for (let index = 2; index <= parts.length; index += 1) {
      const partial = `/${parts.slice(0, index).join("/")}`;
      const { dir, name } = await parentOf(partial);
      try {
        await dir.getDirectoryHandle(name, { create: true });
      } catch (error) {
        throw mapDomError(error, partial);
      }
    }
    if (parts.length === 1) await handleOf(target, { kind: "dir" });
    return undefined;
  }
  if (await exists(target)) throw fsError("EEXIST", `이미 있어요: ${target}`);
  const { dir, name } = await parentOf(target);
  try {
    await dir.getDirectoryHandle(name, { create: true });
  } catch (error) {
    throw mapDomError(error, target);
  }
  return undefined;
};

const readdir = async (filePath, options = {}) => {
  const target = normalizePath(filePath);
  const handle = await handleOf(target, { kind: "dir" });
  if (handle === TOP) return [];
  const entries = [];
  try {
    for await (const [name, child] of handle.entries()) {
      entries.push(options.withFileTypes ? makeDirent(name, child.kind) : name);
    }
  } catch (error) {
    throw mapDomError(error, target);
  }
  return entries;
};

const realpath = async (filePath) => {
  const target = normalizePath(filePath);
  if (!tempFiles.has(target)) await handleOf(target);
  return target;
};

const rm = async (filePath, options = {}) => {
  const target = normalizePath(filePath);
  if (tempFiles.delete(target)) return;
  try {
    const { dir, name } = await parentOf(target);
    await dir.removeEntry(name, { recursive: !!options.recursive });
    forgetHandles(target);
  } catch (error) {
    const mapped = mapDomError(error, target);
    if (options.force && mapped.code === "ENOENT") return;
    throw mapped;
  }
};

/** to가 from 자신이거나 그 안인지 (폴더를 자기 안으로 복사하면 방금 만든 사본을 다시 읽어 끝없이 복사한다) */
const isWithin = (from, to) => to.toLowerCase() === from.toLowerCase() || to.toLowerCase().startsWith(`${from.toLowerCase()}/`);

/** 폴더 안 파일 수 (복사가 끝까지 되었는지 견준다) */
const countFiles = async (dir) => {
  let count = 0;
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    count += entry.isDirectory() ? await countFiles(`${dir}/${entry.name}`) : 1;
  }
  return count;
};

/** 폴더 안의 것을 to(이미 만든 폴더)로 통째로 복사한다 (옮기기를 못 하는 브라우저에서 이름 바꾸기에 쓴다) */
const copyInto = async (from, to) => {
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const source = `${from}/${entry.name}`;
    const target = `${to}/${entry.name}`;
    if (entry.isDirectory()) {
      await mkdir(target);
      await copyInto(source, target);
    } else await writeBytes(target, await readFile(source), { exclusive: true });
  }
};

/** 웹판에서 대소문자만 바꾸는 폴더 이름이 거쳐 가는 숨은 임시 폴더: .wenote-moving-<번호>-<바꿀 이름> (남으면 사이드바가 알아본다) */
export const MOVING_PREFIX = ".wenote-moving-";

/**
 * 폴더를 옮긴다 (디렉터리 move가 없는 브라우저): 끝까지 복사하고 파일 수를 견준 뒤에만 원본을 지운다.
 * 복사 중에 실패하면 만든 사본을 걷어 내고 원본은 그대로 둔 채 오류를 던진다 (원본을 잃는 길이 없게).
 */
const moveDirectoryByCopy = async (from, to) => {
  if (isWithin(from, to)) throw fsError("EINVAL", `폴더를 자기 안으로 복사할 수 없어요: ${to}`);
  // 받는 폴더는 이번에 새로 만든 때만 걷어 낸다 (그 사이 다른 곳이 만든 같은 이름 폴더를 지우지 않게. mkdir은 있으면 EEXIST)
  await mkdir(to);
  let copied = false;
  try {
    await copyInto(from, to);
    const [source, copy] = await Promise.all([countFiles(from), countFiles(to)]);
    if (source !== copy) throw fsError("EIO", `폴더를 다 복사하지 못했어요 (${copy}/${source})`);
    copied = true;
  } finally {
    if (!copied) await rm(to, { recursive: true, force: true }).catch(() => {});
  }
  await rm(from, { recursive: true });
};

const rename = async (fromPath, toPath) => {
  const from = normalizePath(fromPath);
  const to = normalizePath(toPath);
  if (from === to) return;
  // 임시 파일(textFile.cjs의 바꿔 넣기): 대상 파일에 한 번에 쓴다
  if (tempFiles.has(from)) {
    const bytes = tempFiles.get(from);
    await writeBytes(to, bytes);
    tempFiles.delete(from);
    return;
  }
  const handle = await handleOf(from);
  if (handle.kind === "directory" && isWithin(from, to) && from.toLowerCase() !== to.toLowerCase()) {
    throw fsError("EINVAL", `폴더를 자기 안으로 옮길 수 없어요: ${to}`);
  }
  const { dir: toDir, name: toName, parentPath: toParent } = await parentOf(to);
  const fromParent = from.slice(0, from.lastIndexOf("/")) || "/";
  // 같은 폴더 안에서 이름만 바꾸거나 옮기기를 브라우저가 해 주면 그것을 쓴다
  if (typeof handle.move === "function") {
    try {
      if (handle.kind === "file" && (await exists(to)) && from.toLowerCase() !== to.toLowerCase()) throw fsError("EEXIST", `이미 있어요: ${to}`);
      if (fromParent === toParent) await handle.move(toName);
      else await handle.move(toDir, toName);
      forgetHandles(from);
      forgetHandles(to);
      return;
    } catch (error) {
      if (error.code === "EEXIST") throw error;
      // 옮기기를 지원하지 않는 곳이면 아래에서 복사한다
    }
  }
  if (handle.kind === "file") {
    await writeBytes(to, await readFile(from));
    await rm(from);
  } else if (from.toLowerCase() === to.toLowerCase()) {
    // 대소문자만 바꾸는 폴더 이름: 같은 폴더로 보이는 곳이 있으므로 임시 이름을 거쳐 두 번 옮긴다.
    // 둘째가 실패하면 원래 이름으로 되돌린다. 그것도 안 되면 폴더가 남은 자리(숨은 임시 폴더)를 오류로 알린다
    const temporary = `${toParent === "/" ? "" : toParent}/${MOVING_PREFIX}${Date.now().toString(36)}-${toName}`;
    await moveDirectoryByCopy(from, temporary);
    forgetHandles(from);
    try {
      await moveDirectoryByCopy(temporary, to);
    } catch (error) {
      try {
        await moveDirectoryByCopy(temporary, from);
      } catch {
        throw fsError("ESTRANDED", `폴더가 '${temporary.slice(temporary.lastIndexOf("/") + 1)}'(숨은 폴더)에 남았어요. 파일 탐색기에서 이름을 '${toName}'(으)로 바꿔 주세요.`);
      }
      forgetHandles(temporary);
      throw error;
    }
  } else {
    if (await exists(to)) throw fsError("EEXIST", `이미 있어요: ${to}`);
    await moveDirectoryByCopy(from, to);
  }
  forgetHandles(from);
  forgetHandles(to);
};

const copyFile = async (fromPath, toPath, mode = 0) => {
  const bytes = await readFile(fromPath);
  await writeBytes(normalizePath(toPath), bytes, { exclusive: (mode & constants.COPYFILE_EXCL) !== 0 });
};

/** textFile.cjs의 writeDurably가 쓰는 모양 (fs.promises.open → writeFile → sync → close) */
const open = async (filePath, flags = "r") => {
  const target = normalizePath(filePath);
  let pending = null;
  return {
    writeFile: async (data) => {
      pending = toBytes(data);
    },
    readFile: (options) => readFile(target, options),
    sync: async () => {},
    close: async () => {
      if (pending && /[wa]/.test(flags)) await writeFile(target, pending, { flag: flags });
    },
  };
};

const chmod = async () => {};

export const constants = { COPYFILE_EXCL: 1, F_OK: 0, R_OK: 4, W_OK: 2 };

export const promises = { stat, lstat: stat, readFile, writeFile, access, mkdir, readdir, realpath, rm, rename, copyFile, open, chmod };

// ── 설정 파일 (localStorage) ────────────────────────────────────────

const storageKey = (filePath) => {
  const target = normalizePath(filePath);
  if (!`${target}/`.startsWith(USER_DATA)) throw fsError("EACCES", "웹판에서는 이 파일을 바로 읽고 쓸 수 없어요.");
  return STORAGE_PREFIX + target;
};

export const readFileSync = (filePath, options) => {
  const value = localStorage.getItem(storageKey(filePath));
  if (value === null) throw fsError("ENOENT", `파일을 찾지 못했어요: ${filePath}`);
  return encodingOf(options) ? value : Buffer.from(value);
};
export const writeFileSync = (filePath, data) => {
  localStorage.setItem(storageKey(filePath), typeof data === "string" ? data : toBytes(data).toString("utf8"));
};
export const existsSync = (filePath) => {
  try {
    return localStorage.getItem(storageKey(filePath)) !== null;
  } catch {
    return false;
  }
};
export const mkdirSync = () => {};
export const rmSync = (filePath) => {
  try {
    localStorage.removeItem(storageKey(filePath));
  } catch {
    // 지울 것이 없다
  }
};

export default { promises, constants, readFileSync, writeFileSync, existsSync, mkdirSync, rmSync };
