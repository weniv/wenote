import assert from "node:assert/strict";
import test from "node:test";
import { createCodeRunSlot, isCodeRunner, runnableLanguage } from "../editor/lib/codeRun.js";

// 호스트 실행기 흉내: 부른 순서를 적는다
const fakeRunner = (languages = ["python", "javascript"]) => {
  const calls = [];
  const runner = {
    languages,
    attach({ panel, language, code, setBusy }) {
      calls.push(["attach", language, code, panel]);
      return {
        run: () => {
          calls.push(["run", language]);
          setBusy(true);
        },
        stop: () => {
          calls.push(["stop", language]);
          setBusy(false);
        },
        update: (next) => calls.push(["update", next.language, next.code]),
        destroy: () => calls.push(["destroy", language]),
      };
    },
  };
  return { runner, calls };
};

test("without a host runner there is no run slot (wenote default)", () => {
  assert.equal(isCodeRunner(null), false);
  assert.equal(isCodeRunner({}), false);
  assert.equal(isCodeRunner({ attach() {}, languages: [] }), false);
  assert.equal(runnableLanguage(null, "python"), null);
  const states = [];
  const slot = createCodeRunSlot(null, { panel: {}, onState: (state) => states.push(state) });
  assert.equal(slot.sync({ language: "python", code: "print(1)" }), null);
  slot.toggle();
  assert.deepEqual(states, []);
});

test("only languages the host runs get a run button, aliases included", () => {
  const { runner } = fakeRunner(["python"]);
  assert.equal(runnableLanguage(runner, "python"), "python");
  assert.equal(runnableLanguage(runner, "py"), "python");
  assert.equal(runnableLanguage(runner, "Python"), "python");
  assert.equal(runnableLanguage(runner, "javascript"), null);
  assert.equal(runnableLanguage(runner, "html"), null);
  assert.equal(runnableLanguage(runner, ""), null);
  assert.equal(runnableLanguage(runner, null), null);
  const both = fakeRunner().runner;
  assert.equal(runnableLanguage(both, "js"), "javascript");
  assert.equal(runnableLanguage(both, "node"), "javascript");
  assert.equal(runnableLanguage(both, "typescript"), null);
});

test("the slot attaches once, passes code updates, and toggles run/stop by busy state", () => {
  const { runner, calls } = fakeRunner();
  const panel = { id: "panel" };
  const states = [];
  const slot = createCodeRunSlot(runner, { panel, onState: (state) => states.push({ ...state }) });
  assert.equal(slot.sync({ language: "py", code: "print(1)" }), "python");
  assert.deepEqual(calls[0], ["attach", "python", "print(1)", panel]);
  assert.deepEqual(states.at(-1), { language: "python", busy: false });

  slot.sync({ language: "python", code: "print(2)" });
  assert.deepEqual(calls.at(-1), ["update", "python", "print(2)"]);
  assert.equal(calls.filter(([name]) => name === "attach").length, 1);

  slot.toggle();
  assert.deepEqual(calls.at(-1), ["run", "python"]);
  assert.equal(slot.busy, true);
  assert.deepEqual(states.at(-1), { language: "python", busy: true });
  slot.toggle();
  assert.deepEqual(calls.at(-1), ["stop", "python"]);
  assert.equal(slot.busy, false);
});

test("changing the language swaps or removes the runner; destroy cleans up", () => {
  const { runner, calls } = fakeRunner();
  const states = [];
  const slot = createCodeRunSlot(runner, { panel: {}, onState: (state) => states.push({ ...state }) });
  slot.sync({ language: "python", code: "x" });
  slot.sync({ language: "javascript", code: "x" });
  assert.deepEqual(calls.slice(-2), [["destroy", "python"], ["attach", "javascript", "x", {}]]);
  slot.sync({ language: "html", code: "<p>" });
  assert.deepEqual(calls.at(-1), ["destroy", "javascript"]);
  assert.deepEqual(states.at(-1), { language: null, busy: false });
  slot.sync({ language: "js", code: "1" });
  slot.destroy();
  assert.deepEqual(calls.at(-1), ["destroy", "javascript"]);
  // 없앤 뒤에는 다시 붙이지 않는다
  assert.equal(slot.sync({ language: "python", code: "1" }), null);
  assert.equal(calls.filter(([name]) => name === "attach").length, 3);
});

test("a busy report after detaching is ignored", () => {
  let report = null;
  const runner = {
    languages: ["python"],
    attach: ({ setBusy }) => {
      report = setBusy;
      return { destroy() {} };
    },
  };
  const states = [];
  const slot = createCodeRunSlot(runner, { panel: {}, onState: (state) => states.push({ ...state }) });
  slot.sync({ language: "python", code: "" });
  slot.sync({ language: "text", code: "" });
  const count = states.length;
  report(true);
  assert.equal(states.length, count);
  assert.equal(slot.busy, false);
});

test("the code block view only builds the run button when a runner is given", async () => {
  const { readFile } = await import("node:fs/promises");
  const source = await readFile(new URL("../editor/components/codeBlockView.js", import.meta.url), "utf8");
  assert.match(source, /const runner = isCodeRunner\(codeRunner\) \? codeRunner : null;/);
  assert.match(source, /const runButton = runner \?/);
  assert.match(source, /const runPanel = runner \?/);
  const editor = await readFile(new URL("../editor/components/ContentEditor.jsx", import.meta.url), "utf8");
  assert.match(editor, /codeRunner = null,/);
  assert.match(editor, /createCodeBlockView\(\{ mermaidPreview: true, htmlPreview, htmlPreviewRemote, codeRunner, chartTools:/);
});
