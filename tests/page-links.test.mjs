// 문서 링크 블록(pageLinks.js): 어떤 주소를 문서로 볼지 쓰는 곳이 정한다 (위룸은 /room/<페이지>)
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { isPageHref, pageLinkOf } from "../editor/lib/pageLinks.js";

const schema = getSchema(createEditorExtensions({}));
const firstBlock = (source) => schema.nodeFromJSON(markdownToEditorDoc(source, getMarkdownManager({ book: false })).doc).firstChild;
const isRoomPage = (href) => /^\/room\/[a-z0-9]+\/?$/.test(href);

test("기본은 이 컴퓨터의 .md 문서만 문서 링크다", () => {
  assert.equal(pageLinkOf(firstBlock("[회의록](노트/회의록.md)\n")), "노트/회의록.md");
  assert.equal(pageLinkOf(firstBlock("[새 페이지](/room/abc123def456)\n")), null);
  assert.equal(isPageHref("https://example.com/a.md"), false);
});

test("isPage를 주면 그 주소를 문서 링크로 본다", () => {
  assert.equal(pageLinkOf(firstBlock("[새 페이지](/room/abc123def456)\n"), isRoomPage), "/room/abc123def456");
  // 글과 함께 있는 링크는 문서 링크 블록이 아니다
  assert.equal(pageLinkOf(firstBlock("앞 글 [새 페이지](/room/abc123def456)\n"), isRoomPage), null);
  assert.equal(pageLinkOf(firstBlock("[회의록](노트/회의록.md)\n"), isRoomPage), null);
});

test("편집기 확장에 isPageLink를 넘긴다", () => {
  const extensions = createEditorExtensions({ openLink: () => {}, isPageLink: isRoomPage });
  const pageLinks = extensions.find((extension) => extension.name === "pageLinks");
  assert.equal(pageLinks.options.isPage, isRoomPage);
});

test("슬래시 '페이지 링크'는 onLinkPage를 준 곳에서만 보인다", async () => {
  const { blockItemsFor } = await import("../editor/lib/blockCatalog.js");
  const keys = (options) => blockItemsFor({ isBook: false, ...options }).map((item) => item.key);
  assert.ok(!keys({}).includes("pageLink"));
  assert.ok(keys({ linkPages: true }).includes("pageLink"));
  assert.ok(!keys({ linkPages: true }).includes("page"));
  let asked = 0;
  blockItemsFor({ isBook: false, linkPages: true })
    .find((item) => item.key === "pageLink")
    .insert({}, { linkPage: () => (asked += 1) });
  assert.equal(asked, 1);
});

test("원문 블록 잠금: 편집기마다 붙이고 읽는다 (없으면 null)", async () => {
  const { attachRawLock, rawLockOf } = await import("../editor/lib/rawLock.js");
  const editor = {};
  assert.equal(rawLockOf(editor), null);
  const lock = { claim: () => true };
  attachRawLock(editor, { current: lock });
  assert.equal(rawLockOf(editor), lock);
  assert.equal(rawLockOf(null), null);
});
