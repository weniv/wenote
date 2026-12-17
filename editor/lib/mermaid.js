// 편집기·교안 읽기·HTML/PDF 내보내기가 함께 쓰는 Mermaid 디자인.
// 원고의 classDef/style/frontmatter는 그대로 Mermaid에 넘겨 작성자가 지정한 서식을 유지한다.
import { canAutoLoad, hasAssetRule } from "./assetTrust";

const FONT_FAMILY = '"Pretendard", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif';

// 불러오지 않는 그림 자리에 넣는 1×1 투명 그림 (빈 주소를 주면 Mermaid가 그림이 뜨기를 끝없이 기다린다)
const BLANK_IMAGE = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==";
const isInlineAddress = (url) => /^(?:data:image\/|#)/i.test(url);
// 역슬래시(이스케이프)가 든 주소는 풀어 보지 않고 막는다
const mayLoad = (url) => !url.includes("\\") && (isInlineAddress(url) || canAutoLoad(url));

// ── 노드 속성 묶음 @{ … } ─────────────────────────────────────────────────────
// 끝은 Mermaid의 글자 나누기와 똑같이 찾는다: 큰따옴표로 싼 글 안의 }만 끝이 아니다(역슬래시·작은따옴표는 뜻이 없다).
const SHAPE_DATA = /@\{(?:"[^"]*"|[^}"])*\}/g;
// 읽지 못한 묶음 대신 넣는 것 (그 노드는 보통 네모로 그려진다)
const SAFE_SHAPE = "@{ shape: rect }";
// '키: 값' 하나. 키는 글자만, 값은 한 줄 안의 따옴표 글이나 따옴표 없는 글(': '·주석·별칭·태그·겹친 묶음은 받지 않는다).
const PAIR_KEY = `(?:"([A-Za-z_]+)"|'([A-Za-z_]+)'|([A-Za-z_]+))`;
const PAIR_VALUE = `("[^"\\n\\r]*"|'[^'\\n\\r]*'|(?:[^\\s,"'{}[\\]&*!|>#%@\`\\\\:]|:(?![\\s,]|$))(?:[^,"'{}[\\]#\\\\\\n\\r:]|:(?![\\s,]|$))*)`;
// 한 줄 묶음(Mermaid가 { … }로 싸서 읽는다): 쌍 사이는 쉼표
const FLOW_PAIR = new RegExp(`[ \\t]*${PAIR_KEY}[ \\t]*:[ \\t]*${PAIR_VALUE}[ \\t]*(,|$)`, "y");
// 여러 줄 묶음(줄마다 한 쌍): 줄 전체가 쌍 하나
const LINE_PAIR = new RegExp(`^([ \\t]*)${PAIR_KEY}[ \\t]*:[ \\t]*${PAIR_VALUE}[ \\t]*$`);

const guardValue = (key, raw) => {
  if (key.toLowerCase() !== "img") return raw;
  const url = (/^["']/.test(raw) ? raw.slice(1, -1) : raw).trim();
  return mayLoad(url) ? raw : `"${BLANK_IMAGE}"`;
};

/**
 * 속성 묶음 하나를 따진다. img 키가 생길 수 있는 묶음만 본다: 글자 그대로 'img'가 든 것.
 * 역슬래시가 든 묶음은 읽어 보지 않고 버린다 — YAML은 \" 를 이스케이프로 읽어 따옴표 짝이 여기와 달라지고, 이스케이프로 키를
 * 만들 수도 있다. 나머지는 Mermaid가 YAML에 넘기는 모양대로 읽는다: 한 줄 묶음은 쉼표로 나눈 쌍들, 여러 줄 묶음은 같은 들여쓰기의
 * 한 줄 한 쌍. 그렇게 끝까지 읽히면 img 값만 규칙에 비춰 바꾸고, 읽히지 않으면(별칭·태그·주석·다음 줄로 이어 쓴 값·어긋난 따옴표·
 * 들여쓰기가 다른 줄) 묶음째 버린다. 읽힌 모양에서는 YAML이 보는 키가 여기서 읽은 키와 같다.
 */
const guardShapeData = (block) => {
  const body = block.slice(2, -1);
  if (body.includes("\\")) return SAFE_SHAPE;
  if (!/img/i.test(body)) return block;
  // 줄을 나누는 다른 글자(혼자 쓴 CR, U+0085·2028·2029)가 있으면 읽지 않는다
  if (/\r(?!\n)|[\u0085\u2028\u2029]/.test(body)) return SAFE_SHAPE;
  if (!body.includes("\n")) {
    let out = "@{";
    let at = 0;
    while (body.slice(at).trim()) {
      FLOW_PAIR.lastIndex = at;
      const pair = FLOW_PAIR.exec(body);
      if (!pair) return SAFE_SHAPE;
      const [whole, key1, key2, key3, raw, end] = pair;
      const value = guardValue(key1 || key2 || key3, raw);
      const before = whole.indexOf(raw, whole.indexOf(":"));
      out += whole.slice(0, before) + value + whole.slice(before + raw.length);
      at += whole.length;
      // 쉼표 없이 끝났는데 뒤에 글이 더 있으면 쌍이 아니다
      if (!end && body.slice(at).trim()) return SAFE_SHAPE;
    }
    return `${out}${body.slice(at)}}`;
  }
  let indent = null;
  const lines = body.split(/\r?\n/).map((line) => {
    if (!line.trim()) return line;
    const pair = LINE_PAIR.exec(line);
    if (!pair) return null;
    const [, lead, key1, key2, key3, raw] = pair;
    // 들여쓰기가 다른 줄은 앞 줄 값에 이어 붙는 글일 수 있다
    if (indent === null) indent = lead;
    if (lead !== indent) return null;
    const value = guardValue(key1 || key2 || key3, raw);
    const before = line.indexOf(raw, line.indexOf(":"));
    return line.slice(0, before) + value + line.slice(before + raw.length);
  });
  if (lines.includes(null)) return SAFE_SHAPE;
  // 첫 줄(@{ 바로 뒤)에 쌍이 붙어 있으면 여러 줄 묶음의 들여쓰기를 알 수 없다
  if (body.split(/\r?\n/)[0].trim()) return SAFE_SHAPE;
  return `@{${lines.join(body.includes("\r\n") ? "\r\n" : "\n")}}`;
};

// ── Mermaid가 원고를 읽는 차례 ────────────────────────────────────────────────
// Mermaid는 글자를 나누기 전에 원고를 손본다(preprocessDiagram, 11.17·12.2가 같다): 줄바꿈을 \n으로, <태그 …> 안의 ="…"를 ='…'로,
// 맨 앞 frontmatter를 떼고, %%{ … }%% 지시문을 어디에 있든 지우고(앞뒤 글자가 붙는다: sty%%{x}%%le → style), %% 주석 줄을 지운다.
// 이 차례를 건너뛰고 원고를 보면 Mermaid와 다른 글을 보게 된다(2026-11-23 독립 검토: 주석 줄에 숨긴 }·", 지시문 뒤에 붙인 서식 줄).
// 그래서 같은 차례로 다듬은 글을 보고, 그 글을 Mermaid에 넘긴다(Mermaid가 한 번 더 다듬어도 달라지지 않는다).
const cleanupText = (code) =>
  code.replace(/\r\n?/g, "\n").replace(/<(\w+)([^>]*)>/g, (whole, tag, attributes) => `<${tag}${attributes.replace(/="([^"]*)"/g, "='$1'")}>`);
const MERMAID_FRONTMATTER = /^([^\S\n\r]*)-{3}\s*[\n\r](.*?)[\n\r]\1-{3}\s*[\n\r]+/s;
const MERMAID_DIRECTIVE = /%{2}{\s*(?:(\w+)\s*:|(\w+))\s*(?:(\w+)|((?:(?!}%{2}).|\r?\n)*))?\s*(?:}%{2})?/gi;
const MERMAID_COMMENT = /^\s*%%(?!{)[^\n]+\n?/gm;
// Mermaid가 받는 가장 긴 원고(maxTextSize 기본값). 더 긴 글은 Mermaid도 그리지 않는다
const MAX_SOURCE = 50000;
// 본문에서 지시문을 빼(뺀 것은 directives에 모은다) 주석 줄을 지운다. 지시문을 뺀 자리에서 새 지시문이 생기지 않을 때까지 되풀이한다
const stripLikeMermaid = (text, directives) => {
  let body = text;
  for (let round = 0; ; round += 1) {
    const next = body.replace(MERMAID_DIRECTIVE, (whole) => {
      directives.push(whole);
      return "";
    });
    if (next === body) break;
    if (round > 20) return null;
    body = next;
  }
  return body.replace(MERMAID_COMMENT, "").trimStart();
};

// ── 서식(CSS)이 되는 곳 ───────────────────────────────────────────────────────
// style·classDef·linkStyle 같은 서식 줄(줄 맨 앞이나 ; 뒤. 앞의 빈칸은 Mermaid처럼 줄바꿈이 아닌 모든 빈칸 글자)
const STYLE_STATEMENT = /(^|;)([^\S\r\n]*(?:style|classDef|linkStyle|cssClass|UpdateElementStyle|UpdateRelStyle|UpdateBoundaryStyle)\b[^\n;]*)/gim;
const CSS_URL = /url\(\s*(["']?)([^)"']*)\1\s*\)/gi;
const CSS_IMAGE_SET = /(?:-webkit-)?image-set\s*\([^)]*\)?/gi;
const guardCss = (css) =>
  css
    .replace(CSS_IMAGE_SET, "none")
    .replace(CSS_URL, (whole, quote, url) => (mayLoad(url.trim()) ? whole : "none"));
// CSS 이스케이프를 푼다: \75 → u, \( → (
const unescapeCss = (css) =>
  css.replace(/\\(?:([0-9a-fA-F]{1,6})[ \t\n\r\f]?|([^\n\r\f0-9a-fA-F]))/g, (whole, hex, char) => {
    if (!hex) return char;
    const code = parseInt(hex, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "�";
  });
// 주소를 부르는 CSS 함수. 문서 안 조각(#…)과 글에 든 그림(data:image/)은 요청이 없어 남긴다
const CSS_FETCH = /(url|image-set)\((?!\s*["']?(?:#|data:image\/))/gi;
const fetchesByCss = (value) => {
  const plain = value.includes("\\") ? unescapeCss(value) : value;
  CSS_FETCH.lastIndex = 0;
  return CSS_FETCH.test(plain);
};
// 서식 줄에는 역슬래시가 필요 없다: CSS 이스케이프(\75rl( = url()로 검사를 비켜 가지 못하게 지운다. 그리고 주소를 부르는 함수는
// 인수를 읽어 보지 않고 이름째 끊는다 — 따옴표 안의 ")"·닫지 않은 url( 처럼 CSS가 여기와 다르게 읽는 꼴이 있고(2026-11-23 검토),
// Mermaid가 주소 속 #이름; 을 다른 글자로 바꿔 호스트가 달라지기도 해서, 규칙에 맞는 주소도 서식 줄에서는 불러오지 않는다.
const guardStatement = (whole, lead, statement) =>
  lead +
  statement
    .replace(/\\/g, "")
    .replace(CSS_IMAGE_SET, "none")
    .replace(CSS_URL, (match, quote, url) => (isInlineAddress(url.trim()) ? match : "none"))
    .replace(CSS_FETCH, "$1 (");
// 시퀀스 그림의 참여자 속성(properties·details)은 주소를 그림으로 불러온다. 쓰임이 드물어 시퀀스 그림에서는 줄째 뺀다
const IS_SEQUENCE = /^\s*sequenceDiagram\b/m;
const ACTOR_PROPERTIES = /(^|;)[^\S\r\n]*(?:properties|details)[^\S\r\n]+[^\n;]*/gim;

const guardBody = (body) =>
  (IS_SEQUENCE.test(body) ? body.replace(ACTOR_PROPERTIES, "$1") : body).replace(SHAPE_DATA, guardShapeData).replace(STYLE_STATEMENT, guardStatement);

/**
 * 저절로 불러올 수 없는 주소가 그리는 도중에 불려 오지 않게 Mermaid 원고를 고친다 (제품이 lib/host.js에 규칙을 둔 때만).
 * 원고 자체는 그대로 두고 그릴 글만 바꾼다: Mermaid가 읽는 차례대로 다듬은 뒤(지시문은 맨 뒤로 옮긴다) 속성 묶음·서식 줄·참여자
 * 속성을 거른다. 거른 글을 다시 다듬어도 달라지지 않을 때까지 되풀이하고, 끝내 달라지거나 너무 긴 글은 빈 글을 돌려준다(그리지 않는다).
 * 라벨 속 HTML(<img> 등)과 themeCSS는 여기서 다루지 않고 guardedConfig가 막는다. 여기를 빠져나간 것은 그리기 전에 Mermaid가 읽은
 * 결과를 보고 막는다(loadsOutside).
 */
export const guardMermaidSource = (source) => {
  const text = String(source ?? "");
  if (!hasAssetRule()) return text;
  if (text.length > MAX_SOURCE) return "";
  const clean = cleanupText(text);
  const head = clean.match(MERMAID_FRONTMATTER)?.[0] ?? "";
  const directives = [];
  let body = clean.slice(head.length);
  for (let round = 0; ; round += 1) {
    const stripped = stripLikeMermaid(body, directives);
    if (stripped === null || round > 8) return "";
    const guarded = guardBody(stripped);
    if (stripped === body && guarded === body) break;
    body = guarded;
  }
  // 설정 글(frontmatter·지시문)은 YAML·JSON으로 읽혀 색·선 값이 그림의 fill·stroke에 그대로 들어간다(sankey linkColor 등).
  // 역슬래시가 있으면 읽힌 값이 쓴 글자와 달라질 수 있고(url( = url(, \75rl( = url(), 따옴표 안의 ")"·닫지 않은 url( 은
  // 위에서 지우지 못한다. 그런 글이 남으면 그리지 않는다(2026-11-23 5차 검토).
  const config = [head, ...directives].map((part) => guardCss(part));
  if (config.some((part) => part.includes("\\") || fetchesByCss(part))) return "";
  const tail = config.slice(1).join("\n");
  // 원고 맨 앞이 frontmatter가 아니었으면 줄을 하나 둔다: 주석·지시문을 뺀 본문이 ---로 시작해도 Mermaid가 그것을 frontmatter(설정)로
  // 읽지 않게 한다(원래 원고에서는 설정이 아니던 글이 설정이 되면 안 된다).
  const looksLikeHead = !head && /^[^\S\n\r]*-{3}/.test(body);
  return `${config[0]}${looksLikeHead ? "\n" : ""}${body}${tail ? `\n${tail}` : ""}`;
};

// ── Mermaid가 읽은 결과 보기 ──────────────────────────────────────────────────
const REFUSED = "바깥 주소를 불러오는 글이 있어 그리지 않았어요.";
// 서식이 되는 값의 이름(styles·cssStyles·labelStyle·textStyles·color·fill …)
const STYLE_KEY = /style|css|color|fill|stroke|background/i;
// 자료를 함수로만 내주는 그림에서 불러 볼 읽기 함수
const DB_READERS = ["getVertices", "getActors", "getClasses", "getBlocksFlat", "getEntities", "getRequirements", "getElements", "getStates", "getData"];
/**
 * Mermaid가 원고를 읽어 만든 자료에 저절로 불러올 주소가 있는가: 노드의 img(규칙 밖), 시퀀스 참여자의 icon, 서식 값의 url(…)·image-set(…).
 * 원고의 표기를 쫓는 대신 Mermaid가 실제로 읽은 값을 본다 — 표기를 어떻게 바꿔 써도 그릴 때 쓰는 값은 여기에 있다.
 */
const loadsOutside = (db) => {
  const seen = new Set();
  let left = 200000;
  let found = false;
  const walk = (value, key, parent, styled) => {
    if (found) return;
    if (typeof value === "string") {
      if (key === "img") found = Boolean(value.trim()) && !mayLoad(value.trim());
      else if (key === "icon" && parent === "properties") found = true;
      else if (styled) found = fetchesByCss(value);
      return;
    }
    if (!value || typeof value !== "object" || seen.has(value)) return;
    if (typeof Node !== "undefined" && value instanceof Node) return;
    seen.add(value);
    left -= 1;
    if (left < 0) {
      found = true;
      return;
    }
    if (value instanceof Map || value instanceof Set || Array.isArray(value)) {
      for (const item of value.values()) walk(item, key, parent, styled);
      return;
    }
    // links·properties 아래의 이름은 사람이 정한 글이라 서식 이름으로 보지 않는다(시퀀스 참여자 메뉴의 "Color guide" 같은 항목)
    const named = key !== "links" && key !== "properties";
    for (const name of Object.keys(value)) walk(value[name], name, key, styled || (named && STYLE_KEY.test(name)));
  };
  walk(db, "", "", false);
  for (const reader of DB_READERS) {
    if (found) break;
    try {
      if (typeof db?.[reader] === "function") walk(db[reader](), "", "", false);
    } catch {
      // 인수가 있어야 하거나 아직 쓸 수 없는 읽기 함수는 건너뛴다
    }
  }
  return found;
};

// Mermaid가 기본으로 잠가 둔 설정 이름 (원고의 지시문·frontmatter가 바꾸지 못한다)
const DEFAULT_SECURE = ["secure", "securityLevel", "startOnLoad", "maxTextSize", "suppressErrorRendering", "maxEdges"];
/**
 * 규칙을 둔 제품에서 Mermaid에 주는 설정. Mermaid는 라벨 속 HTML의 <img>를 그리는 도중에 불러오고(securityLevel "strict"로도
 * 막히지 않는다), themeCSS는 그린 결과의 <style>에 그대로 들어간다. 그래서 라벨에서 그림·미디어·서식 태그와 style 속성을 지우고,
 * 원고가 themeCSS와 이 설정을 바꾸지 못하게 잠근다. (themeVariables·fontFamily는 Mermaid가 값의 글자를 따로 거른다.)
 */
const guardedConfig = (config) => ({
  ...config,
  dompurifyConfig: {
    FORBID_TAGS: ["img", "image", "picture", "source", "video", "audio", "track", "style", "link", "svg", "object", "embed", "iframe", "input", "meta", "base"],
    FORBID_ATTR: ["style", "background", "poster", "src", "srcset", "lowsrc", "dynsrc"],
  },
  // fontFamily: 값이 CSS에 그대로 들어가 "x;background:\75rl(…)" 꼴로 서식을 끼워 넣을 수 있다 (2026-11-22 재검토)
  // themeVariables: Mermaid는 맨 위 단계의 글자 값만 거르고, 겹친 값(xyChart.backgroundColor 등)은 그대로 fill 속성에 넣는다.
  // 그래서 원고가 테마 색을 바꾸지 못하게 통째로 잠근다(위니버시티 디자인의 색으로 그려진다).
  secure: [...DEFAULT_SECURE, "themeCSS", "dompurifyConfig", "fontFamily", "altFontFamily", "themeVariables"],
});

const PAINT_ATTRIBUTES = ["style", "fill", "stroke", "filter", "mask", "clip-path", "marker-start", "marker-mid", "marker-end", "cursor"];
// 그린 결과에 남은 바깥 주소도 지운다 (위에서 빠져나온 것이 있어도 화면에 붙으면서 불려 오지 않게)
const dropUntrustedLinks = (root) => {
  root.querySelectorAll("*").forEach((node) => {
    for (const name of ["href", "xlink:href", "src"]) {
      const value = (node.getAttribute(name) || "").trim();
      if (value && node.localName !== "a" && !mayLoad(value)) node.removeAttribute(name);
    }
    // 서식으로 읽히는 속성(색·필터·표식)도 이스케이프를 풀어서 본다: fill="\75rl(https://…)"는 바깥 그림을 부른다.
    // 주소를 부르는 함수는 인수를 읽지 않고 이름째 끊는다 — 닫지 않은 url(, 따옴표 안의 ")"는 읽어서는 지우지 못한다
    // (시퀀스 그림의 rect 색 값이 그대로 fill이 된다, 2026-11-23 5차 검토). 문서 안 조각(#…)·data 그림은 남는다.
    for (const name of PAINT_ATTRIBUTES) {
      const value = node.getAttribute(name);
      if (value && fetchesByCss(value)) node.setAttribute(name, unescapeCss(value).replace(CSS_IMAGE_SET, "none").replace(CSS_FETCH, "$1 ("));
    }
    if (node.localName === "style") {
      // Mermaid가 만든 서식은 그대로 두고, 주소를 부르는 함수가 있을 때만(이스케이프 \75rl( = url( 포함) 푼 글에서 이름째 끊는다
      const css = node.textContent;
      if (fetchesByCss(css)) node.textContent = unescapeCss(css).replace(CSS_IMAGE_SET, "none").replace(CSS_FETCH, "$1 (");
    }
  });
};

export const createMermaidConfig = (theme = "default") => {
  const dark = theme === "dark";
  const colors = dark
    ? {
        background: "#181b22", text: "#e2e8f0", muted: "#cbd5e1", line: "#94a3b8",
        fill: "#252d39", border: "#526074", accent: "#293b53", accentBorder: "#59769c",
        group: "#202731", groupBorder: "#3e4b5e", label: "#181b22",
      }
    : {
        background: "#ffffff", text: "#273244", muted: "#475569", line: "#7c8ba1",
        fill: "#f8fafc", border: "#c4cedb", accent: "#eef5ff", accentBorder: "#b9cce6",
        group: "#f3f6fa", groupBorder: "#d5dee9", label: "#ffffff",
      };

  return {
    startOnLoad: false,
    securityLevel: "strict",
    suppressErrorRendering: true,
    theme: "base",
    look: "classic",
    fontFamily: FONT_FAMILY,
    themeVariables: {
      darkMode: dark,
      fontFamily: FONT_FAMILY,
      fontSize: "14px",
      background: colors.background,
      primaryColor: colors.fill,
      primaryTextColor: colors.text,
      primaryBorderColor: colors.border,
      secondaryColor: colors.accent,
      secondaryTextColor: colors.text,
      secondaryBorderColor: colors.accentBorder,
      tertiaryColor: colors.group,
      tertiaryTextColor: colors.muted,
      tertiaryBorderColor: colors.groupBorder,
      textColor: colors.text,
      lineColor: colors.line,
      edgeLabelBackground: colors.label,
      clusterBkg: colors.group,
      clusterBorder: colors.groupBorder,
      actorBkg: colors.fill,
      actorBorder: colors.border,
      actorTextColor: colors.text,
      actorLineColor: colors.border,
      signalColor: colors.line,
      signalTextColor: colors.text,
      activationBkgColor: colors.accent,
      activationBorderColor: colors.accentBorder,
      labelBoxBkgColor: colors.fill,
      labelBoxBorderColor: colors.border,
      labelTextColor: colors.text,
      loopTextColor: colors.text,
      noteBkgColor: colors.group,
      noteBorderColor: colors.groupBorder,
      noteTextColor: colors.text,
      attributeBackgroundColorOdd: colors.fill,
      attributeBackgroundColorEven: colors.background,
    },
    flowchart: { curve: "basis", nodeSpacing: 36, rankSpacing: 48, padding: 16 },
    sequence: { actorMargin: 48, boxMargin: 12, messageMargin: 36 },
    themeCSS: `
      .node rect, .actor, .actor-top, .actor-bottom { rx: 8px; ry: 8px; }
      .cluster rect { rx: 10px; ry: 10px; }
    `,
  };
};

let mermaidLoading;
let mermaidCount = 0;
let renderQueue = Promise.resolve();

// 작은 그림은 키우지 않고 큰 그림은 글자를 줄이지 않은 채 가로로 본다. 인쇄에서는 CSS로 용지 폭에 맞춘다.
const useNaturalSize = (svg, guard = false) => {
  const template = document.createElement("template");
  template.innerHTML = svg;
  if (guard) dropUntrustedLinks(template.content);
  const diagram = template.content.querySelector("svg");
  const [, , width, height] = (diagram?.getAttribute("viewBox") || "").trim().split(/[\s,]+/).map(Number);
  if (diagram && Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0) {
    diagram.setAttribute("width", String(Math.ceil(width)));
    diagram.setAttribute("height", String(Math.ceil(height)));
    diagram.style.removeProperty("max-width");
  }
  return diagram?.outerHTML || svg;
};

/**
 * Mermaid 원고를 SVG로 그린다. theme="neutral"(내보내기)은 밝은 디자인을 쓴다.
 * 제품이 lib/host.js에 isTrustedAssetUrl을 두었으면 그 규칙 밖의 주소를 저절로 불러오지 않게 막고 그린다(guardMermaidSource·
 * guardedConfig). trusted: true는 믿는 사람이 쓴 원고(예: 교재)라서 막지 않고 지금까지처럼 그린다는 뜻이다.
 * @param {string} source
 * @param {string} [theme]
 * @param {{ trusted?: boolean }} [options]
 */
export const renderMermaidSvg = (source, theme = "default", { trusted = false } = {}) => {
  const draw = async () => {
    const guard = hasAssetRule() && !trusted;
    mermaidLoading ||= import("mermaid").then((module) => module.default);
    const mermaid = await mermaidLoading;
    // 라벨 폭을 잴 때와 그릴 때 글꼴이 같아야 한글이 잘리지 않는다.
    await document.fonts?.ready;
    // initialize는 설정을 기본값에서 다시 만든다: 막는 설정이 다음(믿는 원고) 그림에 남지 않는다
    mermaid.initialize(guard ? guardedConfig(createMermaidConfig(theme)) : createMermaidConfig(theme));
    const text = guard ? guardMermaidSource(source) : source;
    if (guard) {
      if (!text.trim() && String(source ?? "").trim()) throw new Error(REFUSED);
      // 그리기 전에 Mermaid가 읽은 결과를 본다(문법이 틀린 원고는 여기서 같은 오류가 난다). 읽기만 하고 화면에는 아무것도 붙이지 않는다
      const diagram = await mermaid.mermaidAPI.getDiagramFromText(text);
      if (loadsOutside(diagram.db)) throw new Error(REFUSED);
    }
    mermaidCount += 1;
    const { svg } = await mermaid.render(`weniv-mermaid-${mermaidCount}`, text);
    return useNaturalSize(svg, guard);
  };
  // initialize는 전역 설정이다. 여러 블록·밝은/어두운 화면의 설정이 섞이지 않게 한다.
  const result = renderQueue.then(draw);
  renderQueue = result.catch(() => {});
  return result;
};
