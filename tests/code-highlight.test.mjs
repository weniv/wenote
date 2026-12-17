// 코드 블록 색칠(codeHighlight.js): 미리보기와 같은 Prism 토큰, 바뀐 블록만 다시 칠하기
import assert from "node:assert/strict";
import test from "node:test";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { codeHighlightPlugin, highlightRanges, loadAllLanguages, prismLanguage } from "../editor/lib/codeHighlight.js";
import { CODE_LANGUAGES } from "../editor/lib/codeLanguages.js";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";

test("미리보기와 같은 Prism 토큰 클래스를 단다", () => {
  const code = "const a = 1; // 메모";
  const ranges = highlightRanges(code, "js");
  const of = (text) => ranges.find((range) => code.slice(range.from, range.to) === text)?.className;
  assert.equal(of("const"), "token keyword");
  assert.equal(of("1"), "token number");
  assert.equal(of("// 메모"), "token comment");
});

test("모르는 언어·언어 없음은 칠하지 않는다", () => {
  assert.deepEqual(highlightRanges("a = 1", "없는언어"), []);
  assert.deepEqual(highlightRanges("plain", ""), []);
  assert.equal(prismLanguage("Python"), "python");
  assert.equal(prismLanguage("없는언어"), null);
});

test("코드를 고치면 그 블록만 다시 칠해도 처음부터 칠한 것과 같다", () => {
  const extensions = createEditorExtensions({});
  const schema = getSchema(extensions);
  const manager = getMarkdownManager({ book: false });
  const doc = schema.nodeFromJSON(markdownToEditorDoc("앞\n\n```js\nconst a = 1;\n```\n\n```python\ndef f():\n    return 2\n```\n", manager).doc);
  const plugin = codeHighlightPlugin();
  const plugins = [plugin];
  let state = EditorState.create({ doc, plugins });
  let codeStart = null;
  state.doc.descendants((node, pos) => {
    if (codeStart === null && node.type.name === "codeBlock") codeStart = pos + 1;
  });
  state = state.apply(state.tr.insertText("let b = 'x'; ", codeStart));
  const incremental = plugin.getState(state).find().map((d) => `${d.from}-${d.to}:${d.type.attrs.class}`).sort();
  const fresh = EditorState.create({ doc: state.doc, plugins });
  const full = plugin.getState(fresh).find().map((d) => `${d.from}-${d.to}:${d.type.attrs.class}`).sort();
  assert.deepEqual(incremental, full);
  assert.ok(incremental.some((entry) => entry.endsWith("token string")));
});

test("코드 블록을 문단으로 바꾸면 색이 남지 않는다", () => {
  const extensions = createEditorExtensions({});
  const schema = getSchema(extensions);
  const manager = getMarkdownManager({ book: false });
  const doc = schema.nodeFromJSON(markdownToEditorDoc("```js\nconst a = 1;\n```\n", manager).doc);
  const plugin = codeHighlightPlugin();
  let state = EditorState.create({ doc, plugins: [plugin] });
  assert.ok(plugin.getState(state).find().length > 0);
  state = state.apply(state.tr.setBlockType(1, 2, schema.nodes.paragraph));
  assert.equal(state.doc.firstChild.type.name, "paragraph");
  assert.deepEqual(plugin.getState(state).find(), []);
});

test("언어 고르기 목록의 줄임말도 칠한다", () => {
  for (const alias of ["node", "golang", "c++", "c#", "zsh", "console", "pwsh", "rs"]) {
    assert.ok(prismLanguage(alias), alias);
  }
});

test("미리보기: 코드 언어 줄임말을 Prism이 아는 이름으로 바꾼다 (아는 이름·모르는 이름은 그대로)", async () => {
  const { rehypeCodeLanguageAliases } = await import("../editor/lib/codeHighlight.js");
  const code = (name) => ({ type: "element", tagName: "code", properties: { className: [`language-${name}`] }, children: [] });
  const tree = { type: "root", children: [code("node"), code("golang"), code("python"), code("없는언어")] };
  rehypeCodeLanguageAliases()(tree);
  assert.deepEqual(
    tree.children.map((node) => node.properties.className[0]),
    ["language-javascript", "language-go", "language-python", "language-없는언어"]
  );
});

// 이 시험은 파일 맨 끝에 둔다: 나머지 언어를 받기 전·후를 본다 (받은 뒤에는 같은 프로세스에서 계속 등록돼 있다)
test("언어 고르기 목록의 언어·줄임말은 처음부터 칠하고, 목록에 없는 언어는 나머지 언어를 받은 뒤 다시 칠한다", async () => {
  for (const item of CODE_LANGUAGES) {
    if (item.id === "text" || item.id === "chart") continue;
    assert.ok(prismLanguage(item.id), item.id);
    for (const alias of item.aliases || []) assert.ok(prismLanguage(alias), alias);
  }
  assert.ok(highlightRanges("graph TD; A-->B", "mermaid").length > 0, "mermaid도 처음부터");
  assert.equal(prismLanguage("haskell"), null, "목록에 없는 언어는 처음에 싣지 않는다");
  const extensions = createEditorExtensions({});
  const schema = getSchema(extensions);
  const manager = getMarkdownManager({ book: false });
  const source = ["```haskell", 'main = putStrLn "hi"', "```", "", "```js", "const a = 1;", "```", ""].join("\n");
  const doc = schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc);
  const plugin = codeHighlightPlugin();
  let state = EditorState.create({ doc, plugins: [plugin] });
  const haskellEnd = state.doc.firstChild.nodeSize;
  const inHaskell = () => plugin.getState(state).find(0, haskellEnd).length;
  assert.equal(inHaskell(), 0);
  assert.ok(plugin.getState(state).find(haskellEnd).length > 0, "js는 바로 칠한다");
  await loadAllLanguages();
  assert.equal(prismLanguage("haskell"), "haskell");
  state = state.apply(state.tr.setMeta(plugin, "languages"));
  assert.ok(inHaskell() > 0, "받은 뒤 다시 칠한다");
});
