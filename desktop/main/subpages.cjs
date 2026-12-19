// 하위 문서: 문서 아래에 새 문서를 만들고, 위 문서에는 그 문서로 가는 링크 한 줄을 둔다 (문서 안의 문서).
//
// 하위 문서는 위 문서 옆, 위 문서 이름의 폴더에 둔다. 하위 문서의 하위 문서는 그 안에 다시 폴더를 만든다.
//   노트.md
//   노트/회의록.md
//   노트/회의록/10월.md
// Notion을 마크다운으로 내보낸 모양과 같아 다른 도구에서도 그대로 읽힌다.
// 앱(main.cjs)과 Claude 연결(mcp/server.cjs)이 함께 쓴다.
const fs = require("node:fs");
const path = require("node:path");

const UNTITLED = "제목 없음";
const MAX_NAME = 80;
// Windows에서 파일 이름으로 쓸 수 없는 이름
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

/** 문서 제목 → 파일 이름 (확장자 없이). 파일 이름에 쓸 수 없는 글자는 -로 바꾼다. */
const pageFileStem = (title) => {
  const stem = String(title || "")
    .normalize("NFC")
    .replace(/\s+/g, " ")
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-")
    .replace(/-{2,}/g, "-")
    .trim()
    .replace(/^[.\s]+|[.\s]+$/g, "")
    .slice(0, MAX_NAME)
    .trim();
  if (!stem) return UNTITLED;
  return RESERVED.test(stem) ? stem.replace(/^([^.]+)/, "$1-") : stem;
};

/** 위 문서의 하위 문서 폴더: 노트.md → 노트/ */
const subpageDir = (parentPath) => path.join(path.dirname(parentPath), path.basename(parentPath, path.extname(parentPath)));

// 마크다운 링크 주소에 그대로 쓰면 문법이 깨지는 글자만 인코딩한다 (한글은 그대로 둔다)
// (encodeURIComponent는 괄호를 그대로 두므로 직접 바꾼다)
const encodeHrefSegment = (segment) =>
  segment.replace(/[%\s()<>[\]#?]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")}`);

/** 위 문서에서 하위 문서로 가는 상대 주소 (노트/회의록.md) */
const pageHref = (parentPath, filePath) =>
  path
    .relative(path.dirname(parentPath), filePath)
    .split(path.sep)
    .map(encodeHrefSegment)
    .join("/");

/** 위 문서에 넣는 링크 한 줄 */
const pageLink = (title, href) => `[${String(title).replace(/([\\[\]])/g, "\\$1")}](${href})`;

const exists = (filePath) => fs.promises.access(filePath).then(() => true, () => false);

/** 같은 이름이 있으면 " 2", " 3"을 붙인다 */
const availablePagePath = async (dir, stem, ext = ".md") => {
  for (let index = 1; ; index += 1) {
    const candidate = path.join(dir, `${index > 1 ? `${stem} ${index}` : stem}${ext}`);
    if (!(await exists(candidate))) return candidate;
  }
};

/**
 * 하위 문서 파일을 만든다. 첫 줄은 제목(# 제목)이다.
 * @param {string} parentPath 위 문서 (저장된 마크다운 파일)
 * @param {string} title
 * @param {string} [body] 제목 아래 본문
 * @returns {Promise<{ filePath: string, href: string, title: string, link: string }>}
 */
const createSubpage = async (parentPath, title, body = "") => {
  // 제목에 줄바꿈·탭이 있으면 위 문서의 링크 줄과 '# 제목' 줄이 쪼개지므로 공백 하나로 합친다
  const name = String(title || "").replace(/\s+/g, " ").trim() || UNTITLED;
  const dir = subpageDir(await fs.promises.realpath(parentPath));
  await fs.promises.mkdir(dir, { recursive: true });
  const actualDir = await fs.promises.realpath(dir);
  const comparable = (value) => process.platform === "win32" ? value.toLowerCase() : value;
  if (comparable(actualDir) !== comparable(dir)) {
    throw new Error("하위 문서 폴더가 다른 곳을 가리키는 바로가기예요. 실제 폴더를 사용해 주세요.");
  }
  const filePath = await availablePagePath(dir, pageFileStem(name));
  const text = body.trim() ? `# ${name}\n\n${body.replace(/\r\n/g, "\n").replace(/\s+$/, "")}\n` : `# ${name}\n\n`;
  await fs.promises.writeFile(filePath, text, { encoding: "utf8", flag: "wx" });
  const href = pageHref(parentPath, filePath);
  return { filePath, href, title: name, link: pageLink(name, href) };
};

/**
 * 폴더에 새 문서를 만든다 (사이드바의 "새 문서"). 첫 줄은 제목(# 제목)이고, 같은 이름이 있으면 " 2", " 3"을 붙인다.
 * 있는 파일은 덮어쓰지 않는다.
 * @param {string} dir 문서를 만들 폴더
 * @param {string} title
 * @returns {Promise<{ filePath: string, title: string }>}
 */
const createPage = async (dir, title) => {
  const name = String(title || "").replace(/\s+/g, " ").trim() || UNTITLED;
  const stat = await fs.promises.stat(dir);
  if (!stat.isDirectory()) throw new Error("폴더를 찾지 못했어요.");
  const filePath = await availablePagePath(dir, pageFileStem(name));
  await fs.promises.writeFile(filePath, `# ${name}\n\n`, { encoding: "utf8", flag: "wx" });
  return { filePath, title: name };
};

module.exports = { UNTITLED, createPage, createSubpage, pageFileStem, pageHref, pageLink, subpageDir };
