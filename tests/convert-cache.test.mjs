// 블록 바꾸기 기억 (markdownBlocks.js convertBlock, 2026-11-10)
// 같은 블록(같은 원문·같은 뜻)을 다시 만나면 바꾼 결과를 다시 쓴다. 결과는 기억이 없을 때와 한 글자도 다르지 않아야 한다.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import { getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { clearConvertCache, convertCacheLimits, convertCacheSize, editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";

const shape = (result) => JSON.stringify({ doc: result.doc, rawCount: result.rawCount, isWholeRaw: result.isWholeRaw, map: [...result.baseline.map], sources: result.baseline.sources, gaps: result.baseline.gaps });
const sample = fs.readFileSync(new URL("../playground/sample.md", import.meta.url), "utf8");
const MODES = [
  { name: "일반", book: false, directives: false },
  { name: "위룸", book: false, directives: true },
  { name: "교재", book: true, directives: false },
];

for (const mode of MODES) {
  test(`${mode.name}: 기억에서 꺼낸 결과가 처음 바꾼 결과와 같다`, () => {
    const manager = getMarkdownManager(mode);
    clearConvertCache(manager);
    const first = markdownToEditorDoc(sample, manager);
    const cached = convertCacheSize(manager);
    assert.ok(cached > 5, `기억한 블록 ${cached}`);
    const second = markdownToEditorDoc(sample, manager);
    assert.equal(shape(second), shape(first));
    assert.equal(convertCacheSize(manager), cached, "같은 문서를 다시 읽으면 새로 기억하는 블록이 없다");
    assert.equal(editorDocToMarkdown(second.doc, manager, second.baseline), sample);
  });
}

test("돌려준 문서를 고쳐도 기억은 바뀌지 않는다", () => {
  const manager = getMarkdownManager({ book: false });
  const source = "첫 문단\n\n- 항목 하나\n- 항목 둘\n";
  const first = markdownToEditorDoc(source, manager);
  const want = shape(first);
  first.doc.content[0].content[0].text = "바꾼 글";
  first.doc.content[1].content.pop();
  const second = markdownToEditorDoc(source, manager);
  assert.equal(shape(second), want);
  second.doc.content[0].content[0].text = "또 바꾼 글";
  assert.equal(shape(markdownToEditorDoc(source, manager)), want);
});

test("같은 원문이라도 문서의 다른 곳 때문에 뜻이 다르면 따로 바꾼다 (링크 정의)", () => {
  const manager = getMarkdownManager({ book: false });
  clearConvertCache(manager);
  const block = "자세한 것은 [안내서]를 본다.";
  // 정의가 없으면 평범한 문단
  const plain = markdownToEditorDoc(`${block}\n`, manager);
  assert.equal(plain.doc.content[0].type, "paragraph");
  // 정의가 있으면 참조 링크라 원문 블록으로 지킨다 (기억한 문단을 다시 쓰면 안 된다)
  const withDefinition = `${block}\n\n[안내서]: https://example.com/guide\n`;
  const linked = markdownToEditorDoc(withDefinition, manager);
  assert.equal(linked.doc.content[0].type, "rawMarkdown");
  assert.equal(editorDocToMarkdown(linked.doc, manager, linked.baseline), withDefinition);
  // 다시 정의 없는 문서
  assert.equal(markdownToEditorDoc(`${block}\n`, manager).doc.content[0].type, "paragraph");
});

test("한 블록만 고친 문서를 다시 읽으면 그 블록만 새로 바꾼다", () => {
  const manager = getMarkdownManager({ book: false, directives: true });
  clearConvertCache(manager);
  const blocks = Array.from({ length: 200 }, (_, index) => (index % 5 === 0 ? `## 제목 ${index}` : `문단 ${index} **굵게** \`코드\``));
  markdownToEditorDoc(`${blocks.join("\n\n")}\n`, manager);
  const before = convertCacheSize(manager);
  assert.equal(before, 200);
  blocks[77] = "문단 77 고침";
  const edited = `${blocks.join("\n\n")}\n`;
  const result = markdownToEditorDoc(edited, manager);
  assert.equal(convertCacheSize(manager), before + 1);
  assert.equal(editorDocToMarkdown(result.doc, manager, result.baseline), edited);
});

test("기억은 상한을 넘으면 오래 안 쓴 것부터 버린다", () => {
  const manager = getMarkdownManager({ book: false });
  clearConvertCache(manager);
  const saved = { ...convertCacheLimits };
  convertCacheLimits.entries = 10;
  try {
    const blocks = Array.from({ length: 30 }, (_, index) => `문단 ${index}`);
    const source = `${blocks.join("\n\n")}\n`;
    const first = markdownToEditorDoc(source, manager);
    assert.equal(convertCacheSize(manager), 10);
    // 버려진 블록은 다시 바꾼다. 결과는 같다
    assert.equal(shape(markdownToEditorDoc(source, manager)), shape(first));
    assert.equal(convertCacheSize(manager), 10);
    // 글자 수 상한: 30블록을 다 담지 못한다
    clearConvertCache(manager);
    convertCacheLimits.entries = saved.entries;
    convertCacheLimits.chars = 2000;
    assert.equal(shape(markdownToEditorDoc(source, manager)), shape(first));
    const kept = convertCacheSize(manager);
    assert.ok(kept > 0 && kept < 30, `글자 수 상한으로 남은 블록 ${kept}`);
  } finally {
    Object.assign(convertCacheLimits, saved);
    clearConvertCache(manager);
  }
});
