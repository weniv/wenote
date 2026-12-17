// AI가 "이 폴더를 보게 해 달라"고 부탁할 때(MCP 도구 request_folder_access) 앱이 하는 일.
// 사용자에게 묻고, 허락하면 AI가 볼 노트 폴더(settings.json의 aiFolders)에 더한다. 사용자가 허락하지 않으면 절대 더하지 않는다.
// Electron 없이 동작한다: 묻는 창(confirm)과 설정 읽고 쓰기는 main.cjs가 넣어 준다.
const fs = require("node:fs");
const path = require("node:path");

const caseless = process.platform === "win32" || process.platform === "darwin";
const comparable = (filePath) => (caseless ? path.resolve(filePath).toLowerCase() : path.resolve(filePath));
// AI가 적어 보낸 까닭은 묻는 창에 그대로 보이므로 짧게 자른다
const MAX_REASON = 300;

/** folder가 folders 중 하나이거나 그 안에 있는지 */
const isCovered = (folder, folders) =>
  folders.some((dir) => {
    if (typeof dir !== "string" || !dir) return false;
    const relative = path.relative(comparable(dir), comparable(folder));
    return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
  });

const cleanReason = (reason) => {
  const text = typeof reason === "string" ? reason.replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, "").trim() : "";
  return text.length > MAX_REASON ? `${text.slice(0, MAX_REASON)}…` : text;
};

/**
 * @param {object} options
 * @param {() => string[]} options.getFolders 지금 AI가 볼 노트 폴더
 * @param {(folders: string[]) => void} options.setFolders
 * @param {(request: { folder: string, reason: string }) => Promise<boolean>} options.confirm 사용자에게 묻는다. 허락하면 true
 * @param {(folder: string) => void} [options.onGranted]
 */
const createFolderAccess = ({ getFolders, setFolders, confirm, onGranted }) => {
  // 묻는 창은 한 번에 하나만 띄운다
  let queue = Promise.resolve();

  const handle = async ({ folder, reason } = {}) => {
    if (typeof folder !== "string" || !path.isAbsolute(folder)) throw new Error("폴더의 절대 경로가 필요해요.");
    const target = path.resolve(folder);
    let stat;
    try {
      stat = fs.statSync(target);
    } catch {
      throw new Error(`'${target}' 폴더가 없어요.`);
    }
    if (!stat.isDirectory()) throw new Error(`'${target}'은(는) 폴더가 아니에요.`);
    if (path.parse(target).root === target) throw new Error("드라이브 전체(맨 위 폴더)는 AI에게 줄 수 없어요. 문서가 있는 폴더를 주세요.");
    if (isCovered(target, getFolders() || [])) return { status: "already", folder: target };
    const allowed = await confirm({ folder: target, reason: cleanReason(reason) });
    if (allowed !== true) return { status: "denied", folder: target };
    // 묻는 동안 사용자가 메뉴에서 폴더를 바꿨을 수 있다. 지금 목록에 더한다.
    const current = getFolders() || [];
    if (!isCovered(target, current)) setFolders([...current, target]);
    onGranted?.(target);
    return { status: "granted", folder: target };
  };

  return {
    request(params) {
      const run = queue.then(() => handle(params));
      queue = run.catch(() => {});
      return run;
    },
  };
};

module.exports = { cleanReason, createFolderAccess, isCovered };
