// 문서 서식 (한글의 스타일처럼 제목 1~3과 본문의 글꼴·크기·굵기·색·간격을 한꺼번에 정한다)
//
// 마크다운 원문은 바꾸지 않는다. 편집 용지처럼 앱이 파일별로 기억하고(새 문서 기본값도 있다),
// 편집 화면·미리보기·쪽 윤곽·HTML·PDF 내보내기에 같은 CSS로 입힌다.
// 정하지 않은 값(null)은 원래 서식 그대로다. 아무것도 정하지 않으면 CSS가 비어 있어 모양이 바뀌지 않는다.
import { FONT_CHOICES, SIZE_CHOICES, fontChoiceByKey } from "../../../editor/lib/fontChoices.js";

export { FONT_CHOICES, SIZE_CHOICES };

export const STYLE_TARGETS = [
  // 기본값은 쪽 윤곽·PDF의 인쇄 서식(page/printTypography.css)과 같다
  { key: "h1", label: "제목 1", level: 1, defaultSize: 18, defaultSpaceAfter: 10 },
  { key: "h2", label: "제목 2", level: 2, defaultSize: 14, defaultSpaceAfter: 8 },
  { key: "h3", label: "제목 3", level: 3, defaultSize: 13, defaultSpaceAfter: 6 },
  { key: "body", label: "본문", defaultSize: 12 },
];

export const WEIGHT_CHOICES = [
  { key: "normal", label: "보통", value: 400 },
  { key: "medium", label: "약간 굵게", value: 500 },
  { key: "semibold", label: "굵게", value: 600 },
  { key: "bold", label: "아주 굵게", value: 700 },
];

// 인쇄를 전제로 채도를 낮춘 색 (흑백 인쇄에서도 회색 농도로 구분된다)
export const COLOR_CHOICES = [
  { key: "black", label: "검정", value: "#121314" },
  { key: "charcoal", label: "짙은 회색", value: "#3a3d42" },
  { key: "gray", label: "회색", value: "#6c7074" },
  { key: "navy", label: "남색", value: "#2f3f5c" },
  { key: "slate", label: "청회색", value: "#4a5a6a" },
  { key: "green", label: "짙은 녹색", value: "#3d5245" },
  { key: "brown", label: "갈색", value: "#5a4a3c" },
];

export const SPACE_CHOICES = [0, 4, 8, 12, 16, 18, 24, 32, 40];

const FIELDS = ["font", "size", "weight", "color", "spaceBefore", "spaceAfter"];

const EMPTY_TARGET = Object.freeze(Object.fromEntries(FIELDS.map((field) => [field, null])));

/** 아무것도 정하지 않은 서식 */
export const DEFAULT_DOC_STYLE = Object.freeze(Object.fromEntries(STYLE_TARGETS.map(({ key }) => [key, EMPTY_TARGET])));

const pick = (list, key) => (list.some((item) => item.key === key) ? key : null);
const pickNumber = (list, value) => {
  const number = Number(value);
  return value !== null && value !== "" && list.includes(number) ? number : null;
};

/** 저장된 값(설정 파일 등)을 믿지 않고 목록에 있는 값만 남긴다 */
export const normalizeDocStyle = (style) => {
  const source = style && typeof style === "object" ? style : {};
  return Object.fromEntries(
    STYLE_TARGETS.map(({ key }) => {
      const item = source[key] && typeof source[key] === "object" ? source[key] : {};
      return [
        key,
        {
          font: fontChoiceByKey(item.font)?.key || null,
          size: pickNumber(SIZE_CHOICES, item.size),
          weight: pick(WEIGHT_CHOICES, item.weight),
          color: pick(COLOR_CHOICES, item.color),
          spaceBefore: key === "body" ? null : pickNumber(SPACE_CHOICES, item.spaceBefore),
          spaceAfter: key === "body" ? null : pickNumber(SPACE_CHOICES, item.spaceAfter),
        },
      ];
    })
  );
};

/** 정한 값이 하나라도 있는지 */
export const hasDocStyle = (style) =>
  STYLE_TARGETS.some(({ key }) => FIELDS.some((field) => style?.[key]?.[field] != null));

// 편집기는 제목에 마크다운 단계(data-level)를 적는다 (교재 모드는 태그를 한 단계 내려 그린다).
// 미리보기·내보내기는 태그 그대로다.
const headingSelector = (level) =>
  `:is(h${level}:not([data-level]), :is(h1, h2, h3, h4, h5, h6)[data-level="${level}"])`;

const familyOf = (key) => fontChoiceByKey(key)?.family;
const weightOf = (key) => WEIGHT_CHOICES.find((item) => item.key === key)?.value;
const colorOf = (key) => COLOR_CHOICES.find((item) => item.key === key)?.value;

/**
 * 서식을 CSS로 만든다. 정한 값만 적는다.
 * @param {object} style normalizeDocStyle 결과
 * @param {string} [scope] 본문(.wmde-markdown) 선택자. 같은 규칙을 세 번 겹쳐 쪽 윤곽·공개 화면 서식보다 앞선다.
 */
export const docStyleToCss = (style, scope = ".wmde-markdown.wmde-markdown.wmde-markdown") => {
  const normalized = normalizeDocStyle(style);
  const rules = [];
  STYLE_TARGETS.forEach(({ key, level }) => {
    const item = normalized[key];
    const declarations = [];
    if (item.font) declarations.push(`font-family: ${familyOf(item.font)} !important`);
    if (item.size != null) declarations.push(`font-size: ${item.size}pt`, `line-height: ${level ? 1.4 : 1.6}`);
    if (item.weight) declarations.push(`font-weight: ${weightOf(item.weight)}`);
    if (item.color) declarations.push(`color: ${colorOf(item.color)}`);
    if (item.spaceBefore != null) declarations.push(`margin-top: ${item.spaceBefore}pt`);
    if (item.spaceAfter != null) declarations.push(`margin-bottom: ${item.spaceAfter}pt`);
    if (!declarations.length) return;
    if (level) {
      rules.push(`${scope} ${headingSelector(level)} { ${declarations.join("; ")}; }`);
      return;
    }
    // 본문: 글꼴·색은 본문 전체가 물려받는다 (제목은 위에서 따로 정한 것이 앞선다). 크기는 글 블록에만 준다.
    const inherited = declarations.filter((line) => !line.startsWith("font-size") && !line.startsWith("line-height"));
    if (inherited.length) rules.push(`${scope} { ${inherited.join("; ")}; }`);
    if (item.size != null) {
      rules.push(
        `${scope} :is(p, li, blockquote, td, th, dt, dd) { font-size: ${item.size}pt; line-height: 1.6; }`
      );
    }
    // 본문 글꼴을 바꿔도 코드는 고정폭 글꼴로 둔다
    if (item.font) rules.push(`${scope} :is(code, pre, kbd, samp) { font-family: var(--code) !important; }`);
  });
  // 본문 글꼴만 정하고 제목 글꼴은 정하지 않았으면 제목도 본문 글꼴을 물려받는다
  return rules.join("\n");
};

/** 상태 막대에 보일 짧은 설명 */
export const describeDocStyle = (style) => (hasDocStyle(style) ? "문서 서식 정함" : "문서 서식");
