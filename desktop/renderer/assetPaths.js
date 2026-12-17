// 문서 안 이미지 주소 ↔ 화면에서 보일 주소
//
// 마크다운에는 문서 기준 상대 경로(images/a.png)를 그대로 두고, 화면에 그릴 때만
// wenote-asset://file/<인코딩한 절대 경로>로 바꾼다. 메인 프로세스(main.cjs)가 이 주소로 이미지 파일을 읽어 준다.
// DOM·Electron 없이 동작한다 (tests/desktop.test.mjs).

export const ASSET_PREFIX = "wenote-asset://file/";

let documentDir = "";

/** 지금 창의 문서 폴더. 새 문서(경로 없음)면 빈 문자열 */
export const getDocumentDir = () => documentDir;
export const setDocumentPath = (filePath) => {
  documentDir = filePath ? dirnameOf(filePath) : "";
};

const toSlashes = (value) => value.replace(/\\/g, "/");

export const dirnameOf = (filePath) => {
  const normalized = toSlashes(filePath);
  const index = normalized.lastIndexOf("/");
  if (index < 0) return "";
  // "C:/a.md" → "C:", "/a.md" → ""
  return normalized.slice(0, index) || "/";
};

export const basenameOf = (filePath) => toSlashes(filePath || "").split("/").pop();

const safeDecode = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const WINDOWS_ABSOLUTE = /^[a-zA-Z]:[\\/]/;
const SCHEME = /^[a-zA-Z][a-zA-Z0-9+.-]*:/;

const assetUrl = (absolutePath) => ASSET_PREFIX + encodeURIComponent(toSlashes(absolutePath));

/** file:///C:/a%20b.png → C:/a b.png, file:///Users/a.png → /Users/a.png */
export const fileUrlToPath = (url) => {
  const { pathname, host } = new URL(url);
  const decoded = safeDecode(pathname);
  if (host) return `//${host}${decoded}`;
  return /^\/[a-zA-Z]:\//.test(decoded) ? decoded.slice(1) : decoded;
};

export const pathToFileUrl = (absolutePath) => {
  const normalized = toSlashes(absolutePath);
  const withRoot = normalized.startsWith("/") ? normalized : `/${normalized}`;
  return `file://${withRoot.split("/").map(encodeURIComponent).join("/").replace(/^\/([a-zA-Z])%3A/, "/$1:")}`;
};

/** 문서 기준 상대 경로를 절대 경로로 (?·# 뒤는 버린다) */
const resolveRelative = (src, dir) => `${dir.replace(/\/$/, "")}/${safeDecode(src.split(/[?#]/)[0])}`;

/**
 * 마크다운의 이미지 주소를 화면에서 보일 주소로 바꾼다. 인터넷 주소·data: 등은 그대로 둔다.
 * @param {string} src
 * @param {string} [dir] 문서 폴더 (기본: setDocumentPath로 정한 폴더)
 */
export const toAssetUrl = (src, dir = documentDir) => {
  if (!src || typeof src !== "string") return src;
  const value = src.trim();
  if (/^file:/i.test(value)) return assetUrl(fileUrlToPath(value));
  if (WINDOWS_ABSOLUTE.test(value) || value.startsWith("\\\\")) return assetUrl(value);
  // 앱 화면은 file: 주소라 //서버/a.png가 네트워크 경로(file://서버)로 풀린다. 웹처럼 https로 읽는다.
  if (value.startsWith("//")) return `https:${value}`;
  if (SCHEME.test(value) || value.startsWith("#")) return src;
  if (value.startsWith("/")) return assetUrl(value);
  if (!dir) return src;
  return assetUrl(resolveRelative(value, dir));
};

/**
 * HTML 문서의 <base> 주소. 문서 안 상대 주소(images/a.png, style.css)를 브라우저가 그대로 풀 수 있는 모양이다.
 * 예: C:/Users/me/글 → wenote-asset://local/C:/Users/me/%EA%B8%80/
 */
/** 폴더 없이 연(새) HTML 문서의 <base>. 데스크톱은 따로 두지 않는다 (웹판은 web/src/renderer/assetPaths.js) */
export const noFolderBaseUrl = () => null;

/** HTML 문서 화면의 <head>에 더 넣을 것. 데스크톱은 없다 (웹판은 서버로 가는 요청을 막는 정책을 넣는다) */
export const documentFrameHead = () => "";

export const assetBaseUrl = (dir) => {
  const normalized = toSlashes(dir);
  const segments = normalized
    .split("/")
    .filter(Boolean)
    .map((segment, index) => (index === 0 && /^[a-zA-Z]:$/.test(segment) ? segment : encodeURIComponent(segment)));
  // 네트워크 경로(//서버/공유)는 주소에서 앞의 // 가 사라지므로 UNC 표시를 붙인다
  return `wenote-asset://local/${normalized.startsWith("//") ? "UNC/" : ""}${segments.join("/")}/`;
};

/** 주소의 경로 부분 → 절대 경로 (C:/a, /Users/a, //서버/공유/a). main.cjs의 assetPathOf와 같은 규칙이다. */
export const assetPathFromUrlPath = (decoded) => {
  if (decoded.startsWith("/UNC/")) return `//${decoded.slice(5)}`;
  if (/^\/{3}[^/]/.test(decoded)) return decoded.slice(1);
  return decoded.replace(/^\/+(?=[a-zA-Z]:)/, "");
};

/** wenote-asset 주소(두 모양 모두)를 절대 경로로 */
export const assetUrlToPath = (url) => {
  try {
    return assetPathFromUrlPath(safeDecode(new URL(url).pathname));
  } catch {
    return "";
  }
};

/** 미리보기 링크: 상대 경로 링크(다른 .md 파일 등)를 file: 주소로 바꿔 메인 프로세스가 열 수 있게 한다 */
export const toLinkUrl = (href, dir = documentDir) => {
  if (!href || typeof href !== "string") return href;
  const value = href.trim();
  if (SCHEME.test(value) && !WINDOWS_ABSOLUTE.test(value)) return href;
  if (value.startsWith("#") || value.startsWith("//")) return href;
  if (WINDOWS_ABSOLUTE.test(value) || value.startsWith("/")) return pathToFileUrl(value);
  if (!dir) return href;
  return pathToFileUrl(resolveRelative(value, dir));
};

// 마크다운 주소에 그대로 쓰면 문법이 깨지는 글자만 인코딩한다 (한글은 그대로 둔다)
const encodeMarkdownPath = (value) => value.replace(/[ ()<>]/g, (char) => encodeURIComponent(char));

const isInside = (filePath, dir) => {
  const prefix = `${dir.replace(/\/$/, "")}/`;
  return /^[a-zA-Z]:/.test(prefix) ? filePath.toLowerCase().startsWith(prefix.toLowerCase()) : filePath.startsWith(prefix);
};

/**
 * 편집기 안에서 이미지를 복사·붙여넣기하면 화면용 주소(wenote-asset://)가 본문에 들어올 수 있다.
 * 파일에 쓰기 전에 문서 기준 상대 경로(또는 file: 주소)로 되돌린다.
 */
export const restoreAssetUrls = (markdown, dir = documentDir) => {
  if (!markdown.includes(ASSET_PREFIX)) return markdown;
  return markdown.replace(/wenote-asset:\/\/file\/([^\s)"'<>\]]+)/g, (_match, encoded) => {
    const filePath = safeDecode(encoded);
    if (dir && isInside(filePath, dir)) return encodeMarkdownPath(filePath.slice(dir.replace(/\/$/, "").length + 1));
    return pathToFileUrl(filePath);
  });
};
