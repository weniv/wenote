// 접근성: 할 일 체크 상자 이름(한국어), 편집 영역 이름
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, taskCheckboxLabel } from "../editor/lib/editorExtensions.js";

const schema = getSchema(createEditorExtensions({}));
const taskItem = (text) =>
  schema.nodes.taskItem.create({ checked: false }, schema.nodes.paragraph.create(null, text ? schema.text(text) : null));

test("할 일 체크 상자는 영어 기본값 대신 '할 일: 글'로 읽힌다 (긴 글은 줄인다)", () => {
  assert.equal(taskCheckboxLabel(taskItem("보고서 내기")), "할 일: 보고서 내기");
  assert.equal(taskCheckboxLabel(taskItem("")), "할 일: 빈 항목");
  assert.equal(taskCheckboxLabel(taskItem("가".repeat(100))), `할 일: ${"가".repeat(80)}…`);
  const extension = createEditorExtensions({}).find((item) => item.name === "taskItem");
  assert.equal(extension.options.a11y.checkboxLabel, taskCheckboxLabel);
});

test("편집 영역은 이름 있는 여러 줄 글 상자다 (ariaLabel, 기본 '본문')", () => {
  const source = readFileSync(new URL("../editor/components/ContentEditor.jsx", import.meta.url), "utf8");
  assert.match(source, /role: "textbox"/);
  assert.match(source, /"aria-multiline": "true"/);
  assert.match(source, /ariaLabel = "본문"/);
});

test("슬래시 메뉴: 포커스는 편집기에 둔 채 고른 항목을 aria-activedescendant로 알린다", () => {
  const source = readFileSync(new URL("../editor/components/SlashMenu.jsx", import.meta.url), "utf8");
  assert.match(source, /setAttribute\("aria-activedescendant"/);
  assert.match(source, /setAttribute\("aria-controls", listId\)/);
  assert.match(source, /id=\{`\$\{listId\}-\$\{index\}`\}/);
});
