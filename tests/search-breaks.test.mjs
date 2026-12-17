// 정규식 찾기: 줄바꿈(Shift+Enter)·글 속 그림이 든 문단에서도 넓은 식(.+)이 줄마다 찾는다
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { EditorState } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, rekeyBaseline } from "../editor/lib/markdownBlocks.js";
import { findMatches } from "../editor/lib/search.js";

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

test("줄바꿈(Shift+Enter)·글 속 그림이 든 문단에서도 넓은 식(.+)이 줄마다 찾는다", () => {
  const { view } = createView("첫 줄  \n둘째 줄\n\n글 ![](a.png) 뒤 글\n");
  const matches = findMatches(view.state.doc, ".+", { regex: true });
  assert.deepEqual(
    matches.map((match) => view.state.doc.textBetween(match.from, match.to)),
    ["첫 줄", "둘째 줄", "글 ", " 뒤 글"]
  );
});
