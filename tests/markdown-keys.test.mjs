// 원문 보기 편집 키 (markdownKeys.js): Tab·Shift+Tab, Enter로 목록 잇기, Ctrl+B·I·K, Alt+↑↓
import assert from "node:assert/strict";
import test from "node:test";
import { isInsideFence, markdownKeyEdit } from "../editor/lib/markdownKeys.js";

/** "|"는 커서, "[ ]"로 고른 범위. 키를 친 뒤의 글을 같은 표시로 돌려준다 */
const press = (marked, event) => {
  let text = marked;
  let start;
  let end;
  if (text.includes("|")) {
    start = end = text.indexOf("|");
    text = text.replace("|", "");
  } else {
    start = text.indexOf("‹");
    text = text.replace("‹", "");
    end = text.indexOf("›");
    text = text.replace("›", "");
  }
  const edit = markdownKeyEdit(text, start, end, typeof event === "string" ? { key: event } : event);
  if (!edit) return null;
  const next = text.slice(0, edit.from) + edit.text + text.slice(edit.to);
  if (edit.selectionStart === edit.selectionEnd) return next.slice(0, edit.selectionStart) + "|" + next.slice(edit.selectionStart);
  return next.slice(0, edit.selectionStart) + "‹" + next.slice(edit.selectionStart, edit.selectionEnd) + "›" + next.slice(edit.selectionEnd);
};

test("Enter: 글머리·번호·할 일·인용을 잇고, 기호만 있는 빈 항목은 목록을 끝낸다", () => {
  assert.equal(press("- 사과|", "Enter"), "- 사과\n- |");
  assert.equal(press("* 사과|\n", "Enter"), "* 사과\n* |\n");
  assert.equal(press("9. 아홉|", "Enter"), "9. 아홉\n10. |");
  assert.equal(press("1) 하나|", "Enter"), "1) 하나\n2) |");
  assert.equal(press("- [x] 끝냄|", "Enter"), "- [x] 끝냄\n- [ ] |");
  assert.equal(press("> 인용|", "Enter"), "> 인용\n> |");
  assert.equal(press("> - 인용 속 목록|", "Enter"), "> - 인용 속 목록\n> - |");
  assert.equal(press("  - 안쪽|", "Enter"), "  - 안쪽\n  - |");
  // 가운데에서 누르면 뒤 글을 새 항목으로
  assert.equal(press("- 사과| 배", "Enter"), "- 사과\n- |배");
  // 빈 항목: 끝내기 (들여 쓴 항목은 한 단계 바깥으로)
  assert.equal(press("- 사과\n- |", "Enter"), "- 사과\n|");
  assert.equal(press("- 사과\n  - |", "Enter"), "- 사과\n- |");
  assert.equal(press("> 인용\n> |", "Enter"), "> 인용\n|");
  // 목록이 아니면, 기호 앞에 커서가 있으면, Shift+Enter면 입력란 기본
  assert.equal(press("보통 문단|", "Enter"), null);
  assert.equal(press("|- 사과", "Enter"), null);
  assert.equal(press("- 사과|", { key: "Enter", shiftKey: true }), null);
  // 코드 울타리 안
  assert.equal(press("```\n- 코드 안|\n```", "Enter"), null);
});

test("Tab·Shift+Tab: 목록 항목은 위 항목의 글 자리만큼, 여러 줄은 줄마다, 그 밖에는 칸 넣기", () => {
  assert.equal(press("- 사과\n- 배|", "Tab"), "- 사과\n  - 배|");
  assert.equal(press("1. 하나\n2. 둘|", "Tab"), "1. 하나\n   2. 둘|");
  assert.equal(press("- 사과\n  - 배|", { key: "Tab", shiftKey: true }), "- 사과\n- 배|");
  assert.equal(press("- 가\n‹- 나\n- 다›", "Tab"), "- 가\n‹  - 나\n  - 다›");
  assert.equal(press("- 가\n‹  - 나\n  - 다›", { key: "Tab", shiftKey: true }), "- 가\n‹- 나\n- 다›");
  assert.equal(press("문단 가운데|에", "Tab"), "문단 가운데    |에");
  assert.equal(press("```\n코드|\n```", "Tab"), "```\n코드    |\n```");
  assert.equal(press("    들여 쓴 줄|", { key: "Tab", shiftKey: true }), "들여 쓴 줄|");
  assert.equal(press("안 들여 쓴 줄|", { key: "Tab", shiftKey: true }), null);
  // Ctrl+Tab 등은 건드리지 않는다
  assert.equal(press("- 배|", { key: "Tab", ctrlKey: true }), null);
});

test("Ctrl+B·I·K: 감싸고, 감싼 것은 푼다", () => {
  assert.equal(press("글 ‹굵게› 끝", { key: "b", ctrlKey: true }), "글 **‹굵게›** 끝");
  assert.equal(press("글 **‹굵게›** 끝", { key: "b", ctrlKey: true }), "글 ‹굵게› 끝");
  assert.equal(press("글 ‹**굵게**› 끝", { key: "b", ctrlKey: true }), "글 ‹굵게› 끝");
  assert.equal(press("글 ‹기울›", { key: "i", ctrlKey: true }), "글 *‹기울›*");
  // 굵게 안의 글에 Ctrl+I: 굵게를 풀지 않고 기울임을 더한다
  assert.equal(press("**‹굵›**", { key: "i", ctrlKey: true }), "***‹굵›***");
  assert.equal(press("빈 |자리", { key: "b", ctrlKey: true }), "빈 **|**자리");
  assert.equal(press("‹위니브›", { key: "k", ctrlKey: true }), "[위니브](|)");
  assert.equal(press("‹https://weniv.co.kr›", { key: "k", ctrlKey: true }), "[|](https://weniv.co.kr)");
  assert.equal(press("|", { key: "k", ctrlKey: true }), "[|]()");
  // Mac은 Cmd
  assert.equal(markdownKeyEdit("가", 0, 1, { key: "b", ctrlKey: true }, { isMac: true }), null);
  assert.ok(markdownKeyEdit("가", 0, 1, { key: "b", metaKey: true }, { isMac: true }));
});

test("Alt+↑·↓: 줄(고른 줄들)을 옮기고 커서는 따라간다", () => {
  assert.equal(press("하나\n둘|\n셋", { key: "ArrowUp", altKey: true }), "둘|\n하나\n셋");
  assert.equal(press("하나\n둘|\n셋", { key: "ArrowDown", altKey: true }), "하나\n셋\n둘|");
  assert.equal(press("하|나\n둘", { key: "ArrowUp", altKey: true }), null);
  assert.equal(press("하나\n둘|", { key: "ArrowDown", altKey: true }), null);
  assert.equal(press("0\n‹하나\n둘›\n셋", { key: "ArrowDown", altKey: true }), "0\n셋\n‹하나\n둘›");
});

test("코드 울타리 안인지", () => {
  const text = "글\n```js\n코드\n```\n뒤\n~~~\n물결 ```\n~~~\n";
  assert.equal(isInsideFence(text, text.indexOf("코드")), true);
  assert.equal(isInsideFence(text, text.indexOf("뒤")), false);
  assert.equal(isInsideFence(text, text.indexOf("물결")), true);
  assert.equal(isInsideFence(text, text.length), false);
});
