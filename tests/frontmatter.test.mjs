// 문서 머리 정보(frontmatter)를 속성 목록으로 보여 주기 (editor/lib/frontmatter.js)
import assert from "node:assert/strict";
import test from "node:test";
import { frontmatterFields, frontmatterHtml } from "../editor/lib/frontmatter.js";
import { markdownToStandaloneHtml } from "../desktop/renderer/html/exportHtml.js";

test("SKILL.md 머리 정보: 이름과 긴 설명을 읽는다", () => {
  const fields = frontmatterFields('---\nname: program-result-report\ndescription: 결과보고서를 "HTML"로 만드는 스킬. 표지 → 목차\n---');
  assert.deepEqual(fields, [
    { key: "name", value: "program-result-report" },
    { key: "description", value: '결과보고서를 "HTML"로 만드는 스킬. 표지 → 목차' },
  ]);
});

test("여러 줄 글(>, |), 이어 쓴 줄, 목록, 따옴표, 한 줄 목록", () => {
  const fields = frontmatterFields(
    [
      "---",
      "title: '제목: 부제'",
      "summary: >",
      "  첫 줄",
      "  둘째 줄",
      "body: |",
      "  한 줄",
      "  두 줄",
      "plain: 이어서",
      "  쓴 값",
      "tags:",
      "  - 하나",
      '  - "둘"',
      "aliases: [가, '나']",
      "# 주석",
      "---",
    ].join("\n")
  );
  assert.deepEqual(fields, [
    { key: "title", value: "제목: 부제" },
    { key: "summary", value: "첫 줄 둘째 줄" },
    { key: "body", value: "한 줄\n두 줄" },
    { key: "plain", value: "이어서 쓴 값" },
    { key: "tags", value: "하나, 둘" },
    { key: "aliases", value: "가, 나" },
  ]);
});

test("속성 목록 HTML은 글자를 이스케이프하고, 읽을 수 없는 YAML은 적힌 그대로 보여 준다", () => {
  assert.equal(
    frontmatterHtml("---\nname: <b>x</b>\n---"),
    '<dl class="doc-properties"><dt>name</dt><dd>&lt;b&gt;x&lt;/b&gt;</dd></dl>'
  );
  assert.equal(frontmatterHtml("---\n- a\n- b\n---"), '<pre class="doc-properties"><code class="language-yaml">- a\n- b</code></pre>');
});

test("내보내기: 머리 정보가 구분선·제목이 아니라 속성 목록으로 들어간다", async () => {
  const html = await markdownToStandaloneHtml("---\nname: skill\ndescription: 설명\n---\n\n# 제목\n\n본문\n", { fallbackTitle: "x" });
  assert.match(html, /<dl class="doc-properties"><dt>name<\/dt><dd>skill<\/dd><dt>description<\/dt><dd>설명<\/dd><\/dl>/);
  assert.doesNotMatch(html, /<hr>/);
  assert.match(html, /<title>제목<\/title>/);
});
