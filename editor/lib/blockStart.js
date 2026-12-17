// marked 블록 규칙(markdownTokenizer level: "block")의 start 함수 도우미
//
// marked는 문단을 어디서 끊을지 알려고 블록 규칙의 start 함수에 문단 글의 첫 글자를 뺀 나머지(src.slice(1))를 넘기고,
// 돌려받은 자리 + 1에서 문단을 끊는다. 그래서 /^…/m 식이 0번 자리에서 맞으면 줄 가운데(둘째 글자)인데도 문단이 끊겨
// "`::before`와"가 "`\n::before`와"로 읽혔다(코드 글자에 빈칸이 끼어 그 문단이 원문 블록이 되었다).
// 넘겨받은 글의 0번 자리는 줄 맨 앞이 아니므로, 줄바꿈 바로 뒤에서 맞는 자리만 돌려준다.

/**
 * 줄 맨 앞에서 pattern이 시작하는 첫 자리. 없으면 -1
 * @param {string} src start 함수가 받은 글
 * @param {RegExp} pattern 줄 맨 앞에 올 모양 (^ 없이)
 */
export const lineStartIndex = (src, pattern) => {
  const match = new RegExp(`\\n(?:${pattern.source})`, pattern.flags.replace(/[gmy]/g, "")).exec(src);
  return match ? match.index + 1 : -1;
};
