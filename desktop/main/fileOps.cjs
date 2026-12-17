// 사이드바의 파일 다루기: 새 폴더, 문서 복제, 지우기 살펴보기. 데스크톱(main.cjs)과 웹판(shell/main.js, node:fs 대용)이 함께 쓴다.
// 이름 바꾸기·끌어 옮기기는 링크를 고쳐야 하므로 renameDocument.cjs가 맡는다.
// 사용자 파일이므로 잃는 것이 없는 쪽으로 한다: 복제는 바이트 그대로 새 이름에, 지우기는 무엇이 사라지는지 먼저 센다.
const fs = require("node:fs");
const path = require("node:path");
const { pageFileStem, subpageDir } = require("./subpages.cjs");
const { isDocumentPath, isMarkdownPath } = require("./textFile.cjs");
const { SKIP_DIRS } = require("./folderTree.cjs");

const exists = (filePath) => fs.promises.access(filePath).then(() => true, () => false);

/** 같은 이름이 있으면 " 2", " 3"을 붙인 자리 */
const availablePath = async (dir, stem, ext = "") => {
  for (let index = 1; ; index += 1) {
    const candidate = path.join(dir, `${index > 1 ? `${stem} ${index}` : stem}${ext}`);
    if (!(await exists(candidate))) return candidate;
  }
};

/** dir 안에 새 폴더를 만든다 (파일 이름에 쓸 수 없는 글자는 -로). 만든 경로 */
const createFolder = async (dir, name) => {
  const stem = String(name || "").trim() ? pageFileStem(name) : "새 폴더";
  const target = await availablePath(dir, stem);
  await fs.promises.mkdir(target);
  return target;
};

/** 문서를 같은 폴더에 '이름 복사본'으로 복제한다 (바이트 그대로, 하위 문서 폴더는 복제하지 않는다). 만든 경로 */
const duplicateDocument = async (filePath) => {
  const ext = path.extname(filePath);
  const stem = path.basename(filePath, ext);
  const target = await availablePath(path.dirname(filePath), `${stem} 복사본`, ext);
  await fs.promises.copyFile(filePath, target, fs.constants.COPYFILE_EXCL);
  return target;
};

// 폴더 안을 셀 때 살펴볼 항목 수 상한 (넘으면 "이상"으로 알린다)
const COUNT_LIMIT = 20000;

/** 폴더 안의 파일·폴더 수 (모두 세지 못했으면 truncated) */
const countEntries = async (dir) => {
  let files = 0;
  let folders = 0;
  const queue = [dir];
  while (queue.length) {
    const current = queue.shift();
    let entries;
    try {
      entries = await fs.promises.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (files + folders >= COUNT_LIMIT) return { files, folders, truncated: true };
      if (entry.isDirectory()) {
        folders += 1;
        queue.push(path.join(current, entry.name));
      } else files += 1;
    }
  }
  return { files, folders, truncated: false };
};

/**
 * 지우기 전에 살펴본다 (아직 지우지 않는다).
 * - 폴더: 안에 든 파일·폴더 수
 * - 문서: 하위 문서 폴더(노트.md 옆 노트/)가 있으면 그 이름. 하위 문서는 지우지 않고 그대로 둔다 (잃는 것이 없게)
 * @returns {Promise<{ kind: "file"|"folder", path: string, files?: number, folders?: number, truncated?: boolean, subpageFolder?: string|null } | { error: string }>}
 */
const planDelete = async (target) => {
  const resolved = path.resolve(target);
  const stat = await fs.promises.stat(resolved).catch(() => null);
  if (!stat) return { error: "찾지 못했어요. 이미 옮겼거나 지웠을 수 있어요." };
  if (stat.isDirectory()) return { kind: "folder", path: resolved, ...(await countEntries(resolved)) };
  const folder = isMarkdownPath(resolved) ? subpageDir(resolved) : null;
  const hasFolder = folder && (await fs.promises.stat(folder).catch(() => null))?.isDirectory();
  return { kind: "file", path: resolved, subpageFolder: hasFolder ? folder : null };
};

// 빠르게 열기 목록에 넣을 문서 수 상한
const DOCUMENT_LIMIT = 5000;

/**
 * 빠르게 열기·노트 링크 고르기: root 아래 문서(.md·HTML·SVG) 목록. 숨은 폴더와 사이드바가 건너뛰는 폴더(node_modules 등)는 뺀다.
 * @returns {Promise<{ files: { path: string, rel: string }[], truncated: boolean }>} rel은 root 기준 / 경로
 */
const listDocumentsUnder = async (root, { limit = DOCUMENT_LIMIT } = {}) => {
  const files = [];
  const queue = [root];
  while (queue.length) {
    const current = queue.shift();
    let entries;
    try {
      entries = await fs.promises.readdir(current, { withFileTypes: true });
    } catch {
      continue;
    }
    entries.sort((a, b) => a.name.localeCompare(b.name, "ko"));
    for (const entry of entries) {
      if (entry.name.startsWith(".")) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIRS.has(entry.name)) queue.push(full);
      } else if (isDocumentPath(full)) {
        if (files.length >= limit) return { files, truncated: true };
        files.push({ path: full, rel: path.relative(root, full).split(path.sep).join("/") });
      }
    }
  }
  return { files, truncated: false };
};

module.exports = { availablePath, countEntries, createFolder, duplicateDocument, listDocumentsUnder, planDelete };
