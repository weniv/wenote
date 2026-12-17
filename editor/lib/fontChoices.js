// 글꼴·글자 크기 목록. 글자 서식(툴바)과 문서 서식(제목 H1~H3)이 같은 목록을 쓴다.
//
// 데스크톱 앱에 넣은 무료 글꼴과
// Windows·Mac에 기본으로 있는 글꼴. 없는 컴퓨터에서는 뒤에 적은 글꼴로 대신 보인다.
// bundled: 데스크톱 앱에만 글꼴 파일을 넣은 것. 글꼴 파일을 싣지 않는 곳(위니버시티 웹 등)은 host.js에서
// bundledFonts = false로 목록에서 뺀다 — 고를 수는 있는데 대신 글꼴로만 보였다 (10/26 위룸 점검).
import * as host from "./host";

const ALL_FONT_CHOICES = [
  { key: "pretendard", label: "Pretendard", family: '"Pretendard", sans-serif' },
  { key: "noto-sans-kr", label: "Noto Sans KR (본고딕)", family: '"Noto Sans KR", sans-serif' },
  { key: "nanum-gothic", label: "나눔고딕", family: '"NanumGothic", sans-serif' },
  { key: "nanum-barun-gothic", label: "나눔바른고딕", family: '"NanumBarunGothic", sans-serif' },
  { key: "nanum-square-neo", label: "나눔스퀘어 네오", family: '"NanumSquare Neo", sans-serif', bundled: true },
  { key: "paperlogy", label: "페이퍼로지", family: '"Paperlogy", sans-serif', bundled: true },
  { key: "nanum-myeongjo", label: "나눔명조", family: '"NanumMyeongjo", "Batang", "AppleMyungjo", serif', bundled: true },
  { key: "ridi-batang", label: "리디바탕", family: '"RIDIBatang", "NanumMyeongjo", "Batang", "AppleMyungjo", serif', bundled: true },
  { key: "nanum-pen", label: "나눔손글씨 펜", family: '"Nanum Pen Script", "Nanum Pen", cursive', bundled: true },
  { key: "gothic", label: "맑은 고딕", family: '"Malgun Gothic", "Apple SD Gothic Neo", sans-serif' },
  { key: "myeongjo", label: "바탕 (명조)", family: '"Batang", "AppleMyungjo", serif' },
  { key: "gulim", label: "굴림", family: '"Gulim", "Apple SD Gothic Neo", sans-serif' },
  { key: "dotum", label: "돋움", family: '"Dotum", "Apple SD Gothic Neo", sans-serif' },
  // 영문은 Source Code Pro, 한글은 앱에 넣은 D2Coding으로 보인다
  { key: "mono", label: "고정폭 (코드)", family: '"Source Code Pro", "D2Coding", monospace' },
  { key: "d2coding", label: "D2Coding", family: '"D2Coding", monospace', bundled: true },
];

export const FONT_CHOICES = host.bundledFonts === false ? ALL_FONT_CHOICES.filter((choice) => !choice.bundled) : ALL_FONT_CHOICES;

// 한글처럼 pt로 고른다. 본문 기본 글자(16px)는 12pt다.
export const SIZE_CHOICES = [8, 9, 10, 11, 12, 13, 14, 16, 18, 20, 24, 28, 32, 36];

const firstFamily = (family) => (family || "").split(",")[0].trim().replace(/^["']|["']$/g, "").toLowerCase();

/** CSS font-family 값이 목록의 어느 글꼴인지 (첫 글꼴 이름으로 맞춘다). 없으면 null */
export const fontChoiceOf = (family) => {
  const name = firstFamily(family);
  return name ? FONT_CHOICES.find((choice) => firstFamily(choice.family) === name) || null : null;
};

/** 화면에 보일 글꼴 이름. 목록에 없으면 첫 글꼴 이름을 그대로 보인다. */
export const fontLabelOf = (family) => fontChoiceOf(family)?.label || (family || "").split(",")[0].trim().replace(/^["']|["']$/g, "");

// 이름만 저장하고 글꼴 파일은 복사하지 않는다. CSS/HTML에 안전하게 넣을 수 있는 이름만 허용한다.
export const localFontChoice = (name) => {
  // 제어 문자(\u0000-\u001f)가 든 이름은 받지 않는다
  // eslint-disable-next-line no-control-regex
  if (typeof name !== "string" || !name.trim() || name.length > 128 || /[\u0000-\u001f<>;:{}"'\\,]/.test(name)) return null;
  const label = name.trim();
  return { key: `local:${label}`, label, family: `"${label}", sans-serif`, local: true };
};
export const fontChoiceByKey = (key) => FONT_CHOICES.find((choice) => choice.key === key) ||
  (typeof key === "string" && key.startsWith("local:") ? localFontChoice(key.slice(6)) : null);

export const choicesFromLocalFonts = (fonts) => {
  const seen = new Set(FONT_CHOICES.map((choice) => firstFamily(choice.family)));
  return fonts.map((font) => localFontChoice(font.family)).filter((choice) => {
    if (!choice || seen.has(firstFamily(choice.family))) return false;
    seen.add(firstFamily(choice.family));
    return true;
  }).sort((a, b) => a.label.localeCompare(b.label, "ko"));
};
