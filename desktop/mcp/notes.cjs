// Claude 연결(MCP)이 노트를 읽고 고치는 일. 앱이 켜져 있지 않아도 동작한다 (파일을 바로 읽고 쓴다).
//
// 닿을 수 있는 곳: 사용자가 고른 노트 폴더(settings.json의 aiFolders) 안, 그리고 지금 wenote에 열려 있는 문서와 그 하위 문서 폴더.
// 앱이 열어 둔 문서 목록은 앱이 사용자 데이터 폴더의 ai-session.json에 적어 둔다 (main.cjs의 writeAiSession).
// 저장하지 않은 고친 내용이 있는 문서는 고치지 않는다 (앱에서 저장할 때 Claude가 고친 내용과 부딪힌다).
// 쓰기는 앱과 같은 방법(textFile.cjs)으로 원래 줄바꿈·BOM·인코딩을 지킨다. 앱이 연 문서는 앱이 알아채고 다시 불러온다.
const fs = require("node:fs");
const path = require("node:path");
const { fileURLToPath } = require("node:url");
const { isDocumentPath, isMarkdownPath, readTextFile, writeTextFile } = require("../main/textFile.cjs");
const { createSubpage, subpageDir } = require("../main/subpages.cjs");
const { isImagePath, saveDocumentImage } = require("../main/images.cjs");

const isMac = process.platform === "darwin";
const isWindows = process.platform === "win32";
const NEW_FILE_FORMAT = { eol: "\n", bom: false };
// 목록·찾기가 끝없이 길어지지 않게
const MAX_LIST = 500;
const MAX_HITS = 200;
const MAX_DEPTH = 8;
// 도구 결과 글의 상한. AI 앱이 받는 한도(Claude Code 기본 25,000토큰)를 넘으면 결과를 통째로 버리므로 줄 경계에서 나눠 읽게 한다
const READ_LIMIT = 24000;
// 노트가 아닌 큰 폴더는 들여다보지 않는다
const SKIP_DIRS = new Set(["node_modules", "images", "dist", "build", "release"]);

class NoteError extends Error {}

// add_image가 받는 그림의 상한 (문서 옆 images/에 저장한다)
const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

/** 그림 바이트의 앞부분으로 종류를 안다 (base64로 받은 그림은 이름이 없다) */
const sniffImageType = (bytes) => {
  const head = Buffer.from(bytes.subarray(0, 12));
  if (head.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.subarray(0, 3).toString("latin1") === "GIF") return "image/gif";
  if (head.subarray(0, 4).toString("latin1") === "RIFF" && head.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return "";
};

// 편집기의 formatSizedImage(editor/lib/imageSize.js)와 같은 한 줄. 이 파일은 CommonJS라 그 ESM을 가져오지 않고 같은 모양을 쓴다
// (tests/mcp-add-image.test.mjs가 두 곳이 같은 글을 만드는지 본다).
const escapeAttribute = (value) => String(value ?? "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const imageLine = ({ src, alt, width }) => {
  const percent = Number.isFinite(width) ? Math.min(100, Math.max(10, Math.round(width))) : null;
  if (percent === null) return `![${String(alt).replace(/[[\]\r\n]/g, " ")}](${src})`;
  return `<img src="${escapeAttribute(src)}" alt="${escapeAttribute(alt)}" width="${percent}%">`;
};

// ── 떠 있는 그림 (도장·서명): editor/lib/floatingImages.js·floatOrder.js와 같은 한 줄·같은 차례 계산 ──
// tests/float-order.test.mjs가 두 곳이 같은 글을 만들고 같은 차례를 매기는지 본다.
const FLOAT_DEFAULT_Z = { front: 2, behind: -1 };
const FLOAT_DEFAULT_WIDTH = 30;
const roundTenth = (value) => Math.round(value * 10) / 10;
const clampNumber = (value, min, max) => Math.min(max, Math.max(min, value));
const normalizeFloatZ = (layer, value) => {
  const z = Math.round(Number(value));
  if (!Number.isFinite(z)) return FLOAT_DEFAULT_Z[layer];
  if (layer === "behind") return z >= 0 ? FLOAT_DEFAULT_Z.behind : Math.max(-99, z);
  return z <= 0 ? FLOAT_DEFAULT_Z.front : Math.min(99, z);
};
const normalizeFloat = ({ src = "", alt = "", layer = "front", x = 0, y = 0, width = FLOAT_DEFAULT_WIDTH, z } = {}) => {
  const place = layer === "behind" ? "behind" : "front";
  return {
    src: String(src || ""),
    alt: String(alt || ""),
    layer: place,
    z: normalizeFloatZ(place, z),
    x: roundTenth(clampNumber(Number(x) || 0, -2000, 2000)),
    y: roundTenth(clampNumber(Number(y) || 0, -2000, 2000)),
    width: roundTenth(clampNumber(Number(width) || FLOAT_DEFAULT_WIDTH, 3, 400)),
  };
};
const floatLine = (attrs) => {
  const v = normalizeFloat(attrs);
  return `<img src="${escapeAttribute(v.src)}" alt="${escapeAttribute(v.alt)}" data-wenote-float="${v.layer}" style="position: absolute; z-index: ${v.z}; width: ${v.width}mm; margin-left: ${v.x}mm; margin-top: ${v.y}mm;">`;
};
const FLOAT_LINE =
  /^<img src="([^"]*)" alt="([^"]*)" data-wenote-float="(front|behind)" style="position: absolute; z-index: (-?\d+); width: (-?[\d.]+)mm; margin-left: (-?[\d.]+)mm; margin-top: (-?[\d.]+)mm;">$/;
const unescapeAttribute = (value) => value.replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
/** wenote가 쓴 모양 그대로인 떠 있는 그림 줄만 읽는다 (아니면 null) */
const parseFloatLine = (line) => {
  const match = FLOAT_LINE.exec(line.trim());
  if (!match) return null;
  const attrs = normalizeFloat({ src: unescapeAttribute(match[1]), alt: unescapeAttribute(match[2]), layer: match[3], z: match[4], width: match[5], x: match[6], y: match[7] });
  return floatLine(attrs) === line.trim() ? attrs : null;
};
/** 같은 층 그림들의 차례를 바꾼다. 값이 바뀌는 그림의 자리 → 새 z-index (floatOrder.js의 reorderLayer) */
const reorderFloats = (items, index, op) => {
  const layer = items[index].layer;
  const group = items
    .map((item, at) => ({ at, z: normalizeFloatZ(item.layer, item.z), layer: item.layer }))
    .filter((item) => item.layer === layer)
    .sort((a, b) => a.z - b.z || a.at - b.at);
  const from = group.findIndex((item) => item.at === index);
  const to = op === "front" ? group.length - 1 : op === "back" ? 0 : op === "forward" ? Math.min(group.length - 1, from + 1) : Math.max(0, from - 1);
  const changes = new Map();
  if (to === from) return changes;
  const [moved] = group.splice(from, 1);
  group.splice(to, 0, moved);
  group.forEach((item, rank) => {
    const z = layer === "behind" ? rank - group.length : rank + FLOAT_DEFAULT_Z.front;
    if (z !== normalizeFloatZ(layer, items[item.at].z)) changes.set(item.at, z);
  });
  return changes;
};
const mmOf = (value, name) => {
  if (value === undefined || value === null || value === "") return undefined;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new NoteError(`${name}는 숫자(mm)로 주세요.`);
  return number;
};
/** 줄 목록의 place 자리에 그림 줄 하나를 블록으로 끼운다 (앞뒤를 빈 줄로 띄워 그림이 한 블록이 되게 한다) */
const spliceBlockLine = (lines, place, line) => {
  const before = lines.slice(0, place);
  const after = lines.slice(place);
  while (before.length && !before[before.length - 1].trim()) before.pop();
  while (after.length && !after[0].trim()) after.shift();
  return { after, text: [...before, ...(before.length ? [""] : []), line, ...(after.length ? ["", ...after] : [])].join("\n") };
};
/** 문서 안의 그림 한 줄짜리 블록들 (코드 블록 안은 건너뛴다) */
const findImageLines = (lines) => {
  const found = [];
  let fence = null;
  lines.forEach((line, index) => {
    const mark = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (mark) {
      if (!fence) fence = mark[1];
      else if (mark[1][0] === fence[0] && mark[1].length >= fence.length) fence = null;
      return;
    }
    if (fence) return;
    const trimmed = line.trim();
    const floating = parseFloatLine(trimmed);
    if (floating) {
      found.push({ index, kind: "float", ...floating });
      return;
    }
    const plain = /^!\[([^\]]*)\]\(([^)\s]+)\)$/.exec(trimmed);
    if (plain) {
      found.push({ index, kind: "plain", alt: plain[1], src: plain[2] });
      return;
    }
    if (/^<img\s[^>]*>$/i.test(trimmed)) {
      const src = /\ssrc="([^"]*)"/.exec(trimmed);
      const alt = /\salt="([^"]*)"/.exec(trimmed);
      if (src) found.push({ index, kind: "plain", src: unescapeAttribute(src[1]), alt: alt ? unescapeAttribute(alt[1]) : "" });
    }
  });
  return found;
};

/**
 * 그림 줄을 넣을 자리(줄 번호)를 찾는다. after_text가 든 줄이 속한 블록(빈 줄까지) 바로 뒤. 없으면 문서 끝.
 * 코드 블록 안이면 그 블록이 끝난 뒤.
 */
const insertionLine = (lines, afterText) => {
  if (!afterText) return lines.length;
  const needle = afterText.trim();
  const hits = [];
  lines.forEach((line, index) => {
    if (line.includes(needle)) hits.push(index);
  });
  if (!hits.length) throw new NoteError("after_text를 문서에서 찾지 못했어요. read_note로 읽고 한 줄 안의 글을 글자 그대로 주세요.");
  if (hits.length > 1) throw new NoteError(`after_text가 ${hits.length}곳에 있어요. 한 곳만 가리키게 더 긴 글을 주세요.`);
  let fence = null;
  let opened = -1;
  const fenceEnd = new Map();
  lines.forEach((line, index) => {
    const match = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (!match) return;
    if (!fence) {
      fence = match[1];
      opened = index;
    } else if (match[1][0] === fence[0] && match[1].length >= fence.length) {
      for (let at = opened; at <= index; at += 1) fenceEnd.set(at, index);
      fence = null;
    }
  });
  let at = hits[0];
  if (fenceEnd.has(at)) return fenceEnd.get(at) + 1;
  while (at + 1 < lines.length && lines[at + 1].trim()) {
    at += 1;
    if (fenceEnd.has(at)) at = fenceEnd.get(at);
  }
  return at + 1;
};

/**
 * 긴 문서는 from 줄부터 READ_LIMIT 글자 안쪽까지 줄 단위로 자르고, 이어 읽을 줄을 알려 준다. 다 들어가면 원문 그대로.
 * 한 줄이 한도보다 길면 그 줄의 앞부분만 주고, 나머지는 from_char(그 줄 안의 글자 위치)로 이어 읽게 알려 준다.
 * @param {string} content
 * @param {number} [from] 1부터 세는 줄 번호
 * @param {number} [fromChar] from 줄 안에서 읽기 시작할 글자 위치 (0부터)
 */
const isHighSurrogate = (code) => code >= 0xd800 && code <= 0xdbff;
const isLowSurrogate = (code) => code >= 0xdc00 && code <= 0xdfff;
const pageOf = (content, from = 1, fromChar = 0) => {
  const start = Number.isInteger(from) && from > 1 ? from : 1;
  let offset = Number.isInteger(fromChar) && fromChar > 0 ? fromChar : 0;
  if (start === 1 && !offset && content.length <= READ_LIMIT) return content;
  const lines = content.split("\n");
  if (start > lines.length) throw new NoteError(`문서가 ${lines.length}줄이에요. from_line을 ${lines.length} 이하로 주세요.`);
  if (offset && offset >= lines[start - 1].length) throw new NoteError(`${start}번째 줄은 ${lines[start - 1].length}자예요. from_char를 그보다 작게 주세요.`);
  // 이모지(서로게이트 쌍) 가운데서 읽기 시작하지 않는다
  if (offset && isLowSurrogate(lines[start - 1].charCodeAt(offset)) && isHighSurrogate(lines[start - 1].charCodeAt(offset - 1))) offset -= 1;
  const taken = [];
  let size = 0;
  let cut = false;
  // 한 줄이 한도보다 길어 앞부분만 준 뒤, 그 줄에서 이어 읽을 글자 위치 (남은 것이 없으면 null)
  let resumeChar = null;
  for (let index = start - 1; index < lines.length; index += 1) {
    const line = index === start - 1 && offset ? lines[index].slice(offset) : lines[index];
    if (size + line.length + 1 > READ_LIMIT) {
      // 한 줄이 한도보다 길면 그 줄의 앞부분이라도 준다
      if (!taken.length) {
        let shown = Math.min(line.length, READ_LIMIT);
        // 자르는 자리가 이모지 가운데면 한 글자 덜 준다 (이어 읽을 위치도 같다)
        if (shown < line.length && isHighSurrogate(line.charCodeAt(shown - 1))) shown -= 1;
        if (!offset && shown >= lines[index].length) {
          // 줄 길이가 한도와 딱 같으면 잘린 게 아니라 줄 전체다
          taken.push(line);
        } else {
          taken.push(`${line.slice(0, shown)}… (이 줄은 ${lines[index].length.toLocaleString("en-US")}자 중 ${(offset + 1).toLocaleString("en-US")}~${(offset + shown).toLocaleString("en-US")}번째 글자만)`);
          cut = true;
          if (offset + shown < lines[index].length) resumeChar = offset + shown;
        }
      }
      break;
    }
    taken.push(line);
    size += line.length + 1;
  }
  const end = start + taken.length - 1;
  if (start === 1 && !offset && end >= lines.length && !cut) return content;
  const more =
    resumeChar !== null
      ? ` 이 줄의 나머지는 from_line: ${end}, from_char: ${resumeChar}로 이어 읽으세요.`
      : end < lines.length
        ? ` 이어 읽으려면 from_line: ${end + 1}`
        : "";
  return `(${start}~${end}줄 / 전체 ${lines.length}줄.${more})\n\n${taken.join("\n")}`;
};

const comparable = (filePath) => (isWindows || isMac ? filePath.toLowerCase() : filePath);
const samePath = (a, b) => comparable(path.resolve(a)) === comparable(path.resolve(b));
const isInside = (filePath, dir) => {
  const relative = path.relative(comparable(path.resolve(dir)), comparable(path.resolve(filePath)));
  return relative !== "" && !relative.startsWith("..") && !path.isAbsolute(relative);
};

/** 바로가기(심볼릭 링크)를 풀어 실제 경로로. 아직 없는 파일은 있는 위쪽 폴더까지 풀고 나머지를 붙인다. */
const realPath = (filePath) => {
  let current = path.resolve(filePath);
  const rest = [];
  for (;;) {
    try {
      return path.join(fs.realpathSync.native(current), ...rest);
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return path.resolve(filePath);
      rest.unshift(path.basename(current));
      current = parent;
    }
  }
};

const readJson = (filePath) => {
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
};

const isAlive = (pid) => {
  if (!Number.isInteger(pid)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error.code === "EPERM";
  }
};

/**
 * @param {{ userDataDir: string }} options 앱의 사용자 데이터 폴더 (settings.json, ai-session.json이 있는 곳)
 */
const createNotes = ({ userDataDir }) => {
  /** 노트 폴더들 (있는 폴더만) */
  const folders = () => {
    const settings = readJson(path.join(userDataDir, "settings.json")) || {};
    return (Array.isArray(settings.aiFolders) ? settings.aiFolders : [])
      .filter((dir) => typeof dir === "string" && fs.existsSync(dir))
      .map((dir) => realPath(dir));
  };

  /** 지금 wenote에 열린 문서. 앱이 꺼져 있으면 빈 목록 */
  const openDocuments = () => {
    const session = readJson(path.join(userDataDir, "ai-session.json"));
    if (!session || !isAlive(session.pid) || !Array.isArray(session.documents)) return [];
    return session.documents.filter((doc) => doc && typeof doc === "object");
  };

  const openDocumentOf = (filePath) => openDocuments().find((doc) => doc.path && samePath(realPath(doc.path), filePath));

  const isAllowed = (filePath) =>
    folders().some((dir) => samePath(dir, filePath) || isInside(filePath, dir)) ||
    openDocuments().some(
      (doc) => doc.path && (samePath(realPath(doc.path), filePath) || isInside(filePath, realPath(subpageDir(doc.path))))
    );

  const folderHint = () => {
    const list = folders();
    return list.length
      ? `AI가 쓸 수 있는 노트 폴더: ${list.join(", ")}`
      : "노트 폴더를 아직 고르지 않았어요. wenote 메뉴 AI → AI가 볼 노트 폴더…에서 고를 수 있어요.";
  };

  /** 폴더 밖 경로를 받았을 때 AI가 할 일: 사용자에게 허락을 받는 도구와 메뉴 자리 (settings.json을 직접 고치지 않게) */
  const accessHint = () =>
    "이 폴더를 보려면 request_folder_access 도구로 사용자에게 허락을 받으세요(wenote가 켜져 있어야 해요). " +
    "또는 사용자에게 wenote 메뉴 AI → AI가 볼 노트 폴더… → 폴더 더하기에서 더해 달라고 하세요. settings.json을 직접 고치지 마세요.";

  /** file: 주소·상대 경로를 절대 경로로 푼다. 상대 경로는 첫 번째 노트 폴더 기준이다. */
  const toAbsolute = (input) => {
    if (typeof input !== "string" || !input.trim()) throw new NoteError("경로(path)를 주세요.");
    let raw = input.trim();
    if (/^file:/i.test(raw)) {
      try {
        raw = fileURLToPath(raw);
      } catch {
        throw new NoteError("file: 주소를 경로로 풀지 못했어요. 경로를 주세요.");
      }
    }
    if (path.isAbsolute(raw)) return raw;
    const [first] = folders();
    if (!first) throw new NoteError(`상대 경로를 풀 노트 폴더가 없어요. 절대 경로를 주세요. ${folderHint()}`);
    return path.join(first, raw);
  };

  /** 받은 경로를 절대 경로로 풀고 닿을 수 있는 곳인지 본다. */
  const resolve = (input, { document = true } = {}) => {
    const filePath = realPath(toAbsolute(input));
    if (!isAllowed(filePath)) {
      throw new NoteError(
        `'${filePath}'은(는) AI가 볼 수 있는 노트 폴더 밖이에요(wenote에 열린 문서도 아니에요). ${folderHint()}\n${accessHint()}`
      );
    }
    if (document && !isDocumentPath(filePath)) throw new NoteError("마크다운(.md)·HTML·SVG·텍스트 문서만 다룰 수 있어요.");
    return filePath;
  };

  /** 앱에서 저장하지 않은 고친 내용이 있으면 쓰지 않는다 */
  const assertNotDirty = (filePath) => {
    const open = openDocumentOf(filePath);
    if (open?.dirty) {
      throw new NoteError(
        `'${path.basename(filePath)}'은(는) wenote에서 고치는 중이고 저장하지 않은 내용이 있어요. 사용자에게 wenote에서 먼저 저장해 달라고 한 뒤 다시 하세요.`
      );
    }
  };

  const read = async (filePath) => {
    try {
      return await readTextFile(filePath);
    } catch (error) {
      if (error.code === "ENOENT") throw new NoteError(`'${filePath}' 파일이 없어요.`);
      throw new NoteError(error.message);
    }
  };

  /** 읽지 못한 글자가 있는 파일(UTF-8도 EUC-KR도 아닌 인코딩)을 고쳐 쓰면 그 글자가 �로 바뀌어 되돌릴 수 없다 */
  const assertWritable = (filePath, format) => {
    if (format?.lossy) {
      throw new NoteError(
        `'${path.basename(filePath)}'에는 읽지 못한 글자가 있어요(UTF-8이 아닌 인코딩). 고쳐 쓰면 그 글자가 깨지므로 고치지 않았어요. 사용자에게 파일을 UTF-8로 바꿔 저장해 달라고 하세요.`
      );
    }
  };
  // 예전 한국어 인코딩(EUC-KR) 파일은 UTF-8로 저장된다. 알려 둔다.
  const legacyNote = (format) => (format?.legacy ? " (예전 한국어 인코딩(EUC-KR) 파일이라 UTF-8로 저장했어요.)" : "");

  /** 폴더 안 문서들 (가까운 것부터, 숨은 폴더와 큰 폴더는 건너뛴다) */
  const walk = (root, visit) => {
    const queue = [{ dir: root, depth: 0 }];
    while (queue.length) {
      const { dir, depth } = queue.shift();
      let entries;
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      entries.sort((a, b) => a.name.localeCompare(b.name, "ko"));
      for (const entry of entries) {
        if (entry.name.startsWith(".")) continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) {
          if (depth < MAX_DEPTH && !SKIP_DIRS.has(entry.name)) queue.push({ dir: full, depth: depth + 1 });
        } else if (entry.isFile() && isDocumentPath(full)) {
          if (visit(full) === false) return;
        }
      }
    }
  };

  /** 찾기·목록 대상: 노트 폴더(또는 고른 폴더)의 문서 + 열린 문서 */
  const documentsIn = (folder) => {
    const roots = folder ? [resolve(folder, { document: false })] : folders();
    // 파일 경로를 folder로 주면 문서가 0개라고 답하지 말고 알려 준다 (AI가 "문서 없음"으로 잘못 판단하지 않게)
    if (folder) {
      let stat = null;
      try {
        stat = fs.statSync(roots[0]);
      } catch {
        // 아래에서 알린다
      }
      if (!stat) throw new NoteError(`'${roots[0]}' 폴더가 없어요.`);
      if (!stat.isDirectory()) throw new NoteError(`'${roots[0]}'은(는) 폴더가 아니에요. 문서는 read_note로 읽으세요.`);
    }
    const seen = new Set();
    const files = [];
    const add = (filePath) => {
      const key = comparable(filePath);
      if (seen.has(key)) return true;
      seen.add(key);
      files.push(filePath);
      return files.length < MAX_LIST;
    };
    for (const root of roots) walk(root, add);
    if (!folder) openDocuments().forEach((doc) => doc.path && fs.existsSync(doc.path) && add(realPath(doc.path)));
    return files;
  };

  const tools = {
    list_notes: async ({ folder } = {}) => {
      const files = documentsIn(folder);
      const roots = folder ? [resolve(folder, { document: false })] : folders();
      const label = (filePath) => {
        const root = roots.find((dir) => isInside(filePath, dir));
        return root ? path.relative(root, filePath).split(path.sep).join("/") : filePath;
      };
      const lines = [];
      for (const root of roots) {
        const inRoot = files.filter((filePath) => isInside(filePath, root));
        lines.push(`## ${root} (${inRoot.length}개)`, ...inRoot.map((filePath) => `- ${label(filePath)}`), "");
      }
      const others = files.filter((filePath) => !roots.some((dir) => isInside(filePath, dir)));
      if (others.length) lines.push("## 노트 폴더 밖, wenote에 열린 문서", ...others.map((filePath) => `- ${filePath}`), "");
      if (!files.length) lines.push(`문서가 없어요. ${folderHint()}`);
      if (files.length >= MAX_LIST) lines.push(`(처음 ${MAX_LIST}개만 보여요. folder로 좁혀 보세요.)`);
      lines.push("하위 문서는 '문서 이름' 폴더 안에 있어요 (노트.md의 하위 문서 → 노트/…).");
      return lines.join("\n");
    },

    get_open_notes: async () => {
      const docs = openDocuments();
      if (!docs.length) return "wenote가 꺼져 있거나 열린 문서가 없어요.";
      return docs
        .map((doc) => {
          const marks = [doc.active && "지금 보는 문서", doc.dirty && "저장하지 않은 고친 내용 있음", !doc.path && "아직 저장하지 않은 새 문서(읽을 수 없음)"]
            .filter(Boolean)
            .join(", ");
          return `- ${doc.title}${doc.path ? ` — ${doc.path}` : ""}${marks ? ` (${marks})` : ""}`;
        })
        .join("\n");
    },

    read_note: async ({ path: input, from_line: fromLine, from_char: fromChar }) => {
      const filePath = resolve(input);
      const { content } = await read(filePath);
      const note = openDocumentOf(filePath)?.dirty
        ? "(wenote에서 이 문서를 고치는 중이고 아직 저장하지 않았어요. 아래는 디스크에 저장된 내용이에요.)\n\n"
        : "";
      return `${note}${pageOf(content, fromLine, fromChar)}`;
    },

    search_notes: async ({ query, folder }) => {
      if (typeof query !== "string" || !query.trim()) throw new NoteError("찾을 말(query)을 주세요.");
      const needle = query.trim().toLowerCase();
      const hits = [];
      for (const filePath of documentsIn(folder)) {
        let content;
        try {
          ({ content } = await readTextFile(filePath));
        } catch {
          continue;
        }
        const lines = content.split("\n");
        for (let index = 0; index < lines.length && hits.length < MAX_HITS; index += 1) {
          if (!lines[index].toLowerCase().includes(needle)) continue;
          const text = lines[index].trim();
          hits.push(`${filePath}:${index + 1}: ${text.length > 200 ? `${text.slice(0, 200)}…` : text}`);
        }
        if (hits.length >= MAX_HITS) break;
      }
      if (!hits.length) return `'${query}'을(를) 찾지 못했어요.`;
      return `${hits.join("\n")}${hits.length >= MAX_HITS ? `\n(처음 ${MAX_HITS}곳만 보여요.)` : ""}`;
    },

    write_note: async ({ path: input, content }) => {
      if (typeof content !== "string") throw new NoteError("내용(content)을 주세요.");
      const filePath = resolve(input);
      assertNotDirty(filePath);
      const existing = await readTextFile(filePath).catch((error) => {
        if (error.code === "ENOENT") return null;
        throw new NoteError(error.message);
      });
      if (existing) assertWritable(filePath, existing.format);
      else await fs.promises.mkdir(path.dirname(filePath), { recursive: true });
      await writeTextFile(filePath, content, existing?.format || NEW_FILE_FORMAT);
      return existing ? `'${filePath}'을(를) 새 내용으로 저장했어요.${legacyNote(existing.format)}` : `'${filePath}'을(를) 새로 만들었어요.`;
    },

    edit_note: async ({ path: input, old_text: oldText, new_text: newText, replace_all: replaceAll = false }) => {
      if (typeof oldText !== "string" || !oldText) throw new NoteError("바꿀 글(old_text)을 주세요.");
      if (typeof newText !== "string") throw new NoteError("새 글(new_text)을 주세요.");
      const filePath = resolve(input);
      assertNotDirty(filePath);
      const { content, format } = await read(filePath);
      assertWritable(filePath, format);
      const target = oldText.replace(/\r\n/g, "\n");
      const count = content.split(target).length - 1;
      if (!count) throw new NoteError("old_text를 문서에서 찾지 못했어요. read_note로 지금 내용을 읽고 글자 그대로 주세요.");
      if (count > 1 && !replaceAll) {
        throw new NoteError(`old_text가 ${count}곳에 있어요. 앞뒤 글을 더 넣어 한 곳만 가리키거나, 모두 바꾸려면 replace_all을 true로 주세요.`);
      }
      const replacement = newText.replace(/\r\n/g, "\n");
      const next = replaceAll ? content.split(target).join(replacement) : content.replace(target, () => replacement);
      await writeTextFile(filePath, next, format);
      return `'${path.basename(filePath)}'에서 ${replaceAll ? count : 1}곳을 바꿨어요.${legacyNote(format)}`;
    },

    add_image: async ({ path: input, image_path: imagePath, image_base64: imageBase64, file_name: fileName, alt = "", after_text: afterText, width, layer, x_mm: xMm, y_mm: yMm, width_mm: widthMm }) => {
      const filePath = resolve(input);
      if (!isMarkdownPath(filePath)) throw new NoteError("그림은 마크다운(.md) 문서에만 넣을 수 있어요.");
      const hasLayerArg = layer !== undefined && layer !== null && layer !== "";
      if (hasLayerArg && layer !== "front" && layer !== "behind") throw new NoteError('layer는 "front"(글 위에 띄우기)나 "behind"(글 뒤에 깔기)로 주세요. 글 사이에 흐르는 보통 그림은 layer를 빼세요.');
      const floating = hasLayerArg;
      if (!floating && (xMm !== undefined || yMm !== undefined || widthMm !== undefined)) throw new NoteError("x_mm·y_mm·width_mm는 layer로 띄우는 그림에만 써요. 보통 그림의 크기는 width(%)로 주세요.");
      if (floating && width !== undefined && width !== null && width !== "") throw new NoteError("띄우는 그림(layer)의 크기는 width_mm(mm)로 주세요. width(%)는 보통 그림용이에요.");
      if (Boolean(imagePath) === Boolean(imageBase64)) throw new NoteError("그림은 image_path(AI가 볼 수 있는 폴더 안 그림 파일)나 image_base64 중 하나만 주세요.");
      assertNotDirty(filePath);
      let bytes;
      let name = typeof fileName === "string" ? fileName : "";
      let type = "";
      if (imagePath) {
        const source = resolve(imagePath, { document: false });
        if (!isImagePath(source)) throw new NoteError("그림 파일(png·jpg·gif·webp·svg 등)만 넣을 수 있어요.");
        try {
          bytes = await fs.promises.readFile(source);
        } catch (error) {
          throw new NoteError(error.code === "ENOENT" ? `'${source}' 그림 파일이 없어요.` : error.message);
        }
        name = name || path.basename(source);
      } else {
        bytes = Buffer.from(String(imageBase64).replace(/^data:[^,]*,/, ""), "base64");
        type = sniffImageType(bytes);
        if (!type) throw new NoteError("image_base64를 그림(png·jpg·gif·webp)으로 읽지 못했어요.");
      }
      if (!bytes.length) throw new NoteError("그림이 비어 있어요.");
      if (bytes.length > MAX_IMAGE_BYTES) throw new NoteError("그림은 20MB까지 넣을 수 있어요.");
      const { content, format } = await read(filePath);
      assertWritable(filePath, format);
      const lines = content.split("\n");
      const place = insertionLine(lines, typeof afterText === "string" ? afterText : "");
      const floatArgs = floating ? { layer, x: mmOf(xMm, "x_mm"), y: mmOf(yMm, "y_mm"), width: mmOf(widthMm, "width_mm") } : null;
      const src = await saveDocumentImage(filePath, { name, type, bytes });
      const percent = width === undefined || width === null || width === "" ? null : Number.parseFloat(width);
      const line = floating
        ? floatLine({ src, alt: String(alt ?? ""), ...floatArgs })
        : imageLine({ src, alt: String(alt ?? ""), width: Number.isFinite(percent) ? percent : null });
      const { after, text: next } = spliceBlockLine(lines, place, line);
      await writeTextFile(filePath, after.length || !content.endsWith("\n") ? next : `${next}\n`, format);
      const how = floating ? ` (글 ${layer === "front" ? "위에 띄움" : "뒤에 깔음"}, 앞 블록 아래에서 ${normalizeFloat(floatArgs).x}·${normalizeFloat(floatArgs).y}mm)` : "";
      return `'${path.basename(filePath)}'에 그림을 넣었어요: ${src}${how}${afterText ? ` ('${afterText}'이(가) 든 블록 뒤)` : " (문서 끝)"}${legacyNote(format)}`;
    },

    set_image: async ({ path: input, image, index, layer, x_mm: xMm, y_mm: yMm, width_mm: widthMm, order, move_after_text: moveAfter }) => {
      const filePath = resolve(input);
      if (!isMarkdownPath(filePath)) throw new NoteError("그림은 마크다운(.md) 문서에만 쓸 수 있어요.");
      assertNotDirty(filePath);
      const { content, format } = await read(filePath);
      assertWritable(filePath, format);
      const lines = content.split("\n");
      const images = findImageLines(lines);
      const describe = (item, at) =>
        `${at + 1}. ${item.kind === "float" ? `[띄움: 글 ${item.layer === "front" ? "위" : "뒤"}, 앞 블록 아래에서 ${item.x}·${item.y}mm, 폭 ${item.width}mm, 차례 ${item.z}] ` : ""}${item.src}${item.alt ? ` (${item.alt})` : ""}`;
      let target;
      if (Number.isInteger(index) && index >= 1) target = images[index - 1];
      else if (typeof image === "string" && image.trim()) {
        const needle = image.trim();
        const hits = images.filter((item) => item.src.includes(needle) || item.alt.includes(needle));
        if (hits.length > 1) throw new NoteError(`'${needle}'이(가) 든 그림이 ${hits.length}개예요. 더 긴 글이나 index를 주세요:\n${hits.map((item) => describe(item, images.indexOf(item))).join("\n")}`);
        target = hits[0];
      } else throw new NoteError("고칠 그림을 image(주소나 설명 글)나 index(문서의 그림 순서, 1부터)로 주세요.");
      if (!target) throw new NoteError(`그림을 찾지 못했어요. 문서의 그림:\n${images.map(describe).join("\n") || "(없음)"}`);
      const given = (value) => value !== undefined && value !== null && value !== "";
      if (given(layer) && !["front", "behind", "inline"].includes(layer)) throw new NoteError('layer는 "front"(글 위에 띄우기)·"behind"(글 뒤에 깔기)·"inline"(띄우기 해제) 중 하나로 주세요.');
      if (given(order) && !["front", "back", "forward", "backward"].includes(order)) throw new NoteError('order는 "front"(맨 앞으로)·"back"(맨 뒤로)·"forward"(한 칸 앞으로)·"backward"(한 칸 뒤로) 중 하나로 주세요.');
      const nums = { x: mmOf(xMm, "x_mm"), y: mmOf(yMm, "y_mm"), width: mmOf(widthMm, "width_mm") };
      const hasNums = Object.values(nums).some((value) => value !== undefined);
      const hasLayer = layer === "front" || layer === "behind";
      if (target.kind === "plain") {
        if (!hasLayer && (hasNums || given(order))) throw new NoteError('이 그림은 글 사이에 흐르는 보통 그림이에요. 자리(x_mm·y_mm)·차례(order)를 쓰려면 layer를 "front"나 "behind"로 줘서 먼저 띄우세요.');
        if (layer === "inline") throw new NoteError("이 그림은 이미 보통 그림이에요.");
      }
      const next = lines.slice();
      let current = target;
      let touched = false;
      if (layer === "inline") {
        next[target.index] = `![${String(target.alt).replace(/[[\]\r\n]/g, " ")}](${target.src})`;
        current = null;
        touched = true;
        if (given(order)) throw new NoteError("띄우기를 풀면서 차례(order)를 바꿀 수는 없어요.");
      } else if (hasLayer || hasNums) {
        const isFloat = target.kind === "float";
        const changedLayer = hasLayer && (!isFloat || target.layer !== layer);
        const attrs = normalizeFloat({
          src: target.src,
          alt: target.alt,
          layer: hasLayer ? layer : target.layer,
          // 층이 바뀌면 차례는 그 층의 기본값에서 다시 시작한다
          z: changedLayer || !isFloat ? undefined : target.z,
          x: nums.x ?? (isFloat ? target.x : 0),
          y: nums.y ?? (isFloat ? target.y : 0),
          width: nums.width ?? (isFloat ? target.width : FLOAT_DEFAULT_WIDTH),
        });
        next[target.index] = floatLine(attrs);
        current = { index: target.index, kind: "float", ...attrs };
        touched = true;
      }
      if (given(order) && current) {
        const floats = findImageLines(next).filter((item) => item.kind === "float");
        const at = floats.findIndex((item) => item.index === current.index);
        const changes = reorderFloats(floats, at, order);
        if (!changes.size && !touched) throw new NoteError(order === "front" || order === "forward" ? "이미 맨 앞이에요 (같은 층 안에서)." : "이미 맨 뒤예요 (같은 층 안에서).");
        for (const [position, z] of changes) {
          next[floats[position].index] = floatLine({ ...floats[position], z });
          touched = true;
        }
      }
      let text = next.join("\n");
      if (typeof moveAfter === "string" && moveAfter.trim()) {
        const rest = next.filter((_, at) => at !== target.index);
        const { after, text: moved } = spliceBlockLine(rest, insertionLine(rest, moveAfter), next[target.index]);
        text = after.length || !content.endsWith("\n") ? moved : `${moved}\n`;
        touched = true;
      }
      if (!touched) throw new NoteError("바꿀 것이 없어요. layer·x_mm·y_mm·width_mm·order·move_after_text 중에서 주세요.");
      await writeTextFile(filePath, text, format);
      return `'${path.basename(filePath)}'의 그림을 고쳤어요. 지금 그림:\n${findImageLines(text.split("\n")).map(describe).join("\n")}${legacyNote(format)}`;
    },

    create_subpage: async ({ parent_path: parentInput, title, content = "" }) => {
      if (typeof title !== "string" || !title.trim()) throw new NoteError("하위 문서 제목(title)을 주세요.");
      const parentPath = resolve(parentInput);
      if (!isMarkdownPath(parentPath)) throw new NoteError("하위 문서는 마크다운(.md) 문서 아래에만 만들 수 있어요.");
      assertNotDirty(parentPath);
      const parent = await read(parentPath);
      assertWritable(parentPath, parent.format);
      const page = await createSubpage(parentPath, title, typeof content === "string" ? content : "");
      // 위 문서 끝에 링크 한 줄을 더한다 (wenote에서 문서 그림이 붙은 링크 블록으로 보인다)
      const base = parent.content.replace(/\n*$/, "");
      await writeTextFile(parentPath, `${base}${base ? "\n\n" : ""}${page.link}\n`, parent.format);
      return `하위 문서를 만들었어요: ${page.filePath}\n위 문서 '${path.basename(parentPath)}' 끝에 링크를 넣었어요: ${page.link}`;
    },
  };

  /** 폴더 허락을 부탁할 폴더: 폴더면 그대로, 파일(또는 아직 없는 문서) 경로면 그 파일이 든 폴더 */
  const folderOf = (input) => {
    const target = realPath(toAbsolute(input));
    let stat = null;
    try {
      stat = fs.statSync(target);
    } catch {
      // 아직 없는 경로
    }
    const folder = stat ? (stat.isDirectory() ? target : path.dirname(target)) : path.extname(target) ? path.dirname(target) : target;
    try {
      if (fs.statSync(folder).isDirectory()) return folder;
    } catch {
      // 아래에서 알린다
    }
    throw new NoteError(`'${folder}' 폴더가 없어요. 있는 폴더나 파일 경로를 주세요.`);
  };

  /** 이미 노트 폴더 안인지 (열린 문서 덕에 닿는 곳은 세지 않는다) */
  const isFolderAllowed = (folder) => folders().some((dir) => samePath(dir, folder) || isInside(folder, dir));

  return { tools, folders, folderOf, isFolderAllowed, openDocuments, resolve, NoteError };
};

module.exports = { NoteError, createNotes };
