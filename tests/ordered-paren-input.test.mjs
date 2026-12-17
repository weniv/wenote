// "1) "을 치면 ")" 번호 목록 (입력 규칙 식). 실제 입력은 npm run editor:smoke에서 확인한다.
import assert from "node:assert/strict";
import test from "node:test";
import { ORDERED_PAREN_INPUT } from "../editor/lib/markdownInput.js";

test("문단 맨 앞의 숫자) 다음 빈칸에서만 맞는다", () => {
  assert.equal(ORDERED_PAREN_INPUT.exec("1) ")?.[1], "1");
  assert.equal(ORDERED_PAREN_INPUT.exec("12) ")?.[1], "12");
  for (const text of ["1)", "가 1) ", "a) ", "1)) ", "(1) "]) assert.equal(ORDERED_PAREN_INPUT.exec(text), null, text);
});
