// 한글 찾기: 낱자(자모)로 풀어 견준다
//
// 슬래시 메뉴에서 "/표"를 치는 동안 입력기는 "ㅍ" → "표", "/제목"은 "ㅈ" → "제" → "젬" → "제모" → "제목"처럼
// 조합 중인 글자를 차례로 넣는다. 글자 그대로 견주면 "ㅍ"·"젬" 같은 중간 글자에서 결과가 없다가 다시 생겨
// 메뉴가 깜빡였다. 낱자로 풀어 견주면 조합 중에도 이어서 맞는다("젬" = ㅈㅔㅁ ⊂ "제목" = ㅈㅔㅁㅗㄱ).
// 초성만 쳐도 맞는다("ㅈㅁ" → 제목).

const CHO = ["ㄱ", "ㄲ", "ㄴ", "ㄷ", "ㄸ", "ㄹ", "ㅁ", "ㅂ", "ㅃ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅉ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
const JUNG = ["ㅏ", "ㅐ", "ㅑ", "ㅒ", "ㅓ", "ㅔ", "ㅕ", "ㅖ", "ㅗ", "ㅘ", "ㅙ", "ㅚ", "ㅛ", "ㅜ", "ㅝ", "ㅞ", "ㅟ", "ㅠ", "ㅡ", "ㅢ", "ㅣ"];
const JONG = ["", "ㄱ", "ㄲ", "ㄳ", "ㄴ", "ㄵ", "ㄶ", "ㄷ", "ㄹ", "ㄺ", "ㄻ", "ㄼ", "ㄽ", "ㄾ", "ㄿ", "ㅀ", "ㅁ", "ㅂ", "ㅄ", "ㅅ", "ㅆ", "ㅇ", "ㅈ", "ㅊ", "ㅋ", "ㅌ", "ㅍ", "ㅎ"];
// 겹낱자는 홑낱자로 나눈다 (조합 중 "갃" 같은 글자와도 맞게)
const SPLIT = {
  ㄳ: "ㄱㅅ", ㄵ: "ㄴㅈ", ㄶ: "ㄴㅎ", ㄺ: "ㄹㄱ", ㄻ: "ㄹㅁ", ㄼ: "ㄹㅂ", ㄽ: "ㄹㅅ", ㄾ: "ㄹㅌ", ㄿ: "ㄹㅍ", ㅀ: "ㄹㅎ", ㅄ: "ㅂㅅ",
  ㅘ: "ㅗㅏ", ㅙ: "ㅗㅐ", ㅚ: "ㅗㅣ", ㅝ: "ㅜㅓ", ㅞ: "ㅜㅔ", ㅟ: "ㅜㅣ", ㅢ: "ㅡㅣ",
};
const BASE = 0xac00;
const LAST = 0xd7a3;

const splitJamo = (jamo) => SPLIT[jamo] || jamo;

/** 글을 낱자로 푼다 (한글 음절만 풀고 나머지는 소문자 그대로) */
export const toJamo = (text) => {
  let result = "";
  for (const char of String(text || "").toLowerCase()) {
    const code = char.charCodeAt(0);
    if (code < BASE || code > LAST) {
      result += splitJamo(char);
      continue;
    }
    const offset = code - BASE;
    result += CHO[Math.floor(offset / 588)] + splitJamo(JUNG[Math.floor((offset % 588) / 28)]) + splitJamo(JONG[offset % 28]);
  }
  return result;
};

/** 글의 초성만 ("제목" → "ㅈㅁ"). 한글이 아닌 글자는 그대로 */
export const toChosung = (text) => {
  let result = "";
  for (const char of String(text || "").toLowerCase()) {
    const code = char.charCodeAt(0);
    result += code >= BASE && code <= LAST ? CHO[Math.floor((code - BASE) / 588)] : char;
  }
  return result;
};

// 두벌식 자판: 한/영을 잘못 둔 채 친 글자를 바꿔 견준다 ("/gkdnl" → "하위", "/ㅗㅅㅡㅣ" → "html")
const KEY_JAMO = {
  q: "ㅂ", w: "ㅈ", e: "ㄷ", r: "ㄱ", t: "ㅅ", y: "ㅛ", u: "ㅕ", i: "ㅑ", o: "ㅐ", p: "ㅔ",
  a: "ㅁ", s: "ㄴ", d: "ㅇ", f: "ㄹ", g: "ㅎ", h: "ㅗ", j: "ㅓ", k: "ㅏ", l: "ㅣ",
  z: "ㅋ", x: "ㅌ", c: "ㅊ", v: "ㅍ", b: "ㅠ", n: "ㅜ", m: "ㅡ",
  Q: "ㅃ", W: "ㅉ", E: "ㄸ", R: "ㄲ", T: "ㅆ", O: "ㅒ", P: "ㅖ",
};
const JAMO_KEY = Object.fromEntries(Object.entries(KEY_JAMO).map(([key, jamo]) => [jamo, key.toLowerCase()]));

/** 영문 자판으로 친 글자를 한글 낱자로 ("gkdnl" → "ㅎㅏㅇㅜㅣ"). 영문자가 아닌 글자가 있으면 "" */
export const latinToJamo = (text) => {
  const value = String(text || "");
  if (!/^[a-z]+$/i.test(value)) return "";
  return [...value].map((char) => KEY_JAMO[char] || KEY_JAMO[char.toLowerCase()]).join("");
};

/** 한글 자판으로 친 글자를 영문 자판 글자로 ("ㅗㅅㅡㅣ"·"ㅗ싀" → "html"). 한글이 아닌 글자가 있으면 "" */
export const hangulToLatin = (text) => {
  const jamo = toJamo(String(text || "").replace(/\s/g, ""));
  if (!jamo || ![...jamo].every((char) => JAMO_KEY[char])) return "";
  return [...jamo].map((char) => JAMO_KEY[char]).join("");
};

const CHOSUNG_ONLY = /^[ㄱ-ㅎ\s]+$/;

/**
 * 찾는 말(query)이 글(text)에 들어 있는가. 글자 그대로, 낱자로 풀어서, 초성만으로 견준다.
 * @param {string} text
 * @param {string} query
 */
export const matchesKorean = (text, query) => {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return true;
  const target = String(text || "").toLowerCase();
  if (target.includes(q)) return true;
  if (toJamo(target).includes(toJamo(q))) return true;
  return CHOSUNG_ONLY.test(q) && toChosung(target).replace(/\s/g, "").includes(q.replace(/\s/g, ""));
};
