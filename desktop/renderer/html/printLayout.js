// 스크립트가 내용을 보여 주는 HTML(발표 슬라이드 등)을 "문서 모양 그대로" 편집 화면에서 보이게 한다.
//
// 편집 화면은 문서의 스크립트를 돌리지 않는다(sandbox). 그래서 슬라이드처럼 처음에는 모두 숨겨 두고(display:none)
// 스크립트가 한 장씩 보여 주는 문서는 빈 종이로 보인다. 이런 문서는 보통 인쇄 서식(@media print)에 모든 장을
// 펼친 모양을 따로 적어 둔다. 편집 화면에서만 그 인쇄 서식을 화면에도 적용해, 인쇄(PDF)할 때 모양 그대로 고치게 한다.
// 바꾸는 것은 화면의 스타일 규칙(CSSOM)뿐이다. <style> 글자는 그대로라 저장한 파일의 서식은 바뀌지 않는다.

// 보이는 글자가 문서 글자의 이만큼도 안 되면 "내용이 숨어 있다"고 본다
const HIDDEN_RATIO = 0.2;
// 이보다 글자가 적은 문서는 따지지 않는다 (그림만 있는 문서 등)
const MIN_TEXT = 40;

const NOT_TEXT = "script, style, template, noscript, head";

/** 문서의 글자 수 (스크립트·스타일 안 글자는 빼고) */
const documentTextLength = (doc) => {
  const body = doc.body;
  if (!body) return 0;
  let total = body.textContent.replace(/\s+/g, "").length;
  for (const element of body.querySelectorAll(NOT_TEXT)) total -= element.textContent.replace(/\s+/g, "").length;
  return Math.max(0, total);
};

/** 화면에 보이는 글자 수 (숨은 요소의 글자는 innerText에 들어가지 않는다) */
const visibleTextLength = (doc) => (doc.body?.innerText || "").replace(/\s+/g, "").length;

/** 인쇄용 @media 규칙들 (다른 규칙 안에 든 것까지) */
const printRules = (doc) => {
  const found = [];
  const walk = (rules) => {
    for (const rule of rules || []) {
      if (rule.media && /\bprint\b/i.test(rule.media.mediaText) && !/\bscreen\b/i.test(rule.media.mediaText) && rule.cssRules) found.push(rule);
      if (rule.cssRules) walk(rule.cssRules);
    }
  };
  for (const sheet of doc.styleSheets) {
    try {
      walk(sheet.cssRules);
    } catch {
      // 다른 주소의 서식 파일은 읽을 수 없다
    }
  }
  return found;
};

/**
 * 편집 화면 문서를 보고, 내용이 스크립트 없이는 숨어 있으면 인쇄 서식을 화면에 적용한다.
 * @param {Document} doc 편집 화면(iframe)의 문서
 * @returns {"print"|"hidden"|null} "print": 인쇄 모양으로 펼쳤다, "hidden": 숨어 있는데 펼칠 서식이 없다, null: 그대로 보인다
 */
export const revealScriptedDocument = (doc) => {
  const total = documentTextLength(doc);
  if (total < MIN_TEXT || visibleTextLength(doc) >= total * HIDDEN_RATIO) return null;
  const rules = printRules(doc);
  if (!rules.length) return "hidden";
  for (const rule of rules) rule.media.mediaText = remember(rule.media).replace(/\bprint\b/gi, "all");
  return "print";
};

// 바꾸기 전 매체 조건 (되돌릴 때 쓴다)
const originalMedia = new WeakMap();
const remember = (media) => {
  if (!originalMedia.has(media)) originalMedia.set(media, media.mediaText);
  return originalMedia.get(media);
};

/** 인쇄할 때 맞는 조건으로: print는 화면에도 맞게(all), screen은 맞지 않게(not all). 나머지(너비 조건 등)는 그대로 */
export const printMediaText = (text) =>
  text
    .split(",")
    .map((query) => {
      const value = query.trim();
      if (/^not\s+print\b/i.test(value)) return "not all";
      if (/^not\s+screen\b/i.test(value)) return value.replace(/^not\s+screen\b/i, "all");
      if (/\bprint\b/i.test(value)) return value.replace(/\bprint\b/i, "all");
      if (/\bscreen\b/i.test(value)) return "not all";
      return value;
    })
    .join(", ");

/** 문서의 매체 조건 목록 (<style media>·<link media>와 @media 규칙, 다른 규칙 안에 든 것까지) */
const mediaLists = (doc) => {
  const lists = [];
  const walk = (rules) => {
    for (const rule of rules || []) {
      if (rule.media && rule.cssRules) lists.push(rule.media);
      if (rule.cssRules) walk(rule.cssRules);
    }
  };
  for (const sheet of doc.styleSheets) {
    if (sheet.media?.length) lists.push(sheet.media);
    try {
      walk(sheet.cssRules);
    } catch {
      // 다른 주소의 서식 파일은 규칙을 읽을 수 없다
    }
  }
  return lists;
};

/**
 * 쪽 윤곽: 화면에도 인쇄(PDF) 서식을 쓴다. 문서의 @media print 규칙을 적용하고 @media screen 규칙은 끈다.
 * 그래야 인쇄용으로 슬라이드를 쪽마다 펼치거나 메뉴를 숨기는 문서가 쪽 윤곽에서도 PDF와 같은 쪽 수가 된다
 * (예: 화면 1쪽 · PDF 13쪽). 바꾸는 것은 화면의 스타일 규칙(CSSOM)뿐이라 파일의 서식은 그대로다.
 */
export const emulatePrintMedia = (doc) => {
  for (const media of mediaLists(doc)) {
    const text = printMediaText(remember(media));
    if (media.mediaText !== text) media.mediaText = text;
  }
};

/** 쪽 윤곽을 끄면 원래 매체 조건으로 되돌린다 */
export const restoreMedia = (doc) => {
  for (const media of mediaLists(doc)) {
    if (originalMedia.has(media) && media.mediaText !== originalMedia.get(media)) media.mediaText = originalMedia.get(media);
  }
};
