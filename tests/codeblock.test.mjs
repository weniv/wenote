import assert from "node:assert/strict";
import test from "node:test";
import { CODE_FENCE_INPUT, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { codeLanguageLabel, filterCodeLanguages, findCodeLanguage } from "../editor/lib/codeLanguages.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";

test("``` alone at the start of a paragraph becomes a code block, inline backticks do not", () => {
  assert.ok(CODE_FENCE_INPUT.test("```"));
  assert.ok(!CODE_FENCE_INPUT.test("a ```"));
  assert.ok(!CODE_FENCE_INPUT.test("````"));
});

test("language button shows a friendly name for common aliases and keeps unknown names as written", () => {
  assert.equal(codeLanguageLabel("js"), "JavaScript");
  assert.equal(codeLanguageLabel("Python"), "Python");
  assert.equal(codeLanguageLabel("elixir"), "elixir");
  assert.equal(codeLanguageLabel(null), "일반 텍스트");
  assert.equal(findCodeLanguage("yml")?.id, "yaml");
});

test("language search ranks prefix matches first and offers a custom name", () => {
  const ids = filterCodeLanguages("py").map((item) => item.id);
  assert.equal(ids[0], "python");
  const custom = filterCodeLanguages("elixir");
  assert.deepEqual(custom.at(-1), { id: "elixir", label: "elixir", custom: true });
  assert.ok(!filterCodeLanguages("two words").some((item) => item.custom));
  assert.equal(filterCodeLanguages("")[0].id, null);
});

test("a language picked from the list is saved on the fence line", () => {
  const manager = getMarkdownManager({ book: false });
  const { doc, baseline } = markdownToEditorDoc("```js\nconst a = 1;\n```\n", manager);
  assert.equal(editorDocToMarkdown(doc, manager, baseline), "```js\nconst a = 1;\n```\n");
  doc.content[0].attrs = { ...doc.content[0].attrs, language: "typescript" };
  assert.match(editorDocToMarkdown(doc, manager, baseline), /^```typescript\nconst a = 1;\n```/);
});

test("different languages are not shown under another language's name", () => {
  assert.equal(codeLanguageLabel("xml"), "XML");
  assert.equal(codeLanguageLabel("scss"), "SCSS");
  assert.equal(findCodeLanguage("xml")?.id, "xml");
});
