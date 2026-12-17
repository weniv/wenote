// 문서 이름 바꾸기 (사이드바에서 오른쪽 클릭 → 이름 바꾸기): 문서와 그 하위 문서 폴더의 이름을 바꾸고,
// 보고 있는 폴더 안 마크다운 문서에서 그 문서(와 하위 문서)를 가리키는 링크를 새 이름으로 고친다.
//
// 사용자 파일을 고치므로 조심한다.
// - 링크 주소만 고치고 나머지 글자는 그대로 둔다. 애매하면(코드인지 링크인지) 고치지 않는다.
// - 코드 블록(들여 쓴 것·인용 안의 것 포함)·인라인 코드·<pre>/<script>/<style>/주석 블록 안은 링크가 아니다.
// - 다시 저장하면 글자가 바뀔 파일(예전 인코딩, 읽지 못한 글자, 줄바꿈이 섞인 파일)은 고치지 않고 알린다.
// - 인터넷 주소, #제목 링크, 절대 경로는 바꾸지 않는다.
// 메인 프로세스는 node_modules 없이 포장되므로 마크다운 파서(remark) 대신 이 파일의 작은 읽개를 쓴다.
const fs = require("node:fs");
const path = require("node:path");
const { decodeBytes, isMarkdownPath, readTextFile, writeTextFile } = require("./textFile.cjs");
const { pageFileStem, subpageDir } = require("./subpages.cjs");

const isCaseInsensitive = process.platform === "win32" || process.platform === "darwin";
const comparable = (filePath) => {
  const resolved = path.resolve(filePath);
  return isCaseInsensitive ? resolved.toLowerCase() : resolved;
};
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;
const WINDOWS_ABSOLUTE = /^[a-z]:[\\/]/i;
// 한 번에 살펴볼 문서 수
const MAX_FILES = 3000;

// 마크다운 링크 주소에 그대로 쓰면 문법이 깨지는 글자만 인코딩한다 (subpages.cjs와 같은 규칙, 한글은 그대로)
const encodeHrefSegment = (segment) =>
  segment.replace(/[%\s()<>[\]#?]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);

/**
 * 주소 하나를 새 자리로. 바꿀 것이 아니면 null.
 * @param {string} href 문서에 적힌 주소 (<…>로 감싼 것은 감싸개를 뺀 것)
 * @param {string} oldDir 이 주소를 적은 문서의 (이름 바꾸기 전) 폴더
 * @param {string} newDir 이 주소를 적은 문서의 (이름 바꾼 뒤) 폴더
 * @param {(filePath: string) => string|null} mapPath 옛 경로 → 새 경로 (바뀌지 않으면 null)
 * @param {boolean} angle <…>로 감싼 주소인지 (그러면 빈칸을 인코딩하지 않는다)
 */
const rewriteHref = (href, oldDir, newDir, mapPath, angle = false) => {
  if (!href || href.startsWith("#") || href.startsWith("//") || href.startsWith("/")) return null;
  if (SCHEME.test(href) || WINDOWS_ABSOLUTE.test(href)) return null;
  const cut = href.search(/[?#]/);
  const pathPart = cut < 0 ? href : href.slice(0, cut);
  const suffix = cut < 0 ? "" : href.slice(cut);
  let decoded = pathPart;
  try {
    decoded = decodeURIComponent(pathPart);
  } catch {
    // 잘못 인코딩된 주소는 글자 그대로 본다
  }
  const target = mapPath(path.resolve(oldDir, decoded));
  // 주소를 적은 문서만 옮겨진 경우(하위 문서 폴더 안 문서가 바깥 문서를 가리킴)도 다시 계산한다
  const destination = target || (comparable(oldDir) !== comparable(newDir) ? path.resolve(oldDir, decoded) : null);
  if (!destination) return null;
  const relativePath = path.relative(newDir, destination);
  // 가리키는 곳의 상대 경로가 그대로면 적힌 모양(인코딩·./ 등)을 그대로 둔다
  if (relativePath === path.normalize(decoded).replace(/[\\/]+$/, "")) return null;
  const encoded = relativePath
    .split(path.sep)
    .map((segment) => (angle ? segment : encodeHrefSegment(segment)))
    .join("/");
  const trailing = /[\\/]$/.test(pathPart) ? "/" : "";
  const next = `${pathPart.startsWith("./") && !encoded.startsWith("..") ? "./" : ""}${encoded}${trailing}${suffix}`;
  return next === href ? null : next;
};

// ── 링크 찾기 ──────────────────────────────────────────────────────

/** 줄 앞의 인용 표시(>)와 들여쓰기를 뗀 나머지 */
const stripContainers = (line) => line.replace(/^(?:[ \t]*>)*[ \t]*/, "");
const FENCE_OPEN = /^(`{3,}|~{3,})(.*)$/;
const HTML_BLOCK = [
  { open: /^<(pre|script|style|textarea)\b/i, close: (match) => new RegExp(`</${match[1]}\\s*>`, "i") },
  { open: /^<!--/, close: () => /-->/ },
];
// 참조 정의: [이름]: 주소 "제목"  (줄 전체가 이 모양일 때만)
const REFERENCE = /^( {0,3}(?:>[ \t]?)*[ \t]*\[(?:[^\]\\\n]|\\.)+\]:[ \t]*)(<[^>\n]*>|[^\s<]+)([ \t]+(?:"[^"\n]*"|'[^'\n]*'|\([^)\n]*\)))?[ \t]*$/;

/** text[start]가 백틱 줄이면 같은 길이의 닫는 백틱 줄 바로 뒤 자리. 짝이 없으면 -1 */
const skipCodeSpan = (text, start) => {
  let run = 0;
  while (text[start + run] === "`") run += 1;
  let index = start + run;
  while (index < text.length) {
    if (text[index] === "`") {
      let close = 0;
      while (text[index + close] === "`") close += 1;
      if (close === run) return index + close;
      index += close;
    } else index += 1;
  }
  return -1;
};

/** text[open]이 [일 때 짝이 되는 ]의 자리 (중첩·이스케이프·인라인 코드를 센다). 없으면 -1 */
const matchBracket = (text, open) => {
  let depth = 0;
  for (let index = open; index < text.length; index += 1) {
    const char = text[index];
    if (char === "\\") index += 1;
    else if (char === "`") {
      const after = skipCodeSpan(text, index);
      if (after < 0) return -1;
      index = after - 1;
    } else if (char === "[") depth += 1;
    else if (char === "]") {
      depth -= 1;
      if (depth === 0) return index;
    }
  }
  return -1;
};

/** text[open]이 (일 때 링크 주소의 자리 { start, end } 와 닫는 )의 자리. 링크 모양이 아니면 null */
const parseDestination = (text, open) => {
  let index = open + 1;
  while (text[index] === " " || text[index] === "\t") index += 1;
  let start = index;
  let end;
  if (text[index] === "<") {
    const close = text.indexOf(">", index);
    if (close < 0 || text.slice(index, close).includes("\n")) return null;
    end = close + 1;
  } else {
    let depth = 0;
    while (index < text.length) {
      const char = text[index];
      if (char === "\\") index += 2;
      else if (/\s/.test(char)) break;
      else if (char === "(") {
        depth += 1;
        index += 1;
      } else if (char === ")") {
        if (depth === 0) break;
        depth -= 1;
        index += 1;
      } else index += 1;
    }
    end = index;
  }
  index = end;
  // 제목 ("…", '…', (…))
  const rest = /^[ \t]*(?:("[^"\n]*"|'[^'\n]*'|\([^)\n]*\))[ \t]*)?\)/.exec(text.slice(index));
  if (!rest) return null;
  return { start, end, close: index + rest[0].length - 1 };
};

/**
 * 한 줄(코드 바깥)의 링크 주소 자리들 [{ start, end }] (줄 안 글자 위치).
 * [글](주소), ![그림](주소), [![그림](a)](b)처럼 겹친 것도 찾는다.
 */
const inlineDestinations = (line) => {
  const found = [];
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === "\\") {
      index += 1;
      continue;
    }
    if (char === "`") {
      const after = skipCodeSpan(line, index);
      if (after < 0) {
        while (line[index + 1] === "`") index += 1;
        continue;
      }
      index = after - 1;
      continue;
    }
    if (char !== "[") continue;
    const close = matchBracket(line, index);
    if (close < 0 || line[close + 1] !== "(") continue;
    const destination = parseDestination(line, close + 1);
    if (destination && destination.end > destination.start) found.push({ start: destination.start, end: destination.end });
    // 대괄호 안(겹친 그림 링크)도 계속 찾는다. 주소 부분은 건너뛴다.
  }
  return found;
};

/**
 * 마크다운에서 링크 주소를 고친다. { text, count }
 * @param {string} markdown
 * @param {string} oldDir 이 문서의 (바꾸기 전) 폴더
 * @param {string} newDir 이 문서의 (바꾼 뒤) 폴더
 * @param {(filePath: string) => string|null} mapPath
 */
const rewriteLinks = (markdown, oldDir, newDir, mapPath) => {
  let count = 0;
  const fix = (raw) => {
    const angle = raw.startsWith("<") && raw.endsWith(">");
    const inner = angle ? raw.slice(1, -1) : raw;
    const next = rewriteHref(inner, oldDir, newDir, mapPath, angle);
    if (next === null) return raw;
    count += 1;
    return angle ? `<${next}>` : next;
  };
  let fence = null;
  let html = null;
  let previousBlank = true;
  let inList = false;
  const lines = markdown.split("\n").map((line) => {
    const content = stripContainers(line);
    const blank = !content.trim();
    try {
      // 코드 펜스 안 (들여 쓴 펜스·인용 안 펜스 포함)
      if (fence) {
        const closing = FENCE_OPEN.exec(content);
        if (closing && closing[1][0] === fence[0] && closing[1].length >= fence.length && !closing[2].trim()) fence = null;
        return line;
      }
      const opening = FENCE_OPEN.exec(content);
      // ```글``` 처럼 같은 줄에 백틱이 또 있으면 펜스가 아니라 인라인 코드다
      if (opening && !(opening[1][0] === "`" && opening[2].includes("`"))) {
        fence = opening[1];
        return line;
      }
      // HTML 덩어리 (<pre>, <script>, <style>, <textarea>, 주석)
      if (html) {
        if (html.test(line)) html = null;
        return line;
      }
      for (const block of HTML_BLOCK) {
        const match = block.open.exec(content);
        if (match) {
          const close = block.close(match);
          if (!close.test(line.slice(line.indexOf(match[0]) + match[0].length))) html = close;
          return line;
        }
      }
      // 들여 쓴 코드 (빈 줄 뒤 4칸 이상, 목록 안이 아닐 때). 목록 안이면 글일 수 있어 아래에서 링크를 본다.
      if (!blank && previousBlank && !inList && /^(?: {4}|\t)/.test(line)) return line;
      if (/^ {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]/.test(line)) inList = true;
      else if (!blank && previousBlank && !/^[ \t]/.test(line)) inList = false;
      const reference = REFERENCE.exec(line);
      if (reference) return `${reference[1]}${fix(reference[2])}${line.slice(reference[1].length + reference[2].length)}`;
      const spots = inlineDestinations(line);
      let result = line;
      for (let index = spots.length - 1; index >= 0; index -= 1) {
        const { start, end } = spots[index];
        result = `${result.slice(0, start)}${fix(line.slice(start, end))}${result.slice(end)}`;
      }
      return result;
    } finally {
      previousBlank = blank;
    }
  });
  return { text: lines.join("\n"), count };
};

// ── 문서 찾기 ──────────────────────────────────────────────────────

const SKIP_DIRS = new Set(["node_modules", "images", "dist", "build", "release"]);
/** 폴더 아래 마크다운 문서 (숨은 폴더·바로가기는 건너뛴다. skipBig이면 큰 폴더도). { files, truncated } */
const markdownFilesUnder = async (root, { skipBig = true, limit = MAX_FILES } = {}) => {
  const files = [];
  const queue = [root];
  let truncated = false;
  while (queue.length) {
    const dir = queue.shift();
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!skipBig || !SKIP_DIRS.has(entry.name)) queue.push(full);
      } else if (entry.isFile() && isMarkdownPath(full)) {
        if (files.length >= limit) truncated = true;
        else files.push(full);
      }
    }
  }
  return { files, truncated };
};

const exists = (filePath) => fs.promises.access(filePath).then(() => true, () => false);

/**
 * 다시 저장해도 글자가 그대로인 파일인지. 예전 인코딩(EUC-KR)·읽지 못한 글자가 있으면 다시 쓸 때 바뀌고,
 * 줄바꿈(CRLF·LF)이 섞여 있으면 한 가지로 맞춰지므로 고치지 않는다. { content, format } | { reason }
 */
const readRewritable = async (file) => {
  const bytes = await fs.promises.readFile(file);
  const decoded = decodeBytes(bytes);
  if (decoded.notice) return { reason: "인코딩" };
  // 줄바꿈을 맞추기 전의 글 (decodeBytes는 \n으로 맞춘다)
  const encoding = decoded.format.encoding;
  const raw = encoding ? new TextDecoder(encoding).decode(bytes.subarray(2)) : new TextDecoder("utf-8").decode(bytes);
  if (raw.includes("\r\n") && /(^|[^\r])\n/.test(raw)) return { reason: "줄바꿈" };
  return decoded;
};

/** 옛 경로 → 새 경로 (문서 자신과 하위 문서 폴더 안). 바뀌지 않으면 null */
const createPathMap = (from, to, folderFrom, folderTo) => (filePath) => {
  const key = comparable(filePath);
  if (key === comparable(from)) return to;
  if (folderFrom) {
    const base = comparable(folderFrom);
    if (key === base) return folderTo;
    if (key.startsWith(base + path.sep)) return path.join(folderTo, path.resolve(filePath).slice(path.resolve(folderFrom).length + 1));
  }
  return null;
};

/**
 * 옮기기 계획 (이름 바꾸기와 끌어 옮기기가 함께 쓴다): from(문서 또는 폴더)을 to로 옮길 때 무엇이 바뀌는지 미리 본다.
 * 문서면 하위 문서 폴더(노트.md 옆 노트/)도 함께 옮기고, 폴더면 그 안의 모든 것이 함께 간다.
 * 링크를 고치는 범위는 같다: scopeRoot(사이드바의 작업 폴더) 아래 마크다운 문서와, 옮기는 것 안의 문서.
 * @returns {Promise<{ from, to, folderFrom, folderTo, isFolder, edits: { file, newFile, count }[], skipped: { file, reason }[], truncated: boolean } | { error: string }>}
 */
const planRelocate = async ({ from: fromPath, to: toPath, scopeRoot }) => {
  const from = path.resolve(fromPath);
  const to = path.resolve(toPath);
  const stat = await fs.promises.stat(from).catch(() => null);
  if (!stat || (!stat.isFile() && !stat.isDirectory())) return { error: "문서를 찾지 못했어요." };
  const isFolder = stat.isDirectory();
  if (comparable(to) === comparable(from) && path.basename(to) === path.basename(from)) return { error: "이름이 같아요." };
  // 문서의 하위 문서 폴더(노트.md 옆 노트/)만 따로 바꾸면 문서와 떨어진다. 문서를 바꾸면 폴더가 따라온다
  if (isFolder && (await fs.promises.stat(`${from}.md`).catch(() => null))?.isFile()) {
    return { error: `이 폴더는 '${path.basename(from)}.md'의 하위 문서 폴더예요. 그 문서의 이름을 바꾸거나 옮기면 폴더도 함께 바뀌어요.` };
  }
  if (isFolder && comparable(to).startsWith(comparable(from) + path.sep)) return { error: "폴더를 그 안으로 옮길 수 없어요." };
  // 폴더 이름이 옆 문서(X.md)와 같아지면 상관없던 폴더가 그 문서의 하위 문서 폴더로 묶인다
  if (isFolder && (await fs.promises.stat(`${to}.md`).catch(() => null))?.isFile()) {
    return { error: `'${path.basename(to)}.md' 옆에 같은 이름의 폴더를 두면 그 문서의 하위 문서 폴더로 묶여요. 다른 이름을 골라 주세요.` };
  }
  // 대소문자만 바꾸는 경우(Windows·Mac)는 같은 파일이므로 있는지 묻지 않는다
  if (comparable(to) !== comparable(from) && (await exists(to))) return { error: `'${path.basename(to)}'이(가) 이미 있어요.` };
  let folderFrom = null;
  let folderTo = null;
  if (isFolder) {
    folderFrom = from;
    folderTo = to;
  } else if (isMarkdownPath(from)) {
    // 하위 문서 폴더(노트.md 옆 노트/)도 함께
    const candidate = subpageDir(from);
    if ((await fs.promises.stat(candidate).catch(() => null))?.isDirectory()) {
      folderFrom = candidate;
      folderTo = subpageDir(to);
      // 자기 하위 문서 폴더 안으로 옮기면 폴더를 자기 안으로 옮기게 된다 (웹판은 끝없이 복사했다)
      if (comparable(to).startsWith(comparable(folderFrom) + path.sep) || comparable(folderTo).startsWith(comparable(folderFrom) + path.sep)) {
        return { error: `'${path.basename(from)}'을(를) 자기 하위 문서 폴더 안으로는 옮길 수 없어요.` };
      }
      if (comparable(folderTo) !== comparable(folderFrom) && (await exists(folderTo))) {
        return { error: `하위 문서 폴더 '${path.basename(folderTo)}'이(가) 이미 있어요.` };
      }
    } else if ((await fs.promises.stat(subpageDir(to)).catch(() => null))?.isDirectory()) {
      // 새 자리에 같은 이름 폴더가 있으면 상관없던 그 폴더가 이 문서의 하위 문서 폴더로 묶인다
      return { error: `'${path.basename(subpageDir(to))}' 폴더가 이미 있어서, 옮기면 이 문서의 하위 문서 폴더로 묶여요. 다른 이름이나 다른 자리를 골라 주세요.` };
    }
  }
  const mapPath = createPathMap(from, to, folderFrom, folderTo);
  const scope = await markdownFilesUnder(path.resolve(scopeRoot));
  // 옮기는 폴더(하위 문서 폴더) 안은 이름이 build·images 같아도, 보고 있는 폴더 밖이어도 늘 본다
  const inner = folderFrom ? await markdownFilesUnder(folderFrom, { skipBig: false }) : { files: [], truncated: false };
  const seen = new Set();
  const files = [...scope.files, ...inner.files, ...(isFolder ? [] : [from])].filter((file) => {
    const key = comparable(file);
    if (seen.has(key) || !isMarkdownPath(file)) return false;
    seen.add(key);
    return true;
  });
  const edits = [];
  const skipped = [];
  for (const file of files) {
    let content;
    try {
      ({ content } = await readTextFile(file));
    } catch {
      continue;
    }
    const newFile = mapPath(file) || file;
    const { count } = rewriteLinks(content, path.dirname(file), path.dirname(newFile), mapPath);
    if (!count) continue;
    const check = await readRewritable(file).catch(() => ({ reason: "읽기" }));
    if (check.reason) skipped.push({ file, reason: check.reason });
    else edits.push({ file, newFile, count });
  }
  return { from, to, folderFrom, folderTo, isFolder, edits, skipped, truncated: scope.truncated || inner.truncated };
};

/**
 * 이름 바꾸기 계획: 무엇이 바뀌는지 미리 본다 (파일은 아직 건드리지 않는다).
 * @param {{ filePath: string, name: string, scopeRoot: string }} options
 *   filePath: 문서 또는 폴더. scopeRoot: 이 폴더 아래 마크다운 문서의 링크를 고친다 (사이드바의 작업 폴더). 하위 문서 폴더 안은 늘 본다.
 */
const planRename = async ({ filePath, name, scopeRoot }) => {
  const from = path.resolve(filePath);
  const stat = await fs.promises.stat(from).catch(() => null);
  if (!stat) return { error: "문서를 찾지 못했어요." };
  const ext = stat.isDirectory() ? "" : path.extname(from);
  const stem = pageFileStem(name);
  return planRelocate({ from, to: path.join(path.dirname(from), `${stem}${ext}`), scopeRoot });
};

/**
 * 끌어 옮기기 계획: 문서·폴더를 destDir 폴더 안으로 (이름은 그대로).
 * @param {{ filePath: string, destDir: string, scopeRoot: string }} options
 */
const planMove = async ({ filePath, destDir, scopeRoot }) => {
  const from = path.resolve(filePath);
  const dest = path.resolve(destDir);
  if (comparable(path.dirname(from)) === comparable(dest)) return { error: "이미 이 폴더에 있어요." };
  if (!(await fs.promises.stat(dest).catch(() => null))?.isDirectory()) return { error: "옮길 폴더를 찾지 못했어요." };
  return planRelocate({ from, to: path.join(dest, path.basename(from)), scopeRoot });
};

/**
 * 계획대로 이름을 바꾸고 링크를 고친다. 링크를 고칠 문서는 이름을 바꾸기 전에 읽어 두었다가, 바꾼 뒤의 자리에 쓴다.
 * 계획한 뒤에 같은 이름이 생겼거나 파일이 바뀌어 다시 쓰면 안 되는 모양이 되었으면 그만둔다.
 * @returns {Promise<{ to: string, updated: number, failed: string[] }>}
 */
const applyRename = async (plan) => {
  // 계획한 뒤에 같은 이름의 파일·폴더가 생겼으면 그만둔다 (rename은 있는 파일을 덮어쓴다)
  if (comparable(plan.to) !== comparable(plan.from) && (await exists(plan.to))) {
    throw Object.assign(new Error(`'${path.basename(plan.to)}'이(가) 이미 있어요.`), { code: "EEXIST" });
  }
  if (plan.folderFrom && !plan.isFolder && comparable(plan.folderTo) !== comparable(plan.folderFrom) && (await exists(plan.folderTo))) {
    throw Object.assign(new Error(`하위 문서 폴더 '${path.basename(plan.folderTo)}'이(가) 이미 있어요.`), { code: "EEXIST" });
  }
  const mapPath = createPathMap(plan.from, plan.to, plan.folderFrom, plan.folderTo);
  // 고칠 내용을 먼저 만든다 (이름을 바꾸면 옛 자리에서 읽을 수 없다)
  const writes = [];
  const failed = [];
  for (const edit of plan.edits) {
    const check = await readRewritable(edit.file).catch(() => ({ reason: "읽기" }));
    if (check.reason) {
      failed.push(edit.newFile);
      continue;
    }
    const { text } = rewriteLinks(check.content, path.dirname(edit.file), path.dirname(edit.newFile), mapPath);
    writes.push({ file: edit.newFile, text, format: check.format });
  }
  await fs.promises.rename(plan.from, plan.to);
  if (plan.folderFrom && !plan.isFolder) {
    try {
      await fs.promises.rename(plan.folderFrom, plan.folderTo);
    } catch (error) {
      // 폴더를 바꾸지 못했으면 문서 이름도 되돌린다 (링크와 폴더가 어긋나지 않게)
      await fs.promises.rename(plan.to, plan.from).catch(() => {});
      throw error;
    }
  }
  let updated = 0;
  for (const write of writes) {
    try {
      await writeTextFile(write.file, write.text, write.format);
      updated += 1;
    } catch {
      failed.push(write.file);
    }
  }
  return { to: plan.to, updated, failed };
};

module.exports = { applyRename, createPathMap, planMove, planRelocate, planRename, rewriteHref, rewriteLinks };
