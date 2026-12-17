// 첨부 파일 카드(fileLinks.js): "📎 이름" 링크 한 줄만 파일로 본다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { fileLinkOf } from "../editor/lib/fileLinks.js";
import { createEditorImageTarget } from "../editor/lib/imageUploadTarget.js";

const schema = getSchema(createEditorExtensions({}));
const manager = getMarkdownManager({ book: false });
const firstBlock = (source) => schema.nodeFromJSON(markdownToEditorDoc(source, manager).doc).firstChild;

test("📎로 시작하는 링크 하나만 든 문단은 파일이다", () => {
  assert.deepEqual(fileLinkOf(firstBlock("[📎 과제 1.html](https://bucket.test/a.html)\n")), { href: "https://bucket.test/a.html", name: "과제 1.html", size: null });
});

test("새 첨부는 실제 업로드 크기를 링크 title에 넣고, 마크다운으로 다시 열어도 크기를 읽는다", () => {
  const listeners = new Set();
  const editor = {
    state: EditorState.create({ schema }),
    on: (_, callback) => listeners.add(callback),
    off: (_, callback) => listeners.delete(callback),
    view: { dispatch: (transaction) => {
      editor.state = editor.state.apply(transaction);
      listeners.forEach((callback) => callback({ transaction }));
    } },
  };
  const href = "https://bucket.test/a.pdf?signature=keep#original";
  const target = createEditorImageTarget(editor, undefined, { asFile: true });
  target.insert({ url: href, name: "강의.pdf", size: 2516582 });
  target.dispose();
  const markdown = editorDocToMarkdown(editor.state.doc.toJSON(), manager);
  assert.match(markdown, /"wenote:file-size=2516582"/);
  assert.deepEqual(fileLinkOf(firstBlock(markdown)), { href, name: "강의.pdf", size: 2516582 });
});

test("크기 title과 기존 링크는 일반·교재 마크다운 왕복 및 다른 블록 편집에서 그대로 남는다", () => {
  for (const book of [false, true]) {
    const markdownManager = getMarkdownManager({ book });
    for (const suffix of ["", ' "기존 설명 860KB"', ' "wenote:file-size=880640"']) {
      const source = `[📎 오래된 파일.pdf](https://bucket.test/a.pdf?signature=keep#page=3${suffix})\r\n\r\n다른 문단\r\n`;
      const loaded = markdownToEditorDoc(source, markdownManager);
      assert.equal(loaded.rawCount, 0);
      const doc = schema.nodeFromJSON(loaded.doc).toJSON();
      const baseline = rekeyBaseline(loaded.baseline, doc);
      assert.equal(editorDocToMarkdown(doc, markdownManager, baseline), source);
      doc.content[1].content[0].text = "고친 문단";
      assert.equal(editorDocToMarkdown(doc, markdownManager, baseline), source.replace("다른 문단", "고친 문단"));
      doc.content[0].content[0].text = "📎 새 이름.pdf";
      const changed = editorDocToMarkdown(doc, markdownManager, baseline);
      assert.equal(fileLinkOf(firstBlock(changed)).size, suffix.includes("wenote:") ? 880640 : null);
      assert.equal(fileLinkOf(firstBlock(changed)).href, "https://bucket.test/a.pdf?signature=keep#page=3");
    }
  }
});

test("보통 링크·글이 섞인 문단·📎 없는 링크는 파일이 아니다", () => {
  assert.equal(fileLinkOf(firstBlock("[과제.html](https://bucket.test/a.html)\n")), null);
  assert.equal(fileLinkOf(firstBlock("앞 글 [📎 과제.html](https://bucket.test/a.html)\n")), null);
  assert.equal(fileLinkOf(firstBlock("[📎 과제.html](https://bucket.test/a.html) 뒤 글\n")), null);
  assert.equal(fileLinkOf(firstBlock("📎 그냥 글\n")), null);
});

test("canOpen이 참인 파일 카드만 '열기' 단추를 단다 (위룸의 HTML)", () => {
  const source = "[📎 소개.html](https://bucket.test/a.html)\n\n[📎 강의.pdf](https://bucket.test/b.pdf)\n";
  const widgetKeys = (openFile) => {
    const extensions = createEditorExtensions({ openFile });
    const doc = getSchema(extensions).nodeFromJSON(markdownToEditorDoc(source, manager).doc);
    const fileLinks = extensions.find((extension) => extension.name === "fileLinks");
    const [plugin] = fileLinks.config.addProseMirrorPlugins.call({ options: { ...fileLinks.options } });
    const state = EditorState.create({ doc, plugins: [plugin] });
    return plugin.getState(state).find().filter((decoration) => decoration.spec.key).map((decoration) => decoration.spec.key);
  };
  const opened = [];
  const keys = widgetKeys({ open: (file) => opened.push(file), canOpen: (file) => /\.html?$/i.test(file.name) });
  assert.equal(keys.length, 2);
  assert.match(keys[0], /^file-download:open:/);
  assert.doesNotMatch(keys[1], /open:/);
  assert.ok(widgetKeys(null).every((key) => !key.includes("open:")));
});

test("파일 카드 장식은 글자를 치고 지우고 블록 안에 넣어도 문서 전체를 훑은 결과와 같다 (맨 위 블록마다 기억, 2026-11-11)", () => {
  const source = [
    "[📎 맨 위.pdf](https://bucket.test/top.pdf)",
    "",
    "- [📎 목록 안.zip](https://bucket.test/list.zip)",
    "- 그냥 항목",
    "",
    "> [📎 인용 안.hwp](https://bucket.test/quote.hwp)",
    "",
    "| 이름 | 파일 |",
    "| --- | --- |",
    "| 가 | [📎 칸 안.pdf](https://bucket.test/cell.pdf) |",
    "",
    "끝 문단",
    "",
  ].join("\n");
  const extensions = createEditorExtensions({});
  const localSchema = getSchema(extensions);
  const fileLinks = extensions.find((extension) => extension.name === "fileLinks");
  const [plugin] = fileLinks.config.addProseMirrorPlugins.call({ options: { ...fileLinks.options } });
  const shape = (decoration) => `${decoration.from}-${decoration.to}:${decoration.spec.key || decoration.type.attrs?.class || ""}`;
  // 고치기 전 방식: 문서 전체를 훑는다 (문단은 안을 보지 않고, 다른 블록은 안까지)
  const expected = (doc) => {
    const found = [];
    doc.descendants((node, pos) => {
      if (node.type.name !== "paragraph") return true;
      const file = fileLinkOf(node);
      if (file) found.push(`${pos}-${pos + node.nodeSize}`);
      return false;
    });
    return found;
  };
  const actual = (state) => plugin.getState(state).find().filter((decoration) => decoration.type.attrs?.class === "file-attachment").map((decoration) => `${decoration.from}-${decoration.to}`).sort((a, b) => parseInt(a) - parseInt(b));
  let state = EditorState.create({ doc: localSchema.nodeFromJSON(markdownToEditorDoc(source, manager).doc), plugins: [plugin] });
  assert.equal(expected(state.doc).length, 4);
  assert.deepEqual(actual(state), expected(state.doc));
  const textPos = (text) => {
    let at = null;
    state.doc.descendants((node, pos) => {
      if (at === null && node.isText && node.text.includes(text)) at = pos + node.text.indexOf(text);
    });
    return at;
  };
  const steps = [
    (s) => s.tr.insertText("가나다", textPos("끝 문단")), // 맨 뒤에 친다 → 앞 카드는 그대로
    (s) => s.tr.insertText("앞에 친 글 ", 1), // 맨 앞 카드 문단에 글이 끼면 카드가 아니다
    (s) => s.tr.delete(textPos("앞에 친 글 "), textPos("앞에 친 글 ") + "앞에 친 글 ".length), // 다시 카드
    (s) => s.tr.insertText("x", textPos("그냥 항목")), // 목록 안을 고쳐도 목록 안 카드는 그대로
    (s) => s.tr.delete(textPos("칸 안.pdf") - 3, textPos("칸 안.pdf") + 2), // 칸 안 카드를 망가뜨림
  ];
  for (const [k, step] of steps.entries()) {
    state = state.apply(step(state));
    assert.deepEqual(actual(state), expected(state.doc), `걸음 ${k}`);
  }
  assert.equal(expected(state.doc).length, 3);
  assert.ok(plugin.getState(state).find().some((decoration) => shape(decoration).includes("file-download:")));
});
