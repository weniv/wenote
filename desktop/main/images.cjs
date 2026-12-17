// 붙여넣거나 끌어놓은 이미지를 문서 옆 images/ 폴더에 저장하고, 마크다운에 쓸 상대 경로를 돌려준다.
const fs = require("node:fs");
const path = require("node:path");

const IMAGE_DIR = "images";
const IMAGE_EXTENSIONS = [".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg", ".bmp", ".avif", ".ico"];
const TYPE_EXTENSIONS = { "image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp" };

const isImagePath = (filePath) => IMAGE_EXTENSIONS.includes(path.extname(filePath).toLowerCase());

// "문서 모양 그대로" 편집 화면이 문서 옆에서 읽어 오는 파일 (스크립트·HTML은 읽지 않는다)
const STYLE_EXTENSIONS = [".css", ".woff", ".woff2", ".ttf", ".otf"];
const isDocumentAssetPath = (filePath) => isImagePath(filePath) || STYLE_EXTENSIONS.includes(path.extname(filePath).toLowerCase());

const MIME_TYPES = {
  ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp",
  ".svg": "image/svg+xml", ".bmp": "image/bmp", ".avif": "image/avif", ".ico": "image/x-icon",
};
const mimeTypeOf = (filePath) => MIME_TYPES[path.extname(filePath).toLowerCase()] || "application/octet-stream";

const pad = (number) => String(number).padStart(2, "0");
const timestamp = (date) =>
  `${date.getFullYear()}${pad(date.getMonth() + 1)}${pad(date.getDate())}-${pad(date.getHours())}${pad(date.getMinutes())}${pad(date.getSeconds())}`;

/**
 * 저장할 파일 이름. 마크다운 주소에서 따로 감싸지 않아도 되도록 공백·괄호 같은 글자는 바꾼다.
 * 클립보드 이미지는 이름이 늘 "image.png"이므로 시각으로 이름을 붙인다.
 */
const imageFileName = (originalName = "", type = "", date = new Date()) => {
  const ext = path.extname(originalName).toLowerCase();
  const extension = IMAGE_EXTENSIONS.includes(ext) ? ext : TYPE_EXTENSIONS[type] || ".png";
  const stem = path
    .basename(originalName, path.extname(originalName))
    .normalize("NFC")
    .replace(/[\s()[\]<>{}#%?*:|"'`\\/^]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-.]+|[-.]+$/g, "")
    .slice(0, 80);
  const generic = !stem || /^image$/i.test(stem);
  return `${generic ? `image-${timestamp(date)}` : stem}${extension}`;
};

const exists = async (filePath) => fs.promises.access(filePath).then(() => true, () => false);

/** 같은 이름이 있으면 -1, -2를 붙인다 */
const availablePath = async (dir, fileName) => {
  const ext = path.extname(fileName);
  const stem = fileName.slice(0, fileName.length - ext.length);
  for (let index = 0; ; index += 1) {
    const candidate = path.join(dir, index ? `${stem}-${index}${ext}` : fileName);
    if (!(await exists(candidate))) return candidate;
  }
};

/**
 * @param {string} documentPath 마크다운 파일 경로
 * @param {{ name: string, type: string, bytes: ArrayBuffer|Uint8Array }} image
 * @returns {Promise<string>} 문서 기준 상대 경로 (예: images/image-20261004-101500.png)
 */
const saveDocumentImage = async (documentPath, { name, type, bytes }) => {
  const dir = path.join(path.dirname(documentPath), IMAGE_DIR);
  await fs.promises.mkdir(dir, { recursive: true });
  const target = await availablePath(dir, imageFileName(name, type));
  await fs.promises.writeFile(target, Buffer.from(bytes), { flag: "wx" });
  return `${IMAGE_DIR}/${path.basename(target)}`;
};

// 문서 안 그림 주소: 마크다운 ![](주소 "제목"), 참조 정의 [이름]: 주소, HTML <img src="주소">
const IMAGE_REFERENCES = [
  /!\[[^\]]*\]\(\s*<([^>\n]+)>/g,
  /!\[[^\]]*\]\(\s*([^)\s<>]+)(?:\s+["'(][^)]*)?\)/g,
  /^\s{0,3}\[[^\]]+\]:\s*<?(\S+?)>?(?:\s|$)/gm,
  /<img\b[^>]*?\bsrc\s*=\s*["']([^"']+)["']/gi,
  // HTML 문서가 옆 폴더에서 읽는 서식 파일 (<link href="style.css">)
  /<link\b[^>]*?\bhref\s*=\s*["']([^"']+)["']/gi,
];

const safeDecode = (value) => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

/**
 * 문서가 문서 옆 폴더에서 읽는 그림·서식 파일의 상대 경로들 (images/a.png, style.css 등).
 * 인터넷·data: 주소, 절대 경로, 문서 폴더 밖(../)은 뺀다.
 */
const relativeImagePaths = (content) => {
  const found = new Set();
  for (const pattern of IMAGE_REFERENCES) {
    for (const [, raw] of content.matchAll(pattern)) {
      const value = safeDecode(raw.split(/[?#]/)[0]).replace(/\\/g, "/");
      if (!value || /^[a-z][a-z0-9+.-]*:/i.test(value) || value.startsWith("/") || !isDocumentAssetPath(value)) continue;
      const normalized = path.posix.normalize(value);
      if (normalized.startsWith("../") || normalized === "..") continue;
      found.add(normalized);
    }
  }
  return [...found];
};

/**
 * 다른 이름으로 저장해 문서 폴더가 바뀌면, 문서가 가리키는 옆 폴더 그림을 새 폴더로 복사한다.
 * 새 자리에 같은 이름 파일이 이미 있으면 덮어쓰지 않는다.
 * @returns {Promise<number>} 복사한 그림 수
 */
const copyDocumentImages = async (content, fromDir, toDir) => {
  if (path.resolve(fromDir) === path.resolve(toDir)) return 0;
  let copied = 0;
  for (const relative of relativeImagePaths(content)) {
    const source = path.join(fromDir, relative);
    const target = path.join(toDir, relative);
    if (!(await exists(source)) || (await exists(target))) continue;
    try {
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      await fs.promises.copyFile(source, target, fs.constants.COPYFILE_EXCL);
      copied += 1;
    } catch {
      // 복사하지 못한 그림은 건너뛴다 (문서 저장은 이미 끝났다)
    }
  }
  return copied;
};

module.exports = {
  IMAGE_EXTENSIONS,
  copyDocumentImages,
  imageFileName,
  isDocumentAssetPath,
  isImagePath,
  mimeTypeOf,
  relativeImagePaths,
  saveDocumentImage,
};
