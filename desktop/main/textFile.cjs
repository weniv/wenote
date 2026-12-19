// 마크다운 파일 읽기·쓰기. 편집기에는 줄바꿈을 \n으로 맞춰 넘기고, 저장할 때 원래 줄바꿈·BOM·인코딩으로 되돌린다.
// 고치지 않고 저장하면 원래 파일과 한 바이트도 다르지 않게 하려는 것이다. 줄바꿈이 섞인 파일도 고치지 않은 줄은 원래 줄바꿈을 지킨다.
// 인코딩: UTF-8(기본)과 UTF-16(BOM이 있는 파일, 메모장의 "유니코드")은 그 인코딩 그대로 저장한다.
// 예전 한국어 파일(EUC-KR·CP949)은 읽을 수는 있지만 그 인코딩으로 쓸 방법이 없어 UTF-8로 저장한다 (열 때 알린다).
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { execFile } = require("node:child_process");

const BOM = "﻿";
// 이보다 큰 파일은 편집기로 열지 않는다
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MARKDOWN_EXTENSIONS = [".md", ".markdown", ".mdown", ".mkd", ".txt"];
const HTML_EXTENSIONS = [".html", ".htm"];
const SVG_EXTENSIONS = [".svg"];

const isMarkdownPath = (filePath) => MARKDOWN_EXTENSIONS.includes(path.extname(filePath).toLowerCase());
const isHtmlPath = (filePath) => HTML_EXTENSIONS.includes(path.extname(filePath).toLowerCase());
const isSvgPath = (filePath) => SVG_EXTENSIONS.includes(path.extname(filePath).toLowerCase());
/** wenote가 여는 문서 (마크다운·HTML·SVG) */
const isDocumentPath = (filePath) => isMarkdownPath(filePath) || isHtmlPath(filePath) || isSvgPath(filePath);
/** @returns {"html"|"svg"|"markdown"} 그 밖의 확장자는 마크다운(글자)으로 연다 */
const documentKind = (filePath) => {
  if (!filePath) return "markdown";
  if (isHtmlPath(filePath)) return "html";
  return isSvgPath(filePath) ? "svg" : "markdown";
};
/** 문서 종류마다 저장할 때 붙이는 확장자 */
const kindExtension = (kind) => ({ html: "html", svg: "svg" })[kind] || "md";

// 파일 → 새 HTML 문서·새 SVG 그림의 처음 내용
const NEW_DOCUMENT_CONTENT = {
  html: `<!DOCTYPE html>
<html lang="ko">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>제목 없음</title>
</head>
<body>
  <h1>제목 없음</h1>
  <p></p>
</body>
</html>
`,
  svg: `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300" viewBox="0 0 400 300">
  <rect x="0" y="0" width="400" height="300" rx="16" fill="#f3f5fa"/>
  <circle cx="200" cy="130" r="56" fill="#2e6ff2"/>
  <text x="200" y="240" font-size="24" text-anchor="middle" fill="#121314">새 그림</text>
</svg>
`,
};
const newDocumentContent = (kind) => NEW_DOCUMENT_CONTENT[kind] ?? "";

/**
 * 새 문서의 자동 보관 이름. HTML·SVG는 앞에 종류를 붙여, 저장하지 않고 꺼진 뒤 다시 켤 때 같은 종류로 되살린다 (untitledKind).
 * 마크다운은 예전처럼 이름만 쓴다.
 */
const untitledIdFor = (kind, id) => (kind === "html" || kind === "svg" ? `${kind}-${id}` : id);
const untitledKind = (untitledId) => /^(html|svg)-/.exec(String(untitledId || ""))?.[1] || "markdown";

/**
 * 파일 내용을 편집기용 본문과 저장 형식으로 나눈다.
 * 줄바꿈이 섞인 파일(한글·워드에서 옮긴 문서에 흔하다)은 많은 쪽을 기본으로 삼고, 적은 쪽 줄바꿈을 쓴 줄을
 * format.mixed에 적어 둔다. 저장할 때 고치지 않은 줄은 원래 줄바꿈 그대로 쓴다 (encodeText).
 */
const decodeText = (raw) => {
  const bom = raw.startsWith(BOM);
  const text = bom ? raw.slice(1) : raw;
  const crlf = text.split("\r\n").length - 1;
  const lf = text.split("\n").length - 1 - crlf;
  const eol = crlf > 0 && crlf >= lf ? "\r\n" : "\n";
  const content = text.replace(/\r\n/g, "\n");
  const format = { eol, bom };
  if (crlf > 0 && lf > 0) {
    // 기본과 다른 줄바꿈으로 끝나는 줄 번호
    const other = [];
    const lines = text.split("\n");
    for (let index = 0; index < lines.length - 1; index += 1) {
      if (lines[index].endsWith("\r") !== (eol === "\r\n")) other.push(index);
    }
    format.mixed = { content, other };
  }
  return { content, format };
};

/** 섞인 줄바꿈: 원래 줄과 같은 줄은 원래 줄바꿈을, 새로 쓴 줄은 기본 줄바꿈을 쓴다 */
const encodeMixedLines = (normalized, { content, other }, eol) => {
  const minority = eol === "\r\n" ? "\n" : "\r\n";
  const before = content.split("\n");
  const after = normalized.split("\n");
  const endingOf = new Array(before.length).fill(eol);
  for (const index of other) endingOf[index] = minority;
  const endings = new Array(after.length).fill(eol);
  // 앞뒤로 같은 줄을 잇고, 가운데는 같은 내용의 원래 줄을 차례대로 찾아 잇는다
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) {
    endings[start] = endingOf[start];
    start += 1;
  }
  let endBefore = before.length - 1;
  let endAfter = after.length - 1;
  while (endBefore >= start && endAfter >= start && before[endBefore] === after[endAfter]) {
    endings[endAfter] = endingOf[endBefore];
    endBefore -= 1;
    endAfter -= 1;
  }
  const places = new Map();
  for (let index = start; index <= endBefore; index += 1) {
    if (!places.has(before[index])) places.set(before[index], []);
    places.get(before[index]).push(index);
  }
  // matchedTo[새 줄] = 짝지은 원래 줄 (앞뒤 같은 부분 포함)
  const matchedTo = new Array(after.length).fill(-1);
  for (let index = 0; index < start; index += 1) matchedTo[index] = index;
  for (let index = endAfter + 1; index < after.length; index += 1) matchedTo[index] = index - after.length + before.length;
  let cursor = start;
  for (let index = start; index <= endAfter; index += 1) {
    const list = places.get(after[index]);
    if (!list) continue;
    while (list.length && list[0] < cursor) list.shift();
    if (!list.length) continue;
    const found = list.shift();
    endings[index] = endingOf[found];
    matchedTo[index] = found;
    cursor = found + 1;
  }
  // 고친 줄 하나가 원래 줄 하나를 그대로 대신하면(앞뒤 줄이 짝지어져 있고 사이가 한 줄) 그 줄의 원래 줄바꿈을 쓴다
  for (let index = 0; index < after.length; index += 1) {
    if (matchedTo[index] >= 0) continue;
    const previous = index > 0 ? matchedTo[index - 1] : -1;
    const next = index < after.length - 1 ? matchedTo[index + 1] : before.length;
    if ((index === 0 || previous >= 0) && next >= 0 && next - previous === 2) endings[index] = endingOf[previous + 1];
  }
  let text = "";
  for (let index = 0; index < after.length; index += 1) text += index < after.length - 1 ? after[index] + endings[index] : after[index];
  return text;
};

/** 편집기 본문을 파일에 쓸 문자열로 되돌린다 */
const encodeText = (content, format = {}) => {
  const normalized = content.replace(/\r\n/g, "\n");
  const eol = format.eol === "\r\n" ? "\r\n" : "\n";
  let text;
  if (format.mixed?.content != null && Array.isArray(format.mixed.other)) text = encodeMixedLines(normalized, format.mixed, eol);
  else text = eol === "\r\n" ? normalized.replace(/\n/g, "\r\n") : normalized;
  return format.bom ? BOM + text : text;
};

/** 파일에 쓸 바이트. format.encoding이 UTF-16이면 그 바이트 순서로 쓴다 */
const encodeBytes = (content, format = {}) => {
  const text = encodeText(content, format);
  if (format.encoding === "utf-16le") return Buffer.from(text, "utf16le");
  if (format.encoding === "utf-16be") return Buffer.from(text, "utf16le").swap16();
  return Buffer.from(text, "utf8");
};

/**
 * 파일 바이트를 글자로 읽는다.
 * @returns {{ content: string, format: { eol: string, bom: boolean, encoding?: string, mixed?: object, legacy?: string, lossy?: boolean }, notice?: string }}
 *   notice: 원래 인코딩으로 저장할 수 없거나 읽지 못한 글자가 있을 때 사용자에게 알릴 말
 */
const decodeBytes = (bytes) => {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? "utf-16le" : bytes[0] === 0xfe && bytes[1] === 0xff ? "utf-16be" : null;
  if (utf16) {
    const decoded = decodeText(new TextDecoder(utf16).decode(bytes.subarray(2)));
    return { ...decoded, format: { ...decoded.format, bom: true, encoding: utf16 } };
  }
  // 글자 파일에는 NUL이 없다 (그림 같은 다른 파일을 잘못 연 경우)
  if (bytes.subarray(0, 8000).includes(0)) throw new Error("글자로 된 문서가 아니에요.");
  try {
    return decodeText(new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes));
  } catch {
    // UTF-8이 아니다: 예전 한국어 인코딩(EUC-KR·CP949)으로 읽어 본다
  }
  // format.legacy: 원래 인코딩으로 쓸 수 없어 UTF-8로 바뀐다. format.lossy: 읽지 못한 글자가 있어 저장하면 잃는다 (MCP는 고치지 않는다)
  const legacy = new TextDecoder("euc-kr").decode(bytes);
  if (!legacy.includes("�")) {
    const decoded = decodeText(legacy);
    return {
      ...decoded,
      format: { ...decoded.format, legacy: "euc-kr" },
      notice: "이 파일은 예전 한국어 인코딩(EUC-KR)이에요. 저장하면 UTF-8로 바뀌어요.",
    };
  }
  const decoded = decodeText(new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes));
  return {
    ...decoded,
    format: { ...decoded.format, lossy: true },
    notice: "이 파일에 읽지 못한 글자가 있어요(UTF-8이 아닌 인코딩). 저장하면 그 글자는 �로 바뀌어요.",
  };
};

const readTextFile = async (filePath) => {
  const stat = await fs.promises.stat(filePath);
  if (!stat.isFile()) throw new Error("파일이 아니에요.");
  if (stat.size > MAX_FILE_BYTES) throw new Error("20MB보다 큰 파일은 열 수 없어요.");
  const bytes = await fs.promises.readFile(filePath);
  return { ...decodeBytes(bytes), mtimeMs: stat.mtimeMs };
};

/** 디스크에 다 내려 쓴 뒤 닫는다 (바꿔 넣기 전에 정전이 나도 빈 파일이 남지 않게) */
const writeDurably = async (filePath, data, mode) => {
  const handle = await fs.promises.open(filePath, "w", mode);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
};

// rclone(WinFsp)으로 붙인 드라이브(위니브 드라이브 W: 등)는 있는 파일 위로의 rename을 Windows에는 성공이라 알리고
// 속으로는 캐시에서 실패한다. 그러면 몇 초 뒤 옛 내용이 서버에 올라가 저장이 되돌아간다(2026-11-23 W:에서 겪음).
// 그래서 NTFS·ReFS 로컬 디스크가 아닌 곳에서는 원본을 옆 이름으로 비킨 뒤 빈 자리로 rename한다(빈 자리로의 rename은 제대로 된다).
// 새 내용은 이미 임시 파일에 다 써 두었으므로, 두 번째 rename이 실패하면 비킨 원본을 되돌려 놓는다.
// 시험에서는 WENOTE_REPLACE_MODE=swap|rename으로 고정한다.
const LOCAL_ATOMIC_FORMATS = new Set(["NTFS", "REFS"]);
const replaceModes = new Map();
const replaceModeOf = (target) => {
  const forced = process.env.WENOTE_REPLACE_MODE;
  if (forced === "swap" || forced === "rename") return Promise.resolve(forced);
  if (process.platform !== "win32") return Promise.resolve("rename");
  const root = path.parse(path.resolve(target)).root;
  // UNC 경로(\\서버\공유\)는 드라이브 정보를 묻지 않고 안전한 쪽을 쓴다
  if (!/^[a-z]:\\$/i.test(root)) return Promise.resolve("swap");
  const key = root.toUpperCase();
  if (!replaceModes.has(key)) {
    replaceModes.set(
      key,
      new Promise((resolve) => {
        const script = `$d=[IO.DriveInfo]::new('${key}'); [string]$d.DriveType + '|' + $d.DriveFormat`;
        execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], { timeout: 5000, windowsHide: true }, (error, stdout) => {
          const [type, format] = String(stdout || "").trim().split("|");
          // 판별하지 못한 결과(오류·시간 초과)는 안전한 swap으로 쓰되 기억하지 않는다 (다음 저장 때 다시 묻는다)
          if (error || !type) replaceModes.delete(key);
          resolve(!error && type === "Fixed" && LOCAL_ATOMIC_FORMATS.has(String(format).toUpperCase()) ? "rename" : "swap");
        });
      }),
    );
  }
  return replaceModes.get(key);
};

const swapReplacing = async (from, to) => {
  // 원본을 비켜 놓고 새 파일을 옮기는 방식은 읽기 전용 속성을 거치지 않으므로, 먼저 쓸 수 있는지 본다
  const stat = await fs.promises.stat(to).catch(() => null);
  if (stat && !(stat.mode & 0o200)) throw Object.assign(new Error(`EPERM: read-only file, '${path.basename(to)}'`), { code: "EPERM" });
  const aside = path.join(path.dirname(to), `.wenote-${randomUUID()}.old`);
  let moved = false;
  try {
    await fs.promises.rename(to, aside);
    moved = true;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  try {
    await fs.promises.rename(from, to);
  } catch (error) {
    if (moved) await fs.promises.rename(aside, to).catch(() => {});
    throw error;
  }
  if (moved) await fs.promises.rm(aside, { force: true }).catch(() => {});
};

const replaceFile = async (from, to) => ((await replaceModeOf(to)) === "swap" ? swapReplacing(from, to) : fs.promises.rename(from, to));

// 임시 파일을 만들거나 바꿔 넣지 못할 때 원본에 바로 쓰는 오류 (동기화 폴더·권한·이름이 너무 긴 경우)
const DIRECT_WRITE_CODES = new Set(["EPERM", "EACCES", "EBUSY", "ENAMETOOLONG", "ENOENT"]);

/**
 * 임시 파일에 다 쓴 뒤 바꿔 넣는다. 쓰는 도중 꺼져도 원래 파일이 반쯤 지워지지 않는다.
 * 바로가기(심볼릭 링크)는 가리키는 파일에 쓰고, 원래 파일의 권한을 지킨다.
 * 임시 파일 이름은 원본 이름과 무관하게 짧게 둔다(이름이 190자쯤 되는 파일도 저장된다).
 */
const writeTextFile = async (filePath, content, format) => {
  const data = encodeBytes(content, format);
  const target = await fs.promises.realpath(filePath).catch(() => filePath);
  const mode = await fs.promises.stat(target).then((stat) => stat.mode & 0o777, () => undefined);
  const temp = path.join(path.dirname(target), `.wenote-${randomUUID()}.tmp`);
  try {
    await writeDurably(temp, data, mode);
    if (mode !== undefined) await fs.promises.chmod(temp, mode).catch(() => {});
    await replaceFile(temp, target);
  } catch (error) {
    await fs.promises.rm(temp, { force: true }).catch(() => {});
    // 클라우드 동기화 폴더처럼 바꿔 넣기를 막는 곳에서는 바로 쓴다
    if (!DIRECT_WRITE_CODES.has(error.code)) throw error;
    await fs.promises.writeFile(target, data);
  }
  const stat = await fs.promises.stat(target);
  return { mtimeMs: stat.mtimeMs };
};

module.exports = {
  MARKDOWN_EXTENSIONS,
  HTML_EXTENSIONS,
  SVG_EXTENSIONS,
  decodeBytes,
  decodeText,
  documentKind,
  encodeBytes,
  encodeText,
  isDocumentPath,
  isHtmlPath,
  isMarkdownPath,
  isSvgPath,
  kindExtension,
  newDocumentContent,
  readTextFile,
  replaceModeOf,
  untitledIdFor,
  untitledKind,
  writeTextFile,
};
