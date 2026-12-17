// 문서 안 제목 링크(headingSlug.js): GitHub과 같은 주소 이름
import assert from "node:assert/strict";
import test from "node:test";
import { findHeading, headingSlug } from "../editor/lib/headingSlug.js";

test("GitHub과 같은 주소 이름을 만든다", () => {
  assert.equal(headingSlug("Getting Started!"), "getting-started");
  assert.equal(headingSlug("1. 설치 방법 (Windows)"), "1-설치-방법-windows");
  assert.equal(headingSlug("API_키 발급"), "api_키-발급");
  // github-slugger와 같이: 동그라미 숫자는 빼고, 전각 빈칸은 바꾸지 않고 뺀다. 맥에서 온 글(NFD)도 같은 이름
  assert.equal(headingSlug("① 개요"), "-개요");
  assert.equal(headingSlug("한글　공백"), "한글공백");
  assert.equal(headingSlug("개요".normalize("NFD")), "개요");
});

test("주소로 제목을 찾는다 (인코딩·같은 제목 번호·제목 글 그대로)", () => {
  const headings = ["개요", "설치 방법", "개요", "Q&A"];
  assert.equal(findHeading(headings, "#개요"), 0);
  assert.equal(findHeading(headings, "#개요-1"), 2);
  assert.equal(findHeading(headings, `#${encodeURIComponent("설치-방법")}`), 1);
  assert.equal(findHeading(headings, "#qa"), 3);
  assert.equal(findHeading(headings, "#설치 방법"), 1);
  assert.equal(findHeading(headings, "#없는제목"), -1);
});

test("붙인 번호 이름이 이미 있으면 번호를 더 올린다 (GitHub과 같음)", () => {
  assert.equal(findHeading(["a", "a-1", "a"], "#a-2"), 2);
  assert.equal(findHeading(["a", "a-1", "a"], "#a-1"), 1);
});

test("목차: 제목으로 링크 목록을 만들고, 맨 앞 문서 제목(제목 1 하나)은 뺀다", async () => {
  const { getSchema } = await import("@tiptap/core");
  const { createEditorExtensions, getMarkdownManager } = await import("../editor/lib/editorExtensions.js");
  const { editorDocToMarkdown, markdownToEditorDoc } = await import("../editor/lib/markdownBlocks.js");
  const { tableOfContents } = await import("../editor/lib/headingSlug.js");
  const schema = getSchema(createEditorExtensions({}));
  const manager = getMarkdownManager({ book: false });
  const toc = (markdown) => {
    const list = tableOfContents(schema.nodeFromJSON(markdownToEditorDoc(markdown, manager).doc));
    return list && editorDocToMarkdown({ type: "doc", content: [list] }, manager).trim();
  };
  assert.equal(
    toc("# 보고서\n\n## 개요\n\n### 배경 (2026)\n\n## 결과\n\n## 개요\n"),
    "- [개요](#개요)\n  - [배경 (2026)](#배경-2026)\n- [결과](#결과)\n- [개요](#개요-1)"
  );
  assert.equal(toc("### 깊은 제목\n\n## 얕은 제목\n"), "- [깊은 제목](#깊은-제목)\n- [얕은 제목](#얕은-제목)");
  // 첫 제목이 더 깊어도 같은 단계 제목끼리는 나란히 둔다
  assert.equal(toc("### a\n\n### b\n\n## c\n"), "- [a](#a)\n- [b](#b)\n- [c](#c)");
  assert.equal(toc("## 요약\n\n### 배경\n\n### 목적\n\n# 1장\n\n# 2장\n"), "- [요약](#요약)\n  - [배경](#배경)\n  - [목적](#목적)\n- [1장](#1장)\n- [2장](#2장)");
  // 건너뛴 단계(제목 1 다음 제목 3)도 한 단계만 들어가고, 그 뒤 제목 2와 나란히
  assert.equal(toc("# 가\n\n# 나\n\n### 다\n\n## 라\n"), "- [가](#가)\n- [나](#나)\n  - [다](#다)\n  - [라](#라)");
  assert.equal(toc("본문만 있어요\n"), null);
});
