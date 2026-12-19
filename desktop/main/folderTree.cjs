// 사이드바 (renderer/sidebar): 작업 폴더의 문서와 하위 폴더를 한 단계씩 읽는다.
// 화면은 파일 시스템에 직접 닿지 않으므로 메인이 읽어 준다. 읽기만 하고 고치거나 지우지 않는다.
// 바로가기(심볼릭 링크·정션)는 따라가지 않는다 (끝없이 돌거나 엉뚱한 곳으로 가지 않게).
// 느린 네트워크 폴더에서도 앱 전체가 멈추지 않게 비동기로 읽는다 (메인 프로세스가 모든 창을 맡는다).
const fs = require("node:fs");
const path = require("node:path");
const { documentKind, isDocumentPath } = require("./textFile.cjs");

// 한 폴더에서 보여 줄 수 (넘으면 잘랐다고 알린다)
const MAX_ENTRIES = 500;
// 문서를 담는 폴더가 아닌 큰 폴더 (images/는 문서의 그림 폴더)
const SKIP_DIRS = new Set(["node_modules", "images", "dist", "build", "release", "__pycache__"]);

const collator = new Intl.Collator("ko", { numeric: true, sensitivity: "base" });
const byName = (a, b) => collator.compare(a.name, b.name);

/**
 * 폴더 하나의 목록. 폴더 먼저, 다음에 문서(마크다운·HTML), 각각 이름 순서(숫자는 크기 순서: 2 < 10).
 * 숨은 파일·폴더(.으로 시작)와 큰 폴더는 뺀다.
 * @param {string} dir 읽을 폴더 (절대 경로)
 * @returns {Promise<{ dir: string, name: string, parent: string|null, entries: { name: string, path: string, kind: "folder"|"file", docKind?: string }[], truncated: boolean } | { error: string }>}
 */
const listFolder = async (dir) => {
  if (typeof dir !== "string" || !path.isAbsolute(dir)) return { error: "폴더를 찾지 못했어요." };
  const target = path.resolve(dir);
  let dirents;
  try {
    dirents = await fs.promises.readdir(target, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT" || error.code === "ENOTDIR") return { error: "폴더를 찾지 못했어요." };
    return { error: error.code === "EACCES" || error.code === "EPERM" ? "이 폴더를 읽을 권한이 없어요." : "폴더를 읽지 못했어요." };
  }
  const folders = [];
  const files = [];
  for (const entry of dirents) {
    if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
    const full = path.join(target, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) folders.push({ name: entry.name, path: full, kind: "folder" });
    } else if (entry.isFile() && isDocumentPath(full)) {
      files.push({ name: entry.name, path: full, kind: "file", docKind: documentKind(full) });
    }
  }
  const entries = [...folders.sort(byName), ...files.sort(byName)];
  const parent = path.dirname(target);
  return {
    dir: target,
    name: path.basename(target) || target,
    parent: parent !== target ? parent : null,
    entries: entries.slice(0, MAX_ENTRIES),
    truncated: entries.length > MAX_ENTRIES,
  };
};

module.exports = { listFolder, MAX_ENTRIES, SKIP_DIRS };

// 폴더에서 찾기: 이만큼만 본다 (드라이브 맨 위처럼 큰 폴더에서도 금방 끝나게)
const SEARCH_LIMITS = { depth: 8, dirs: 2000, files: 3000, results: 100, linesPerFile: 3, fileBytes: 2 * 1024 * 1024, ms: 8000 };
const SNIPPET_AROUND = 36;

/**
 * 폴더 아래 문서들 (가까운 것부터, 숨은·큰 폴더와 바로가기는 건너뛴다). visit이 false를 돌려주면 멈춘다.
 * shouldStop이 true를 돌려주면(새로 찾기 시작함) 멈춘다. 끝까지 다 봤으면 true.
 */
const walkDocuments = async (root, visit, shouldStop = () => false) => {
  const queue = [{ dir: root, depth: 0 }];
  const deadline = Date.now() + SEARCH_LIMITS.ms;
  let files = 0;
  let dirs = 0;
  while (queue.length) {
    dirs += 1;
    if (dirs > SEARCH_LIMITS.dirs || Date.now() > deadline || shouldStop()) return false;
    const { dir, depth } = queue.shift();
    let dirents;
    try {
      dirents = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    dirents.sort(byName);
    for (const entry of dirents) {
      if (entry.name.startsWith(".") || entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (depth < SEARCH_LIMITS.depth && !SKIP_DIRS.has(entry.name)) queue.push({ dir: full, depth: depth + 1 });
      } else if (entry.isFile() && isDocumentPath(full)) {
        files += 1;
        if (files > SEARCH_LIMITS.files || shouldStop() || (await visit(full)) === false) return false;
      }
    }
  }
  return true;
};

// 잘못된 문자 참조(&#99999999;, 서로게이트 &#xD800;)는 풀지 않고 원문 그대로 둔다 (String.fromCodePoint가 예외를 내서 찾기 전체가 실패했다)
const codePointText = (code, original) =>
  Number.isInteger(code) && code >= 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : original;

const ENTITIES = { nbsp: " ", amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };
/** HTML 문서의 보이는 글자 (스크립트·스타일과 태그를 빼고 흔한 문자 참조를 푼다). 줄은 그대로 둔다. */
const htmlText = (html) =>
  html
    .replace(/<(script|style)\b[^]*?<\/\1\s*>/gi, (block) => block.replace(/[^\n]/g, ""))
    .replace(/<!--[^]*?-->/g, (comment) => comment.replace(/[^\n]/g, ""))
    .replace(/<[^>]*>/g, (tag) => tag.replace(/[^\n]+/g, " "))
    .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (entity, name) => {
      if (/^#x/i.test(name)) return codePointText(parseInt(name.slice(2), 16), entity);
      if (/^#\d/.test(name) && name !== "#39") return codePointText(Number(name.slice(1)), entity);
      return ENTITIES[name.toLowerCase()] ?? entity;
    });

/** 찾은 줄의 보여 줄 부분: 찾은 말 앞뒤 조금. { text, start, end }(찾은 말의 자리) */
const snippetOf = (line, index, length) => {
  const from = Math.max(0, index - SNIPPET_AROUND);
  const to = Math.min(line.length, index + length + SNIPPET_AROUND);
  const head = from > 0 ? "…" : "";
  const text = `${head}${line.slice(from, to)}${to < line.length ? "…" : ""}`;
  return { text, start: head.length + index - from, end: head.length + index - from + length };
};

/**
 * 폴더(와 하위 폴더)의 문서에서 글자를 찾는다. 대소문자는 가리지 않는다. HTML 문서는 태그를 빼고 찾는다.
 * @param {string} dir
 * @param {string} query
 * @param {(filePath: string) => Promise<{ content: string }>} readText 문서 읽기 (인코딩을 풀어 준다)
 * @param {{ shouldStop?: () => boolean }} [options] shouldStop: 같은 창에서 새로 찾기 시작했으면 true (앞 찾기를 멈춘다)
 * @returns {Promise<{ results: { path: string, name: string, folder: string, count: number, lines: { line: number, text: string, start: number, end: number }[] }[], truncated: boolean } | { error: string }>}
 */
const searchFolder = async (dir, query, readText, { shouldStop } = {}) => {
  if (typeof dir !== "string" || !path.isAbsolute(dir)) return { error: "폴더를 찾지 못했어요." };
  // 찾을 말은 NFC로 맞춘다. 문서 글은 그대로 찾는다 (문서 안 찾기도 그대로 찾으므로, 여기서만 찾히고 열면 못 찾는 일이 없게).
  const needle = String(query || "").normalize("NFC").trim().toLowerCase();
  if (!needle) return { results: [], truncated: false };
  const root = path.resolve(dir);
  const results = [];
  const complete = await walkDocuments(root, async (filePath) => {
    try {
      const stat = await fs.promises.stat(filePath);
      if (stat.size > SEARCH_LIMITS.fileBytes) return true;
    } catch {
      return true;
    }
    let content;
    try {
      ({ content } = await readText(filePath));
    } catch {
      return true;
    }
    const html = documentKind(filePath) === "html";
    const lines = [];
    let count = 0;
    let text;
    try {
      text = html ? htmlText(content) : content;
    } catch {
      // 한 문서가 이상해도 찾기 전체를 막지 않는다
      return true;
    }
    text.split("\n").forEach((raw, index) => {
      const line = html ? raw.replace(/\s+/g, " ") : raw;
      const lower = line.toLowerCase();
      let at = lower.indexOf(needle);
      if (at < 0) return;
      if (lines.length < SEARCH_LIMITS.linesPerFile) lines.push({ line: index + 1, ...snippetOf(line.trim(), line.trim().toLowerCase().indexOf(needle), needle.length) });
      while (at >= 0) {
        count += 1;
        at = lower.indexOf(needle, at + needle.length);
      }
    });
    if (count) {
      results.push({ path: filePath, name: path.basename(filePath), folder: path.relative(root, path.dirname(filePath)), count, lines });
    }
    return results.length < SEARCH_LIMITS.results;
  }, shouldStop);
  if (shouldStop?.()) return { cancelled: true, results: [], truncated: false };
  return { results, truncated: !complete };
};

module.exports.searchFolder = searchFolder;
module.exports.SEARCH_LIMITS = SEARCH_LIMITS;
