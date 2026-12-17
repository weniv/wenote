// 웹판의 문서 안 이미지·링크 주소 (desktop/renderer/assetPaths.js 대신 vite.web.config.js가 바꿔 끼운다)
//
// 마크다운에는 문서 기준 상대 경로(images/a.png)를 그대로 두고, 화면에 그릴 때만
//   /__wenote/<바깥 틀 번호>/<경로 칸마다 인코딩>
// 으로 바꾼다. 서비스 워커(public/sw.js)가 이 주소를 받아 바깥 틀(shell/main.js)에 파일을 읽어 달라고 한다.
// 같은 모양이 HTML 문서의 <base>로도 쓰인다 (상대 주소를 브라우저가 그대로 푼다). 내보내는 이름은 데스크톱 판과 같다.
//
// 문서 옆 파일의 이름은 서버로 가면 안 된다. 서비스 워커가 이 화면을 맡고 있지 않으면(처음 띄우는 중, 서비스 워커를
// 막은 브라우저·사생활 보호 창) /__wenote/ 주소가 서버로 가고, 폴더 없이 연 문서의 상대 주소(images/a.png)는
// 화면 주소 기준으로 풀려 서버에 /images/a.png를 묻는다. 그런 때는 브라우저가 어디에도 묻지 않는 주소
// (wenote-no-folder:)로 바꾼다. 그림은 보이지 않지만 이름이 새지 않는다.

import { documentPolicyMeta } from "./documentPolicy.js";

const SHELL_ID = (() => {
  try {
    return window.parent?.wenoteShell?.id || window.wenoteShell?.id || "0";
  } catch {
    return "0";
  }
})();

export const ASSET_PATH = `/__wenote/${SHELL_ID}/`;
export const ASSET_PREFIX = `${typeof location !== "undefined" ? location.origin : ""}${ASSET_PATH}`;
/** 어디에도 묻지 않는 주소 (알 수 없는 주소 형식이라 브라우저가 불러오지 않는다) */
export const UNREACHABLE_PREFIX = "wenote-no-folder:";

/** 서비스 워커가 이 화면의 요청을 받아 주는지 */
const canServeAssets = () => {
  try {
    return !!globalThis.navigator?.serviceWorker?.controller;
  } catch {
    return false;
  }
};
// 마크다운 주소를 끊는 괄호 등도 인코딩해 저장할 때 원래 주소로 되돌릴 수 있게 한다 (restoreAssetUrls)
const unreachable = (value) => `${UNREACHABLE_PREFIX}${encodeURIComponent(value).replace(/[()'!*~]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`)}`;

let documentDir = "";

/** 지금 화면의 문서 폴더. 새 문서(경로 없음)면 빈 문자열 */
export const getDocumentDir = () => documentDir;
export const setDocumentPath = (filePath) => {
  documentDir = filePath ? dirnameOf(filePath) : "";
};

const toSlashes = (value) => value.replace(/\\/g, "/");

export const dirnameOf = (filePath) => {
  const normalized = toSlashes(filePath);
  const index = normalized.lastIndexOf("/");
  if (index < 0) return "";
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

/** "/a/b/../c" → "/a/c" */
const normalizeAbsolute = (value) => {
  const out = [];
  for (const part of value.split("/")) {
    if (!part || part === ".") continue;
    if (part === "..") out.pop();
    else out.push(part);
  }
  return `/${out.join("/")}`;
};

const encodePath = (absolutePath) => normalizeAbsolute(absolutePath).split("/").filter(Boolean).map(encodeURIComponent).join("/");
// 링크는 누를 때 바깥 틀이 연다(openLink). 브라우저가 미리 불러오지 않으므로 늘 서비스 워커 주소다
const linkUrl = (absolutePath) => ASSET_PREFIX + encodePath(absolutePath);
const assetUrl = (absolutePath) => (canServeAssets() ? ASSET_PREFIX + encodePath(absolutePath) : `${UNREACHABLE_PREFIX}/${encodePath(absolutePath)}`);

export const fileUrlToPath = (url) => {
  const { pathname, host } = new URL(url);
  const decoded = safeDecode(pathname);
  if (host) return `//${host}${decoded}`;
  return /^\/[a-zA-Z]:\//.test(decoded) ? decoded.slice(1) : decoded;
};

export const pathToFileUrl = (absolutePath) => {
  const normalized = toSlashes(absolutePath);
  const withRoot = normalized.startsWith("/") ? normalized : `/${normalized}`;
  return `file://${withRoot.split("/").map(encodeURIComponent).join("/")}`;
};

/** 문서 기준 상대 경로를 절대 경로로 (?·# 뒤는 버린다) */
const resolveRelative = (src, dir) => normalizeAbsolute(`${dir.replace(/\/$/, "")}/${safeDecode(src.split(/[?#]/)[0])}`);

/** 문서가 든 뿌리 폴더 ("/노트/하위" → "/노트") */
const rootDirOf = (dir) => `/${dir.split("/").filter(Boolean)[0] || ""}`;

/**
 * 마크다운의 이미지 주소를 화면에서 보일 주소로 바꾼다. 인터넷 주소·data: 등은 그대로 둔다.
 * "/"로 시작하는 주소는 문서가 든 폴더(뿌리) 기준으로 본다 (웹사이트의 맨 위처럼).
 */
export const toAssetUrl = (src, dir = documentDir) => {
  if (!src || typeof src !== "string") return src;
  const value = src.trim();
  if (value.startsWith(ASSET_PREFIX) || value.startsWith(ASSET_PATH)) return src;
  if (value.startsWith("//")) return `https:${value}`;
  if (WINDOWS_ABSOLUTE.test(value) || value.startsWith("\\\\")) return src;
  if (SCHEME.test(value) || value.startsWith("#")) return src;
  // 폴더 없이 연 문서: 옆 그림을 읽을 수 없다. 화면 주소 기준으로 풀려 서버로 가지 않게 한다
  if (!dir || dir === "/") return unreachable(value);
  if (value.startsWith("/")) return assetUrl(`${rootDirOf(dir)}${safeDecode(value.split(/[?#]/)[0])}`);
  return assetUrl(resolveRelative(value, dir));
};

/** HTML 문서의 <base> 주소. 문서 안 상대 주소(images/a.png, style.css)를 브라우저가 그대로 풀 수 있는 모양이다. */
export const assetBaseUrl = (dir) => {
  const encoded = encodePath(dir);
  const prefix = canServeAssets() ? ASSET_PREFIX : `${UNREACHABLE_PREFIX}/`;
  return `${prefix}${encoded ? `${encoded}/` : ""}`;
};

/** 폴더 없이 연 HTML 문서의 <base>: 문서 안 상대 주소가 화면 주소 기준으로 풀려 서버로 가지 않게 한다 */
export const noFolderBaseUrl = () => `${UNREACHABLE_PREFIX}/`;

/**
 * 문서 모양 그대로(HTML 문서) 화면의 <head> 맨 앞에 넣을 것: 이 사이트에서는 앱 글꼴과 서비스 워커 주소만 읽게 하는 정책
 * (documentPolicy.js. Firefox는 srcdoc 문서를 미리 읽을 때 <base>를 보지 않는다).
 */
export const documentFrameHead = (source, dir) =>
  documentPolicyMeta(source, { selfOrigin: typeof location !== "undefined" ? location.origin : "", assetPath: dir && dir !== "/" && canServeAssets() ? ASSET_PATH : null });

/** 주소의 경로 부분(/__wenote/번호/…를 뺀 나머지) → 절대 경로 */
export const assetPathFromUrlPath = (decoded) => normalizeAbsolute(decoded);

/** 화면용 주소(/__wenote/…)를 절대 경로로. 아니면 빈 문자열 */
export const assetUrlToPath = (url) => {
  try {
    const { pathname } = new URL(url, typeof location !== "undefined" ? location.href : "http://localhost/");
    const match = /^\/__wenote\/[^/]+\/(.*)$/.exec(pathname);
    if (!match) return "";
    return `/${match[1].split("/").filter(Boolean).map(safeDecode).join("/")}`;
  } catch {
    return "";
  }
};

/** 미리보기·편집 화면 링크: 상대 경로 링크(다른 .md 파일 등)를 화면용 주소로 바꿔 바깥 틀이 열 수 있게 한다 */
export const toLinkUrl = (href, dir = documentDir) => {
  if (!href || typeof href !== "string") return href;
  const value = href.trim();
  if (SCHEME.test(value) && !WINDOWS_ABSOLUTE.test(value)) return href;
  if (value.startsWith("#") || value.startsWith("//")) return href;
  if (WINDOWS_ABSOLUTE.test(value)) return href;
  if (!dir || dir === "/") return href;
  const hash = value.includes("#") ? value.slice(value.indexOf("#")) : "";
  if (value.startsWith("/")) return `${linkUrl(`${rootDirOf(dir)}${safeDecode(value.split(/[?#]/)[0])}`)}${hash}`;
  return `${linkUrl(resolveRelative(value, dir))}${hash}`;
};

// 마크다운 주소에 그대로 쓰면 문법이 깨지는 글자만 인코딩한다 (한글은 그대로 둔다)
const encodeMarkdownPath = (value) => value.replace(/[ ()<>]/g, (char) => encodeURIComponent(char));

const relativeTo = (dir, filePath) => {
  const from = dir.split("/").filter(Boolean);
  const to = filePath.split("/").filter(Boolean);
  let common = 0;
  while (common < from.length && common < to.length && from[common] === to[common]) common += 1;
  return [...from.slice(common).map(() => ".."), ...to.slice(common)].join("/");
};

/**
 * 편집기 안에서 이미지를 복사·붙여넣기하면 화면용 주소가 본문에 들어올 수 있다.
 * 파일에 쓰기 전에 문서 기준 상대 경로로 되돌린다 (같은 폴더(뿌리) 안이면 ../도 쓴다).
 */
export const restoreAssetUrls = (markdown, dir = documentDir) => {
  if (markdown.includes(UNREACHABLE_PREFIX)) {
    markdown = markdown.replace(/wenote-no-folder:(\/?)([^\s)"'<>\]]+)/g, (match, slash, encoded) => {
      if (!slash) return encodeMarkdownPath(safeDecode(encoded));
      const filePath = `/${encoded.split("/").filter(Boolean).map(safeDecode).join("/")}`;
      if (!dir || dir === "/" || rootDirOf(dir) !== rootDirOf(filePath)) return match;
      return encodeMarkdownPath(relativeTo(dir, filePath));
    });
  }
  if (!markdown.includes(ASSET_PATH)) return markdown;
  const pattern = new RegExp(`(?:${ASSET_PREFIX.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}|${ASSET_PATH.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})([^\\s)"'<>\\]]+)`, "g");
  return markdown.replace(pattern, (match, encoded) => {
    const filePath = `/${encoded.split("/").filter(Boolean).map(safeDecode).join("/")}`;
    if (!dir || dir === "/" || rootDirOf(dir) !== rootDirOf(filePath)) return match;
    return encodeMarkdownPath(relativeTo(dir, filePath));
  });
};
