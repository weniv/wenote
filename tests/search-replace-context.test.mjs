// 정규식 바꾸기: 앞뒤를 보는 식(\d+(?=원), (?<=price )\d+)도 앞뒤 글과 함께 다시 맞춰 실제로 바꾼다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { searchCommands } from "../editor/lib/search.js";
import { createTextareaSearch } from "../editor/components/textareaSearch.js";

const extensions = createEditorExtensions({ book: false });
const schema = getSchema(extensions);
const manager = getMarkdownManager({ book: false });
const createView = (markdown) => {
  const result = markdownToEditorDoc(markdown, manager);
  const doc = schema.nodeFromJSON(result.doc);
  const plugins = extensions.flatMap((extension) => (extension.name === "search" ? extension.config.addProseMirrorPlugins.call({}) : []));
  const view = {
    state: EditorState.create({ doc, plugins }),
    dispatch(tr) {
      this.state = this.state.apply(tr);
    },
    coordsAtPos() {
      throw new Error("no layout");
    },
  };
  const baseline = rekeyBaseline(result.baseline, doc.toJSON());
  return { view, toMarkdown: () => editorDocToMarkdown(view.state.doc.toJSON(), manager, baseline) };
};

test("앞뒤를 보는 식(\\d+(?=원), (?<=price )\\d+)으로 바꾸기·모두 바꾸기가 실제로 바꾼다", () => {
  const { view, toMarkdown } = createView("가격 1000원, price 20\n");
  const search = searchCommands(view);
  assert.equal(search.setQuery("\\d+(?=원)", { regex: true }).count, 1);
  search.replace("약 $&");
  assert.equal(toMarkdown(), "가격 약 1000원, price 20\n");
  search.setQuery("(?<=price )\\d+", { regex: true });
  assert.equal(search.replaceAll("30"), 1);
  assert.equal(toMarkdown(), "가격 약 1000원, price 30\n");

  let text = "가격 1000원, price 20";
  const area = createTextareaSearch({ getArea: () => null, getText: () => text, setText: (next) => (text = next) });
  area.setQuery("(?<=price )(\\d+)", { regex: true });
  area.replaceAll("$1$1");
  assert.equal(text, "가격 1000원, price 2020");
});
