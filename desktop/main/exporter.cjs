// 내보내기: 파일 하나로 된 HTML, PDF
//
// 문서가 가리키는 로컬 이미지는 data: 주소로, 로컬 CSS는 <style>로 넣어 HTML 파일 하나만 보내도 그대로 보이게 한다.
// PDF·인쇄는 보이지 않는 창에 그 HTML을 띄워 찍는다. 문서의 스크립트는 실행하지 않는다.
const { BrowserWindow } = require("electron");
const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { fileURLToPath } = require("node:url");
const { isImagePath, mimeTypeOf } = require("./images.cjs");
const { waitForPrintResources } = require("./printReady.cjs");

const ASSET_PREFIX = "wenote-asset:";

/** 문서 안 주소를 로컬 파일 경로로. 인터넷·data: 주소면 null */
const localPathOf = (url, baseDir) => {
  const value = url.trim();
  if (!value || /^(data|https?|blob|mailto|about|javascript):/i.test(value) || value.startsWith("//") || value.startsWith("#")) return null;
  try {
    if (value.startsWith(ASSET_PREFIX)) {
      const decoded = decodeURIComponent(new URL(value).pathname);
      return path.resolve(decoded.replace(/^\/+(?=[a-zA-Z]:)/, ""));
    }
    if (/^file:/i.test(value)) return fileURLToPath(value);
    const decoded = decodeURIComponent(value.split(/[?#]/)[0]);
    if (path.isAbsolute(decoded)) return decoded;
    return baseDir ? path.resolve(baseDir, decoded) : null;
  } catch {
    return null;
  }
};

const replaceAsync = async (text, pattern, replacer) => {
  const tasks = [];
  text.replace(pattern, (...args) => {
    tasks.push(replacer(...args));
    return "";
  });
  const results = await Promise.all(tasks);
  let index = 0;
  return text.replace(pattern, () => results[index++]);
};

const toDataUrl = async (filePath) => `data:${mimeTypeOf(filePath)};base64,${(await fs.promises.readFile(filePath)).toString("base64")}`;

/**
 * 로컬 이미지·CSS를 HTML 안에 넣는다. 읽지 못한 파일은 주소를 그대로 둔다.
 * @param {string} html
 * @param {string|null} baseDir 문서 폴더 (상대 경로 기준)
 */
const inlineLocalAssets = async (html, baseDir) => {
  let result = await replaceAsync(html, /<img\b[^>]*>/gi, async (tag) => {
    const match = tag.match(/(\ssrc\s*=\s*)(["'])(.*?)\2/i);
    const filePath = match && localPathOf(match[3].replace(/&amp;/g, "&"), baseDir);
    if (!filePath || !isImagePath(filePath)) return tag;
    try {
      return tag.replace(match[0], `${match[1]}${match[2]}${await toDataUrl(filePath)}${match[2]}`);
    } catch {
      return tag;
    }
  });
  result = await replaceAsync(result, /<link\b[^>]*>/gi, async (tag) => {
    if (!/\brel\s*=\s*["']?stylesheet/i.test(tag)) return tag;
    const href = tag.match(/\shref\s*=\s*(["'])(.*?)\1/i);
    const filePath = href && localPathOf(href[2].replace(/&amp;/g, "&"), baseDir);
    if (!filePath || path.extname(filePath).toLowerCase() !== ".css") return tag;
    try {
      const css = await fs.promises.readFile(filePath, "utf8");
      return `<style>\n${css.replace(/<\/style/gi, "<\\/style")}\n</style>`;
    } catch {
      return tag;
    }
  });
  return result;
};

const injectIntoHead = (html, snippet, { atEnd = false } = {}) => {
  if (atEnd && /<\/head\s*>/i.test(html)) return html.replace(/<\/head\s*>/i, `${snippet}\n</head>`);
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, (tag) => `${tag}\n${snippet}`);
  if (/<!doctype[^>]*>/i.test(html)) return html.replace(/<!doctype[^>]*>/i, (tag) => `${tag}\n${snippet}`);
  return `${snippet}\n${html}`;
};

/**
 * 내보낼 HTML을 보이지 않는 창에 띄운다. 쓰고 나면 close()를 부른다.
 * @param {string} html 파일 하나로 된 HTML (inlineLocalAssets를 거친 것)
 * @param {object} options
 * @param {string|null} options.baseUrl 남은 상대 주소(CSS 안 글꼴 등)를 읽을 기준 주소
 * @param {string} [options.fontCss] 인터넷 없이도 글꼴이 같도록 넣는 @font-face
 * @param {string} [options.extraCss] 문서 서식 뒤에 넣을 서식 (인쇄 용지 등)
 * @param {string} [options.title] 인쇄 대기열에 보일 문서 이름
 */
const openPrintable = async (html, { baseUrl, fontCss, extraCss, title }) => {
  let printable = html;
  if (baseUrl && !/<base\b/i.test(printable)) printable = injectIntoHead(printable, `<base href="${baseUrl}">`);
  if (title) {
    const safe = String(title).replace(/[<&]/g, "");
    printable = /<title\b/i.test(printable)
      ? printable.replace(/<title\b[^>]*>[^]*?<\/title>/i, `<title>${safe}</title>`)
      : injectIntoHead(printable, `<title>${safe}</title>`);
  }
  // 문서의 글꼴 선언보다 뒤에 두어, 인터넷이 없어 문서의 글꼴을 받지 못해도 앱에 든 글꼴로 그린다
  if (fontCss) printable = injectIntoHead(printable, `<style>${fontCss}</style>`, { atEnd: true });
  if (extraCss) printable = injectIntoHead(printable, `<style>${extraCss}</style>`, { atEnd: true });
  const temp = path.join(os.tmpdir(), `wenote-pdf-${crypto.randomUUID()}.html`);
  await fs.promises.writeFile(temp, printable, "utf8");
  const win = new BrowserWindow({ show: false, width: 1000, height: 1400, webPreferences: { javascript: false, sandbox: true } });
  const close = () => {
    if (!win.isDestroyed()) win.destroy();
    fs.promises.rm(temp, { force: true }).catch(() => {});
  };
  try {
    await win.loadFile(temp);
    await waitForPrintResources(win.webContents);
  } catch (error) {
    close();
    throw error;
  }
  return { contents: win.webContents, close };
};

const inches = (mm) => mm / 25.4;

/**
 * @param {string} html 파일 하나로 된 HTML (inlineLocalAssets를 거친 것)
 * @param {object} options
 * @param {string|null} options.baseUrl 남은 상대 주소(CSS 안 글꼴 등)를 읽을 기준 주소
 * @param {string} [options.fontCss] 인터넷 없이도 글꼴이 같도록 넣는 @font-face
 * @param {{ paperWidth: number, paperHeight: number, margin: object }} [options.page] 문서에 @page가 없을 때 쓸 용지 (mm)
 * @returns {Promise<Buffer>}
 */
const renderPdf = async (html, { baseUrl, fontCss, page }) => {
  const { contents, close } = await openPrintable(html, { baseUrl, fontCss });
  try {
    return await contents.printToPDF({
      printBackground: true,
      // 문서의 @page가 있으면 그것을, 없으면 편집 용지를 쓴다
      preferCSSPageSize: true,
      pageSize: page ? { width: inches(page.paperWidth), height: inches(page.paperHeight) } : "A4",
      margins: page
        ? { top: inches(page.margin.top), bottom: inches(page.margin.bottom), left: inches(page.margin.left), right: inches(page.margin.right) }
        : undefined,
      generateDocumentOutline: true,
      displayHeaderFooter: false,
    });
  } finally {
    close();
  }
};

/** 편집 용지를 @page로 (문서에 @page가 없을 때만 쓴다) */
const pageCss = (page) =>
  page ? `@page{size:${page.paperWidth}mm ${page.paperHeight}mm;margin:${page.margin.top}mm ${page.margin.right}mm ${page.margin.bottom}mm ${page.margin.left}mm}` : "";

/**
 * 인쇄 창을 띄워 인쇄한다. PDF 내보내기와 같은 HTML·용지를 쓰므로 종이와 PDF의 쪽이 같다.
 * 머리글·바닥글(날짜·파일 경로)은 넣지 않는다.
 * @param {string} html 파일 하나로 된 HTML (inlineLocalAssets를 거친 것)
 * @param {object} options renderPdf와 같고, title은 인쇄 대기열에 보일 이름
 * @param {string} [options.toPdf] 점검용: 인쇄 창 대신 이 경로에 PDF로 찍는다
 * @returns {Promise<{ success: boolean, canceled?: boolean } | { error: string }>}
 */
const printDocument = async (html, { baseUrl, fontCss, page, title, toPdf }) => {
  const { contents, close } = await openPrintable(html, { baseUrl, fontCss, title, extraCss: /@page\b/.test(html) ? "" : pageCss(page) });
  try {
    if (toPdf) {
      await fs.promises.writeFile(toPdf, await contents.printToPDF({ printBackground: true, preferCSSPageSize: true, displayHeaderFooter: false }));
      return { success: true };
    }
    return await new Promise((resolve) => {
      contents.print({ printBackground: true }, (success, reason) =>
        resolve(success ? { success } : /cancel/i.test(reason || "") ? { success: false, canceled: true } : { error: `인쇄하지 못했어요 (${reason}).` })
      );
    });
  } finally {
    close();
  }
};

module.exports = { inlineLocalAssets, injectIntoHead, localPathOf, printDocument, renderPdf };
