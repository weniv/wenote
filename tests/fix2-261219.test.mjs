// 2차 고치기 (R1·R2·R3 …): 웹판 설정 저장, 공백 뒤 > 왕복, 빈 중첩 항목 왕복
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { markdownToLoadedDoc } from "../editor/lib/markdownBlocks.js";

const require = createRequire(import.meta.url);
const { createSettings } = require("../desktop/main/settings.cjs");
const schema = getSchema(createEditorExtensions({}));
const manager = getMarkdownManager({});

test("R1: openSync 같은 것이 없는 파일 모듈(웹판)에서도 설정이 저장된다", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wenote-settings-r1-"));
  const saved = {};
  for (const name of ["openSync", "fsyncSync", "closeSync", "copyFileSync", "renameSync", "unlinkSync"]) {
    saved[name] = fs[name];
    fs[name] = undefined;
  }
  try {
    createSettings(dir).set("autoSave", true);
    assert.equal(createSettings(dir).get("autoSave"), true);
  } finally {
    Object.assign(fs, saved);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const roundTrip = (doc) => {
  const out = manager.serialize(doc);
  const again = markdownToLoadedDoc(out, manager, schema);
  return { out, again };
};
const para = (...content) => ({ type: "paragraph", content });
const text = (value) => ({ type: "text", text: value });

test("R2: 공백 뒤의 >가 저장 뒤 인용 블록으로 바뀌지 않는다", () => {
  for (const value of [" > x", "   > x", "\t> x"]) {
    const { out, again } = roundTrip({ type: "doc", content: [para(text(value))] });
    assert.equal(again.doc.content[0].type, "paragraph", JSON.stringify(out));
  }
  const { out, again } = roundTrip({ type: "doc", content: [para(text("a"), { type: "hardBreak" }, text("  > x"))] });
  assert.ok(!again.doc.content.some((n) => n.type === "blockquote"), JSON.stringify(out));
  const item = roundTrip({ type: "doc", content: [{ type: "bulletList", content: [{ type: "listItem", content: [para(text(" > y"))] }] }] });
  assert.ok(!JSON.stringify(item.again.doc).includes("blockquote"), JSON.stringify(item.out));
});

test("R2: 글 가운데 >는 그대로 둔다", () => {
  assert.equal(manager.serialize({ type: "doc", content: [para(text("a > b"))] }).trim(), "a > b");
});

test("R3: 빈 중첩 항목을 저장해도 다시 열면 부모 항목이 제목으로 바뀌지 않는다", () => {
  const item = (...content) => ({ type: "listItem", content });
  const doc = { type: "doc", content: [{ type: "bulletList", content: [item(para(text("a")), { type: "bulletList", content: [item(para())] })] }] };
  const { out, again } = roundTrip(doc);
  assert.ok(!JSON.stringify(again.doc).includes("heading"), JSON.stringify(out));
  assert.ok(JSON.stringify(again.doc).includes("bulletList"), JSON.stringify(out));
  assert.equal(again.rawCount, 0);
});

test("R6: 이웃한 두 블록을 함께 고쳐도 고친 블록의 원래 표기(setext 제목·__굵게__·들여쓴 코드)가 남는다", async () => {
  const { EditorState } = await import("@tiptap/pm/state");
  const { editorDocToMarkdown } = await import("../editor/lib/markdownBlocks.js");
  const md = "Title\n=====\n\n__bold__ x\n\n    code line\n\n끝\n";
  const loaded = markdownToLoadedDoc(md, manager, schema);
  let state = EditorState.create({ doc: schema.nodeFromJSON(loaded.doc) });
  const at = (needle) => {
    let found = null;
    state.doc.descendants((node, pos) => {
      if (found === null && node.isText && node.text.includes(needle)) found = pos + node.text.indexOf(needle);
    });
    return found;
  };
  // 뒤에서부터 고쳐 위치가 밀리지 않게 한다
  state = state.apply(state.tr.insertText("QQ", at("code") + 4));
  state = state.apply(state.tr.insertText("ZZ", at("bold") + 4 + 0));
  state = state.apply(state.tr.insertText("AA", at("Title") + 5));
  const out = editorDocToMarkdown(state.doc.toJSON(), manager, loaded.baseline);
  assert.equal(out, "TitleAA\n=====\n\n__boldZZ__ x\n\n    codeQQ line\n\n끝\n");
});
