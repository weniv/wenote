// 고친 블록에도 원래 표기를 지킨다 (editor/lib/spellingMerge.js, markdownBlocks.js의 serializeEditedBlock)
// 한글·워드·메신저에서 옮긴 실제 업무 문서에 흔한 표기를 본뜬 합성 예제로 검사한다.
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, isSameMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { diffRegions, mergeSpelling } from "../editor/lib/spellingMerge.js";

const load = (source) => {
  const manager = getMarkdownManager({ book: false });
  const schema = getSchema(createEditorExtensions({ book: false }));
  const result = markdownToEditorDoc(source, manager);
  const doc = schema.nodeFromJSON(result.doc).toJSON();
  doc.content.push({ type: "paragraph" });
  return { ...result, doc, manager, baseline: rekeyBaseline(result.baseline, doc) };
};

// 블록 안 첫 글자 노드에서 from을 to로 바꾼다
const editText = (node, from, to) => {
  if (node.type === "text" && node.text.includes(from)) {
    node.text = node.text.replace(from, to);
    return true;
  }
  return (node.content || []).some((child) => editText(child, from, to));
};

const editAndSave = (source, blockIndex, from, to) => {
  const { doc, manager, baseline, rawCount } = load(source);
  assert.equal(rawCount, 0, "편집기 블록으로 열려야 한다");
  assert.ok(editText(doc.content[blockIndex], from, to), `블록 ${blockIndex}에 '${from}'이 있어야 한다`);
  return editorDocToMarkdown(doc, manager, baseline);
};

test("diffRegions: 다른 곳 목록으로 a를 b로 되돌릴 수 있다", () => {
  const apply = (a, b, regions) => {
    let out = "";
    let cursor = 0;
    for (const region of regions) {
      out += a.slice(cursor, region.a1) + b.slice(region.b1, region.b2);
      cursor = region.a2;
    }
    return out + a.slice(cursor);
  };
  const alphabet = "ab-*[] \n";
  let seed = 7;
  const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const word = (length) => Array.from({ length }, () => alphabet[Math.floor(random() * alphabet.length)]).join("");
  for (let round = 0; round < 300; round += 1) {
    const a = word(Math.floor(random() * 30));
    const b = random() < 0.5 ? word(Math.floor(random() * 30)) : a.slice(0, 5) + word(3) + a.slice(9);
    const regions = diffRegions(a, b);
    assert.equal(apply(a, b, regions), b, JSON.stringify({ a, b }));
    for (const region of regions) assert.ok(region.a1 < region.a2 || region.b1 < region.b2);
  }
  assert.deepEqual(diffRegions("같다", "같다"), []);
  assert.equal(diffRegions("a".repeat(2000), "b".repeat(2000)), null, "너무 많이 다르면 견주지 않는다");
});

test("mergeSpelling: 고친 곳만 옮기고, 뜻이 달라지면 null", () => {
  // 변환기는 - 를 쓰고 원문은 * 를 썼다. 사용자는 '둘'을 '셋'으로 고쳤다.
  const accept = (merged) => isSameMarkdown(merged, "- 하나\n- 셋");
  assert.equal(mergeSpelling("- 하나\n- 둘", "* 하나\n* 둘", "- 하나\n- 셋", accept), "* 하나\n* 셋");
  assert.equal(mergeSpelling("- 하나", "- 하나", "- 둘", () => true), null, "되살릴 표기가 없으면 null");
  assert.equal(mergeSpelling("- 하나\n- 둘", "* 하나\n* 둘", "- 하나\n- 셋", () => false), null);
});

test("문단을 고쳐도 대괄호·물결표·밑줄·& 앞에 \\를 붙이지 않는다", () => {
  const source =
    "# [과제 ②] 예시 AI & 정보보안\n\n" +
    "[서식1] 참여 인력 현황\n기간\n2030.01.01~2030.12.31 _초안_v2.md 참고\n\n" +
    "[담당자] [오후 4:44] 안녕하세요. 메일 kim@example.com 로 보내 주세요. 자료 https://example.com/list.do\n";
  const output = editAndSave(source, 1, "현황", "현황(수정)");
  assert.equal(output, source.replace("현황", "현황(수정)"));
  const second = editAndSave(source, 2, "안녕하세요", "반갑습니다");
  assert.equal(second, source.replace("안녕하세요", "반갑습니다"));
  const heading = editAndSave(source, 0, "정보보안", "개인정보");
  assert.equal(heading, source.replace("정보보안", "개인정보"));
});

test("목록 항목 하나를 고쳐도 다른 항목의 기호(*)와 들여쓰기(4칸)는 그대로다", () => {
  const source =
    "1. 첫째 과정: 기초\n    - 실습 위주로 운영\n2. 둘째 과정: 심화\n    - 팀 프로젝트\n\n" +
    "* 첫째 의견\n* 둘째 의견\n    * 하위 의견\n";
  assert.equal(editAndSave(source, 0, "팀 프로젝트", "팀 프로젝트와 발표"), source.replace("팀 프로젝트", "팀 프로젝트와 발표"));
  assert.equal(editAndSave(source, 1, "둘째 의견", "두 번째 의견"), source.replace("둘째 의견", "두 번째 의견"));
});

test("밑줄 제목(===)·Windows 경로·줄 끝 공백도 고친 블록에서 그대로다", () => {
  const source = "회의록\n=====\n\n폴더 C:\\work\\docs\\notes 에 넣어 줘\n";
  assert.equal(editAndSave(source, 0, "회의록", "회의록 초안"), source.replace("회의록", "회의록 초안"));
  assert.equal(editAndSave(source, 1, "넣어 줘", "넣어 주세요"), source.replace("넣어 줘", "넣어 주세요"));
});

test("새로 친 기호는 뜻이 바뀌지 않게 변환기 표기로 쓴다", () => {
  const source = "* 메모: 2026.09.01~2026.09.30\n";
  const output = editAndSave(source, 0, "메모", "[중요] 메모");
  // 원래 * 와 ~ 는 그대로, 새로 친 [ ]는 링크로 읽히지 않게
  assert.ok(output.startsWith("* "), output);
  assert.ok(output.includes("2026.09.01~2026.09.30"), output);
  const { doc } = load(output);
  assert.equal(doc.content[0].content[0].content[0].content[0].text, "[중요] 메모: 2026.09.01~2026.09.30");
});

test("표 칸 하나를 고쳐도 다른 칸·다른 행의 줄 맞춤 공백과 표기는 그대로다", () => {
  const source =
    "| 구분   | 내용        | 예산 |\n|--------|-------------|------|\n| 기간   | 9월~10월    | [확인 필요] |\n| 장소   | 서울        | - |\n";
  assert.equal(editAndSave(source, 0, "서울", "서울시"), source.replace("서울", "서울시"));
  // 줄 맞춤 없이 쓴 표 (AI가 만든 문서에 흔하다)
  const plain = "| 항목 | 내용 |\n|------|------|\n| 기업명 | 주식회사 예시 |\n| 홈페이지 | https://example.com/ |\n";
  assert.equal(editAndSave(plain, 0, "예시", "예시랩"), plain.replace("예시", "예시랩"));
});

test("표에 행을 넣어도 다른 행은 그대로이고, 새로 넣은 표 앞에 빈 줄이 두 번 생기지 않는다", () => {
  const source = "앞 문단\n\n| 이름   | 역할 |\n|--------|------|\n| 가     | 운영 |\n";
  const { doc, manager, baseline } = load(source);
  const table = doc.content[1];
  table.content.push(structuredClone(table.content[1]));
  editText(table.content[2], "가", "나");
  const output = editorDocToMarkdown(doc, manager, baseline);
  assert.equal(output, source + "| 나 | 운영 |\n");

  const inserted = load("앞 문단\n");
  inserted.doc.content.splice(1, 0, structuredClone(table));
  const added = editorDocToMarkdown(inserted.doc, inserted.manager, inserted.baseline);
  assert.ok(added.startsWith("앞 문단\n\n| "), JSON.stringify(added));
});
