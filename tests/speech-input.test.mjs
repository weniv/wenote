// 말로 입력하기: 브라우저가 앞서 확정한 말을 다시 보내도 한 번만 들어가는지 (11/6 일정 두 번 들어감)
import test from "node:test";
import assert from "node:assert/strict";
import { addHeard } from "../editor/lib/useSpeechInput.js";

const join = (results, earlier = []) => results.reduce(addHeard, earlier).join(" ");

test("데스크톱 크롬: 조각마다 새 말이 오면 이어 붙인다", () => {
  assert.equal(join(["금요일 2시", " 관광공사 미팅 추가"]), "금요일 2시 관광공사 미팅 추가");
});

test("안드로이드 크롬: 앞 말을 담아 다시 보낸 조각은 바꾼다", () => {
  assert.equal(join(["금요일", "금요일 2시 관광공사 미팅 추가"]), "금요일 2시 관광공사 미팅 추가");
  assert.equal(join(["금요일 2시 미팅 추가", "금요일 2시 미팅 추가"]), "금요일 2시 미팅 추가");
  // 띄어쓰기만 달라도 같은 말
  assert.equal(join(["금요일 2시", "금요일 2 시 미팅"]), "금요일 2 시 미팅");
});

test("앞서 들은 말 전체를 다시 담아 보내도 한 번만", () => {
  assert.equal(join(["금요일 2시", "미팅 추가", "금요일 2시 미팅 추가 해 줘"]), "금요일 2시 미팅 추가 해 줘");
});

test("다시 듣기: 앞 듣기에서 들은 말을 새 듣기가 또 보내도 한 번만", () => {
  const earlier = ["금요일 2시 미팅 추가"].reduce(addHeard, []);
  assert.equal(join(["금요일 2시 미팅 추가"], earlier), "금요일 2시 미팅 추가");
  assert.equal(join(["그리고 토요일 3시 강의"], earlier), "금요일 2시 미팅 추가 그리고 토요일 3시 강의");
});

test("빈 조각은 건너뛴다", () => {
  assert.equal(join(["", "  ", "회의"]), "회의");
});
