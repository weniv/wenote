// 편집 용지 (한글의 F7): 용지 종류·방향·여백
//
// 마크다운 문서는 용지 설정을 이 컴퓨터(앱 설정)에 파일별로 기억한다. 마크다운에는 용지를 적을 자리가 없어서다.
// HTML 문서는 문서 안 인쇄 서식(@page)이 용지 설정이다. 바꾸면 <style data-wenote-page>로 문서에 적는다.
// PDF 내보내기와 쪽 윤곽(화면)이 같은 값을 쓴다. DOM 없이 동작한다.

export const PAPER_SIZES = [
  { key: "A4", label: "A4", width: 210, height: 297 },
  { key: "A3", label: "A3", width: 297, height: 420 },
  { key: "A5", label: "A5", width: 148, height: 210 },
  { key: "B4", label: "B4 (JIS)", width: 257, height: 364 },
  { key: "B5", label: "B5 (JIS)", width: 182, height: 257 },
  { key: "Letter", label: "Letter", width: 215.9, height: 279.4 },
  { key: "Legal", label: "Legal", width: 215.9, height: 355.6 },
];
const PAPER_BY_KEY = Object.fromEntries(PAPER_SIZES.map((paper) => [paper.key.toLowerCase(), paper]));

/** 기본 편집 용지: A4 세로. 좌우 여백은 한글 기본(30mm)보다 좁은 20mm로 본문을 넓게 쓴다. */
export const DEFAULT_PAGE_SETUP = {
  paper: "A4",
  width: 210,
  height: 297,
  orientation: "portrait",
  margin: { top: 20, right: 20, bottom: 15, left: 20 },
};

const MM_PER = { mm: 1, cm: 10, in: 25.4, pt: 25.4 / 72, px: 25.4 / 96, pc: 25.4 / 6 };
export const MM_TO_PX = 96 / 25.4;
// 본문 폭이 이보다 좁으면 쓸 수 없다
const MIN_CONTENT_MM = 30;

const round = (value) => Math.round(value * 10) / 10;
const clampMargin = (value, fallback) => (Number.isFinite(value) && value >= 0 ? round(value) : fallback);

/** 값이 빠지거나 잘못된 설정을 쓸 수 있는 설정으로 고친다 */
export const normalizePageSetup = (setup) => {
  const base = DEFAULT_PAGE_SETUP;
  const known = PAPER_BY_KEY[String(setup?.paper || "").toLowerCase()];
  const width = known ? known.width : Number(setup?.width);
  const height = known ? known.height : Number(setup?.height);
  const valid = Number.isFinite(width) && Number.isFinite(height) && width >= 50 && height >= 50 && width <= 2000 && height <= 2000;
  const margin = setup?.margin || {};
  const normalized = {
    paper: known ? known.key : valid ? "custom" : base.paper,
    width: valid ? round(width) : base.width,
    height: valid ? round(height) : base.height,
    orientation: setup?.orientation === "landscape" ? "landscape" : "portrait",
    margin: {
      top: clampMargin(Number(margin.top), base.margin.top),
      right: clampMargin(Number(margin.right), base.margin.right),
      bottom: clampMargin(Number(margin.bottom), base.margin.bottom),
      left: clampMargin(Number(margin.left), base.margin.left),
    },
  };
  return normalized;
};

/** 방향을 반영한 용지 크기와 본문(여백 안) 크기 (mm) */
export const pageGeometry = (setup) => {
  const { width, height, orientation, margin } = normalizePageSetup(setup);
  const [paperWidth, paperHeight] = orientation === "landscape" ? [Math.max(width, height), Math.min(width, height)] : [Math.min(width, height), Math.max(width, height)];
  return {
    paperWidth,
    paperHeight,
    contentWidth: paperWidth - margin.left - margin.right,
    contentHeight: paperHeight - margin.top - margin.bottom,
    margin,
  };
};

/** 저장할 수 있는 설정인지. 안 되면 까닭을 돌려준다. */
export const validatePageSetup = (setup) => {
  const { contentWidth, contentHeight } = pageGeometry(setup);
  if (contentWidth < MIN_CONTENT_MM) return "왼쪽·오른쪽 여백이 너무 커요. 본문 폭이 3cm보다 넓어야 해요.";
  if (contentHeight < MIN_CONTENT_MM) return "위쪽·아래쪽 여백이 너무 커요. 본문 높이가 3cm보다 높아야 해요.";
  return "";
};

/** 상태 막대 등에 쓰는 짧은 이름 (예: A4 세로) */
export const describePageSetup = (setup) => {
  const normalized = normalizePageSetup(setup);
  const name = normalized.paper === "custom" ? `${normalized.width}×${normalized.height}mm` : normalized.paper;
  return `${name} ${normalized.orientation === "landscape" ? "가로" : "세로"}`;
};

const mm = (value) => `${round(value)}mm`;

/** 인쇄 서식 (@page) */
export const toPageCss = (setup) => {
  const normalized = normalizePageSetup(setup);
  const { margin } = normalized;
  const size =
    normalized.paper === "custom"
      ? (() => {
          const { paperWidth, paperHeight } = pageGeometry(normalized);
          return `${mm(paperWidth)} ${mm(paperHeight)}`;
        })()
      : `${normalized.paper} ${normalized.orientation}`;
  return `@page { size: ${size}; margin: ${mm(margin.top)} ${mm(margin.right)} ${mm(margin.bottom)} ${mm(margin.left)}; }`;
};

const toMm = (token) => {
  const match = String(token).trim().match(/^(-?\d*\.?\d+)(mm|cm|in|pt|px|pc)?$/i);
  if (!match) return NaN;
  const value = Number(match[1]);
  if (!match[2]) return value === 0 ? 0 : NaN;
  return value * MM_PER[match[2].toLowerCase()];
};

const expandBox = (values) => {
  const [top, right = top, bottom = top, left = right] = values;
  return { top, right, bottom, left };
};

/**
 * HTML 원문의 @page에서 용지 설정을 읽는다 (마지막 @page를 쓴다). 없으면 null.
 * 읽을 수 없는 값은 기본값으로 채운다.
 */
export const parsePageCss = (html) => {
  const rules = [...html.matchAll(/@page\s*(?::[a-z-]+\s*)?\{([^{}]*)\}/gi)];
  if (!rules.length) return null;
  const declarations = {};
  for (const [, body] of rules) {
    for (const part of body.split(";")) {
      const [name, ...rest] = part.split(":");
      if (name && rest.length) declarations[name.trim().toLowerCase()] = rest.join(":").trim();
    }
  }
  if (!declarations.size && !Object.keys(declarations).some((name) => name.startsWith("margin"))) return null;
  let setup = { ...DEFAULT_PAGE_SETUP, margin: { ...DEFAULT_PAGE_SETUP.margin } };
  if (declarations.size) {
    const tokens = declarations.size.split(/\s+/).filter(Boolean);
    const orientation = tokens.find((token) => /^(portrait|landscape)$/i.test(token));
    const named = tokens.find((token) => PAPER_BY_KEY[token.toLowerCase()]);
    const lengths = tokens.map(toMm).filter(Number.isFinite);
    if (named) setup = { ...setup, paper: PAPER_BY_KEY[named.toLowerCase()].key };
    else if (lengths.length) {
      const [width, height = width] = lengths;
      const known = PAPER_SIZES.find((paper) => [paper.width, paper.height].sort().join() === [round(width), round(height)].sort().join());
      setup = known ? { ...setup, paper: known.key } : { ...setup, paper: "custom", width, height };
      if (!orientation && width > height) setup.orientation = "landscape";
    }
    if (orientation) setup.orientation = orientation.toLowerCase();
  }
  if (declarations.margin) {
    const values = declarations.margin.split(/\s+/).map(toMm);
    if (values.length && values.every(Number.isFinite)) setup.margin = expandBox(values);
  }
  for (const side of ["top", "right", "bottom", "left"]) {
    const value = toMm(declarations[`margin-${side}`] ?? "");
    if (Number.isFinite(value)) setup.margin[side] = value;
  }
  return normalizePageSetup(setup);
};

const PAGE_STYLE = /<style\b[^>]*\bdata-wenote-page\b[^>]*>[^]*?<\/style>/i;

/** HTML에 용지 설정(@page)을 적는다. 이전에 wenote가 적은 것이 있으면 바꾼다. 문서의 다른 서식보다 뒤에 둔다. */
export const applyPageStyle = (html, setup) => {
  const style = `<style data-wenote-page>${toPageCss(setup)}</style>`;
  if (PAGE_STYLE.test(html)) return html.replace(PAGE_STYLE, style);
  if (/<\/head\s*>/i.test(html)) return html.replace(/<\/head\s*>/i, (tag) => `${style}\n${tag}`);
  if (/<head\b[^>]*>/i.test(html)) return html.replace(/<head\b[^>]*>/i, (tag) => `${tag}\n${style}`);
  if (/<!doctype[^>]*>/i.test(html)) return html.replace(/<!doctype[^>]*>/i, (tag) => `${tag}\n${style}`);
  return `${style}\n${html}`;
};
