// 10/28 독립 검토 후속: 위룸을 위해 넣은 동작은 위룸(directives, 교재 아님)에서만 켠다.
// 블로그·게시판·교재·관리자 편집기는 오늘 전 그대로 (Tab 통과, '| ' 규칙 없음, 빈 문단 "" 저장, 붙여넣기 홑 줄바꿈은 띄어쓰기).
// 그 밖에 검토에서 찾은 것: 메모 덩어리 둘, 위룸 굵게(BookStrong) 원문 블록, 홑 물결 이스케이프, 다른 문서 메모 번호, 표 칸 지킴이와 한글 조합.
// 실사용 점검: 화면 아래쪽에서 여는 창(메모·표 크기)의 위·아래 자리, 블록·표 끌기 도중 편집기가 없어질 때.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import { Editor, getSchema } from "@tiptap/core";
import { Slice } from "@tiptap/pm/model";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc, markdownToLoadedDoc } from "../editor/lib/markdownBlocks.js";
import { BlockIndent, passTabAfterEscape } from "../editor/lib/blockIndent.js";
import { QUOTE_BAR_INPUT } from "../editor/lib/markdownInput.js";
import { clipboardText, escapeLoneTildes, markdownPasteOptions, markdownSlice } from "../editor/lib/markdownClipboard.js";
import {
  findMemoStores,
  listMemos,
  memoClipboardSerializer,
  memoSignature,
  memoSignaturesInHtml,
  mergeMemoLists,
  remapPastedMemos,
} from "../editor/lib/memos.js";
import { CellBlockGuard } from "../editor/lib/tableCellGuard.js";
import { chooseSide, placeNear } from "../editor/components/menuPlace.js";

const MODES = {
  plain: { book: false, directives: false },
  book: { book: true, directives: false },
  site: { book: false, directives: true },
};
const setup = (mode) => {
  const options = MODES[mode];
  const extensions = createEditorExtensions({ ...options, undoRedo: false });
  return { extensions, schema: getSchema(extensions), manager: getMarkdownManager(options) };
};
const T = (text, marks) => ({ type: "text", text, ...(marks ? { marks } : {}) });
const P = (...content) => ({ type: "paragraph", ...(content.length ? { content } : {}) });
const save = (mode, content) => {
  const { schema, manager } = setup(mode);
  return editorDocToMarkdown(schema.nodeFromJSON({ type: "doc", content }).toJSON(), manager);
};
const source = (path) => readFileSync(new URL(path, import.meta.url), "utf8");

// 1. Tab ------------------------------------------------------------------------------------------------------------------

const extensionNames = (mode) => {
  const editor = new Editor({ element: null, extensions: setup(mode).extensions, content: { type: "doc", content: [P(T("가"))] } });
  const names = editor.extensionManager.extensions.map((extension) => extension.name);
  editor.destroy();
  return names;
};

test("블로그·교재 편집기에는 Tab 받기(tabStop)가 없다: 들여쓸 것이 없는 Tab은 오늘 전처럼 브라우저로 넘어간다", () => {
  assert.equal(extensionNames("plain").includes("tabStop"), false);
  assert.equal(extensionNames("book").includes("tabStop"), false);
  assert.equal(extensionNames("site").includes("tabStop"), true);
  // 블로그의 BlockIndent: 문단 커서의 Tab은 받지 않는다 (false → 다음 처리·브라우저)
  const { extensions, schema } = setup("plain");
  const indent = extensions.find((extension) => extension.name === "blockIndent");
  assert.equal(indent.options.tabStop, false);
  assert.deepEqual(BlockIndent.config.addExtensions.call({ options: indent.options }), []);
  const doc = schema.nodeFromJSON({ type: "doc", content: [P(T("가"))] });
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, 2) });
  const keys = BlockIndent.config.addKeyboardShortcuts.call({ editor: { isEditable: true, state } });
  assert.equal(keys.Tab(), false);
  assert.equal(keys["Shift-Tab"](), false);
});

test("위룸에서도 Esc를 누른 바로 다음 Tab·Shift+Tab은 편집기가 받지 않는다 (키보드로 빠져나갈 길)", () => {
  const escape = { escaped: false };
  const key = (name, extra = {}) => passTabAfterEscape(escape, { key: name, ctrlKey: false, altKey: false, metaKey: false, ...extra });
  assert.equal(key("Tab"), false);
  key("Escape");
  assert.equal(key("Tab"), true);
  // 한 번만: 그다음 Tab은 다시 편집기가 받는다
  assert.equal(key("Tab"), false);
  // Shift를 누르고 Tab (Shift+Tab)
  key("Escape");
  key("Shift");
  assert.equal(key("Tab", { shiftKey: true }), true);
  // Esc 다음 다른 글자를 치면 보통 Tab
  key("Escape");
  key("a");
  assert.equal(key("Tab"), false);
  // 플러그인이 DOM 키 처리(가장 먼저)에서 쓴다
  const [stop] = BlockIndent.config.addExtensions.call({ options: { tabStop: true } });
  const [plugin] = stop.config.addProseMirrorPlugins.call({});
  const down = (name) => plugin.props.handleDOMEvents.keydown(null, { key: name, ctrlKey: false, altKey: false, metaKey: false });
  assert.equal(down("Tab"), false);
  down("Escape");
  assert.equal(down("Tab"), true);
});

// 2. 메모 덩어리 둘 --------------------------------------------------------------------------------------------------------

const memoMark = (id) => [{ type: "memo", attrs: { id } }];
const memoEditor = () => {
  const { extensions } = setup("site");
  const editor = new Editor({ element: null, extensions, content: { type: "doc", content: [P()] } });
  return { editor, schema: editor.schema, plugins: editor.extensionManager.plugins };
};
const shape = (doc) => {
  const out = [];
  doc.forEach((node) => out.push(node.type.name === "memoStore" ? `S(${node.attrs.memos.map((memo) => memo.id).join(",")})` : node.content.size ? "P" : "P0"));
  return out.join(" ");
};

test("메모 덩어리가 둘이면 입력 한 번에 하나로 합치고, 그 뒤 입력에 덩어리가 옮겨지거나 빈 문단이 늘지 않는다", () => {
  const { editor, schema, plugins } = memoEditor();
  const json = {
    type: "doc",
    content: [
      P(T("가", memoMark("1")), T(" 나"), T("다", memoMark("2"))),
      { type: "memoStore", attrs: { memos: [{ id: "1", date: "2026-10-28", text: "첫 메모" }] } },
      { type: "memoStore", attrs: { memos: [{ id: "2", date: "2026-10-28", text: "둘째 메모" }] } },
    ],
  };
  let state = EditorState.create({ schema, plugins, doc: schema.nodeFromJSON(json) });
  const shapes = [];
  for (let i = 0; i < 4; i += 1) {
    ({ state } = state.applyTransaction(state.tr.insertText("x", 2)));
    shapes.push(shape(state.doc));
  }
  assert.deepEqual(shapes, ["P S(1,2)", "P S(1,2)", "P S(1,2)", "P S(1,2)"]);
  assert.deepEqual(
    listMemos(state.doc).map((memo) => [memo.id, memo.text]),
    [
      ["1", "첫 메모"],
      ["2", "둘째 메모"],
    ]
  );
  editor.destroy();
});

test("덩어리 뒤의 문단은 덩어리 앞으로 옮긴다: 덩어리는 지우고 다시 넣지 않고, 그 문단의 커서는 따라간다", () => {
  const { editor, schema, plugins } = memoEditor();
  const json = {
    type: "doc",
    content: [P(T("가", memoMark("1"))), { type: "memoStore", attrs: { memos: [{ id: "1", date: "", text: "메모" }] } }, P(T("뒤"))],
  };
  const doc = schema.nodeFromJSON(json);
  // "뒤" 끝에 커서를 두고 한 글자
  const state = EditorState.create({ schema, plugins, doc, selection: TextSelection.create(doc, doc.content.size - 1) });
  const typed = state.tr.insertText("z");
  const { state: next, transactions } = state.applyTransaction(typed);
  assert.equal(shape(next.doc), "P P S(1)");
  assert.equal(next.doc.child(1).textContent, "뒤z");
  // 커서는 옮긴 문단 끝 ("뒤z" 뒤)
  assert.equal(next.selection.$from.parent.textContent, "뒤z");
  assert.equal(next.selection.$from.parentOffset, 2);
  // 지킴이 거래는 덩어리를 지우지 않았다 (덩어리 범위를 덮는 단계가 없다)
  const guard = transactions.slice(1);
  assert.ok(guard.length);
  for (const tr of guard) {
    tr.steps.forEach((step, index) => {
      const before = tr.docs[index];
      const store = findMemoStores(before)[0];
      if (!store) return;
      assert.ok(!(step.from <= store.pos && step.to >= store.pos + store.node.nodeSize), "덩어리를 지우는 단계");
    });
  }
  assert.equal(findMemoStores(next.doc).length, 1);
  editor.destroy();
});

test("mergeMemoLists: 같은 번호는 내용 있는 것, 둘 다 있으면 나중에 고친 것", () => {
  const merged = mergeMemoLists([
    [
      { id: "1", date: "2026-10-27", text: "" },
      { id: "2", date: "2026-10-27", text: "옛 글" },
    ],
    [
      { id: "1", date: "2026-10-27", text: "내용" },
      { id: "2", date: "2026-10-27", text: "새 글", edited: "2026-10-28 10:00" },
      { id: "3", date: "2026-10-28", text: "셋" },
    ],
  ]);
  assert.deepEqual(
    merged.map((memo) => [memo.id, memo.text]),
    [
      ["1", "내용"],
      ["2", "새 글"],
      ["3", "셋"],
    ]
  );
});

// 3. 위룸 굵게(SiteStrong) -------------------------------------------------------------------------------------------------

const rawCount = (mode, markdown) => markdownToEditorDoc(markdown, setup(mode).manager).rawCount;

test("위룸: 링크·코드가 든 굵게, 빈칸에 둘러싸인 **는 원문 블록이 되지 않는다 (오늘 전처럼 일반 규칙)", () => {
  for (const markdown of [
    "위니버시티 교재 **[바이브 코딩 에센셜](/book/essentials-vibecoding/)**를 참고해주세요.",
    "주의할 점은 **굵게(`**`)를 기울임(`*`)보다 먼저 처리**해야 한다는 것입니다.",
    "x ** 2 + y ** 2 를 계산한다.",
    "**`code`**에서",
    "별점 ** 다섯 개 **",
    // 맡지 않은 앞 굵게의 닫는 **에서 다시 열지 않는다
    "CSV의 기본 인코딩을 **`utf-8-sig`**로 지정한 이유는 Excel이 UTF-8을 **CP949**(Windows 한국어)로 오해해",
    "**[전체 원본 CSV 다운로드](/downloads/x.csv)**를 첨부합니다. 자료는 **2020-10-15~2026-10-15, 2,192일**입니다.",
  ]) {
    assert.equal(rawCount("site", markdown), 0, markdown);
    assert.equal(rawCount("site", markdown), rawCount("plain", markdown), markdown);
  }
});

test("위룸: 한글에 붙은 굵게(**(긴급)**회의, **담당:**김)는 그대로 굵게로 읽고 같은 표기로 저장한다", () => {
  const { schema, manager } = setup("site");
  for (const markdown of ["**(긴급)**회의", "**담당:**김"]) {
    const loaded = markdownToLoadedDoc(markdown, manager, schema);
    assert.equal(loaded.rawCount, 0);
    const text = loaded.doc.content[0].content[0];
    assert.deepEqual(text.marks, [{ type: "bold" }], markdown);
    assert.equal(editorDocToMarkdown(loaded.doc, manager).trim(), markdown);
  }
});

// 4. 빈 문단 --------------------------------------------------------------------------------------------------------------

test("빈 문단은 위룸만 &nbsp;로 쓰고, 블로그·교재는 오늘 전처럼 빈 줄로 쓴다", () => {
  const content = [P(T("가")), P(), P(T("나"))];
  assert.equal(save("site", content), "가\n\n&nbsp;\n\n나");
  assert.equal(save("plain", content), "가\n\n\n\n나");
  assert.equal(save("book", content), "가\n\n\n\n나");
  // 끝 빈 문단은 어디서나 쓰지 않는다
  assert.equal(save("plain", [P(T("가")), P()]).trim(), "가");
  assert.equal(save("site", [P(T("가")), P()]).trim(), "가");
});

test("위룸에서 빈 문단이 든 부분을 복사하면 글자 판에는 &nbsp; 대신 빈 줄이 들어간다", () => {
  const { schema, manager } = setup("site");
  const doc = schema.nodeFromJSON({ type: "doc", content: [P(T("굵게", [{ type: "bold" }])), P(), P(T("다음 글"))] });
  const text = clipboardText(schema, new Slice(doc.content, 0, 0), manager);
  assert.equal(text.includes("&nbsp;"), false);
  assert.equal(text, "**굵게**\n\n\n\n다음 글");
  // 블로그는 오늘 전과 같다
  const plain = setup("plain");
  const plainDoc = plain.schema.nodeFromJSON(doc.toJSON());
  assert.equal(clipboardText(plain.schema, new Slice(plainDoc.content, 0, 0), plain.manager), "**굵게**\n\n\n\n다음 글");
});

// 5. 홑 물결 ---------------------------------------------------------------------------------------------------------------

test("붙여넣기 홑 물결 막기는 취소선이 된 물결만: 들여 쓴 코드·HTML 블록·수식·목록 안 코드의 물결은 그대로", () => {
  for (const markdown of [
    "    경로는 ~/projects 이다\n    cd ~/work",
    "<div>\n1~2시\n</div>",
    "$$\na \\sim b ~ c\n$$",
    "$$\na ~b~ c\n$$",
    "값은 $a~b~c$ 이다",
    '::img{src="./a~b.png"}',
    "- [ ] 회의 1~2시\n- [x] 4만~6만",
    "1. 설치\n   - 하위 단계\n\n     ```bash\n     cd ~/work\n     ```\n",
  ]) {
    assert.equal(escapeLoneTildes(markdown), markdown, markdown);
  }
  assert.equal(escapeLoneTildes("[링크](./a~b.md) 와 ~취소~ 아님"), "[링크](./a~b.md) 와 \\~취소\\~ 아님");
  assert.equal(escapeLoneTildes("시간 1~5시, 예산 4만~6만"), "시간 1\\~5시, 예산 4만\\~6만");
  assert.equal(escapeLoneTildes("~~취소~~"), "~~취소~~");
});

test("목록 안 코드 블록을 붙여 넣어도 코드 안 물결이 \\~가 되지 않는다 (모든 편집기)", () => {
  for (const mode of ["plain", "site"]) {
    const { schema, manager } = setup(mode);
    const slice = markdownSlice(schema, "1. 설치\n\n   ```bash\n   cd ~/work\n   ```\n", manager);
    let code = "";
    slice.content.descendants((node) => {
      if (node.type.name === "codeBlock") code = node.textContent;
    });
    assert.equal(code, "cd ~/work", mode);
  }
});

// 6. 홑 줄바꿈 -------------------------------------------------------------------------------------------------------------

const vscode = { types: ["text/plain", "vscode-editor-data"] };
const notepad = { types: ["text/plain"] };

test("붙여넣기 홑 줄바꿈 → 줄바꿈은 위룸만, VS Code에서 복사한 것은 빼고", () => {
  assert.deepEqual(markdownPasteOptions(notepad, { site: true }), { lineBreaks: true });
  assert.deepEqual(markdownPasteOptions(vscode, { site: true }), { lineBreaks: false });
  assert.deepEqual(markdownPasteOptions(notepad, { site: false }), { lineBreaks: false });
  // 블로그(옵션 없음): 마크다운 뜻 그대로 (홑 줄바꿈은 띄어쓰기, 오늘 전과 같다)
  const { schema, manager } = setup("plain");
  const slice = markdownSlice(schema, "첫 줄은 길게 이어\n쓴 문장이다.\n\n- 항목", manager);
  const first = slice.content.firstChild;
  assert.equal(first.content.content.some((node) => node.type.name === "hardBreak"), false);
  const doc = schema.topNodeType.create(null, slice.content);
  assert.equal(editorDocToMarkdown(doc.toJSON(), manager), "첫 줄은 길게 이어\n쓴 문장이다.\n\n- 항목");
  // 위룸: 줄바꿈
  const site = setup("site");
  const roomSlice = markdownSlice(site.schema, "[홍길동] 2시\n[김철수] 2층\n- 준비물", site.manager, markdownPasteOptions(notepad, { site: true }));
  assert.ok(roomSlice.content.firstChild.content.content.some((node) => node.type.name === "hardBreak"));
});

test("ContentEditor는 위룸 변환기(manager.site)일 때만 줄바꿈 붙여넣기를 켠다", () => {
  assert.equal(setup("site").manager.site, true);
  assert.equal(setup("plain").manager.site, false);
  assert.equal(setup("book").manager.site, false);
  assert.match(source("../editor/components/ContentEditor.jsx"), /markdownPasteOptions\(event\.clipboardData, \{ site: managerRef\.current\.site \}\)/);
});

// 7. 형광펜 단추 -----------------------------------------------------------------------------------------------------------

test("서식 메뉴의 <mark> 형광펜 단추는 위룸(site)에서만, <mark> 읽기는 모든 편집기", () => {
  assert.match(source("../editor/components/SelectionMenu.jsx"), /site && !isBook && editor\.schema\.marks\.highlight && \{/);
  assert.match(source("../editor/components/ContentEditor.jsx"), /site=\{siteBlocks\}/);
  for (const mode of ["plain", "book", "site"]) {
    assert.equal(rawCount(mode, "<mark>형광</mark> 글"), 0, mode);
  }
});

// 8. '| ' 인용 -------------------------------------------------------------------------------------------------------------

const quoteRules = (mode) => {
  const { extensions, schema } = setup(mode);
  const input = extensions.find((extension) => extension.name === "quoteInput");
  if (!input) return [];
  return input.config.addInputRules.call({ editor: { schema }, options: input.options }).filter((rule) => String(rule.find) === String(QUOTE_BAR_INPUT));
};

test("줄 맨 앞 '| ' 인용 규칙은 위룸에만 있다 (블로그·교재는 오늘 전과 같다)", () => {
  assert.equal(quoteRules("plain").length, 0);
  assert.equal(quoteRules("book").length, 0);
  assert.equal(quoteRules("site").length, 1);
});

// 9. 다른 문서 메모 번호·표 칸 지킴이 --------------------------------------------------------------------------------------

test("복사한 HTML의 메모 표시에 메모 확인값만 붙인다 (메모 글은 싣지 않는다, 문서·저장 표기는 그대로)", () => {
  const { schema } = setup("site");
  const memo = { id: "1", date: "2026-10-28", author: "홍", text: "확인 필요" };
  const doc = schema.nodeFromJSON({ type: "doc", content: [P(T("가", memoMark("1"))), { type: "memoStore", attrs: { memos: [memo] } }] });
  const serializer = memoClipboardSerializer(schema, () => doc);
  const spec = serializer.marks.memo(schema.marks.memo.create({ id: "1" }), true);
  assert.equal(spec[1]["data-memo"], "1");
  assert.equal(spec[1]["data-memo-sig"], memoSignature(memo));
  assert.equal(JSON.stringify(spec).includes("확인 필요"), false);
  const signatures = memoSignaturesInHtml(`<p><span data-memo="1" class="memo-anchor" data-memo-sig="${memoSignature(memo)}">가</span></p>`);
  assert.equal(signatures.get("1"), memoSignature(memo));
  // 내용이 하나라도 다르면 확인값이 다르다
  assert.notEqual(memoSignature({ ...memo, text: "확인 필요!" }), memoSignature(memo));
  // 메모 내용이 없는 번호는 붙이지 않는다
  assert.equal(serializer.marks.memo(schema.marks.memo.create({ id: "9" }), true)[1]["data-memo-sig"], undefined);
  // 마크다운 저장 표기는 그대로
  assert.equal(editorDocToMarkdown(doc.toJSON(), getMarkdownManager({ directives: true })).split("\n")[0], '<span data-memo="1">가</span>');
});

test("다른 문서에서 복사한 같은 번호 메모(내용 다름)는 이 문서의 메모에 붙지 않는다 (표시를 뺀다)", () => {
  const { schema } = setup("site");
  const mine = { id: "1", date: "2026-10-28", text: "이 문서의 메모" };
  const doc = schema.nodeFromJSON({ type: "doc", content: [P(T("원래", memoMark("1"))), { type: "memoStore", attrs: { memos: [mine] } }] });
  const state = EditorState.create({ schema, doc });
  const slice = new Slice(schema.nodeFromJSON({ type: "doc", content: [P(T("복사한 글", memoMark("1")))] }).content, 0, 0);
  const ids = (result) => {
    const out = [];
    result.content.descendants((node) => node.marks.forEach((mark) => mark.type.name === "memo" && out.push(mark.attrs.id)));
    return out;
  };
  // 다른 문서: 확인값이 다르다 → 표시를 뺀다 (전에는 이 문서의 메모 1번을 새 번호로 복사해 붙였다)
  const theirs = { id: "1", date: "2026-10-20", text: "다른 문서의 메모" };
  const storage = { author: "", newId: () => "n1", pendingCopies: [], pastedSignatures: new Map([["1", memoSignature(theirs)]]) };
  assert.deepEqual(ids(remapPastedMemos(slice, state, storage)), []);
  assert.deepEqual(storage.pendingCopies, []);
  assert.equal(storage.pastedSignatures, null);
  // 같은 문서: 확인값이 같다 → 원래 글이 남아 있으므로 새 번호 + 같은 내용 (전과 같다)
  const same = { author: "", newId: () => "n2", pendingCopies: [], pastedSignatures: new Map([["1", memoSignature(mine)]]) };
  assert.deepEqual(ids(remapPastedMemos(slice, state, same)), ["n2"]);
  assert.deepEqual(same.pendingCopies, [{ ...mine, id: "n2" }]);
  // 확인값이 없으면(다른 프로그램·옛 편집기) 전처럼
  const none = { author: "", newId: () => "n3", pendingCopies: [] };
  assert.deepEqual(ids(remapPastedMemos(slice, state, none)), ["n3"]);
});

const cellGuard = CellBlockGuard.config.addProseMirrorPlugins.call({});
const cellDoc = (schema) =>
  schema.nodeFromJSON({
    type: "doc",
    content: [
      {
        type: "table",
        content: [
          { type: "tableRow", content: [{ type: "tableHeader", content: [P(T("머리"))] }] },
          {
            type: "tableRow",
            content: [
              {
                type: "tableCell",
                content: [P(T("가나")), { type: "bulletList", content: [{ type: "listItem", content: [P(T("항목"))] }] }],
              },
            ],
          },
        ],
      },
    ],
  });
const posOf = (doc, text) => {
  let at = null;
  doc.descendants((node, pos) => {
    if (at === null && node.isText && node.text.includes(text)) at = pos + node.text.indexOf(text);
  });
  return at;
};

test("표 칸 지킴이: 한글 조합 중에는 칸을 고치지 않고, 칸에 둘 수 없는 블록만 펴서 커서가 튀지 않는다", () => {
  const { schema } = setup("site");
  const doc = cellDoc(schema);
  const at = posOf(doc, "나") + 1;
  const state = EditorState.create({ schema, doc, selection: TextSelection.create(doc, at), plugins: cellGuard });
  // 조합 중 (ProseMirror가 composition 표시를 단다): 그대로
  const composing = state.applyTransaction(state.tr.insertText("다", at).setMeta("composition", 1));
  assert.equal(composing.transactions.length, 1);
  // 조합이 끝난 뒤 입력: 목록만 줄로 펴고 커서는 "가나다라" 안 그대로
  const after = composing.state.applyTransaction(composing.state.tr.insertText("라", at + 1));
  const next = after.state;
  let cell = null;
  next.doc.descendants((node) => {
    if (node.type.name === "tableCell") cell = node;
    return !cell;
  });
  assert.deepEqual(
    cell.content.content.map((child) => [child.type.name, child.textContent]),
    [
      ["paragraph", "가나다라"],
      ["paragraph", "- 항목"],
    ]
  );
  assert.equal(next.selection.$from.parent.textContent, "가나다라");
  assert.equal(next.selection.$from.parentOffset, 4);
});

// 10. 화면 아래쪽에서 여는 창(메모 입력·메모 창·표 크기)은 자리가 모자라면 위로 ---------------------------------------------

test("chooseSide·placeNear: 아래 자리가 창보다 좁고 위가 더 넓으면 위로, 화면 안으로 당긴다", () => {
  // 화면 800, 아래 상태 줄 30, 서식 도구 줄 아래 끝 56 (실사용 점검: 표 창이 y 762~980로 화면 밖)
  const limits = { limitTop: 60, limitBottom: 800 - 8 - 30 };
  assert.equal(chooseSide({ anchorTop: 300, anchorBottom: 320, height: 150, ...limits }), "below");
  assert.equal(chooseSide({ anchorTop: 736, anchorBottom: 756, height: 150, ...limits }), "above");
  // 위도 좁으면(도구 줄 바로 아래) 더 넓은 쪽
  assert.equal(chooseSide({ anchorTop: 70, anchorBottom: 90, height: 900, ...limits }), "below");
  const height = 218;
  const top = placeNear({ anchorTop: 736, anchorBottom: 756, height, ...limits });
  assert.ok(top + height <= limits.limitBottom, `창 아래 ${top + height}`);
  assert.ok(top >= limits.limitTop);
  assert.equal(top, 736 - 6 - height);
  // 아래에 들어가면 그대로 아래
  assert.equal(placeNear({ anchorTop: 200, anchorBottom: 220, height, ...limits }), 226);
});

test("메모 입력창·메모 창·표 크기 창은 아래 자리를 재서 위·아래를 고른다 (늘 아래로 열지 않는다)", () => {
  const selectionMenu = source("../editor/components/SelectionMenu.jsx");
  assert.match(selectionMenu, /memoDraft !== null\s*\? chooseSide\(\{ anchorTop: start\.top, anchorBottom: end\.bottom, height: MEMO_FORM_HEIGHT/);
  assert.doesNotMatch(selectionMenu, /const below = memoDraft !== null \|\|/);
  const memoPopover = source("../editor/components/MemoPopover.jsx");
  assert.match(memoPopover, /chooseSide\(\{ anchorTop: first\.top, anchorBottom: last\.bottom, height: cardHeight/);
  assert.match(memoPopover, /transform: "translateY\(-100%\)"/);
  const picker = source("../editor/components/TableSizePicker.jsx");
  assert.match(picker, /placeNear\(\{ anchorTop: position\.anchorTop, anchorBottom: position\.anchorBottom, height/);
  const contentEditor = source("../editor/components/ContentEditor.jsx");
  assert.match(contentEditor, /setTablePicker\(\{ anchorTop: coords\.top, anchorBottom: coords\.bottom, left: coords\.left, \.\.\.visibleLimits\(surfaceRef\.current\) \}\)/);
});

// 11. 블록 끌기 도중 편집기가 없어짐 ---------------------------------------------------------------------------------------

const fakeWindow = () => {
  const listeners = new Map();
  return {
    listeners,
    addEventListener: (type, fn) => listeners.set(type, [...(listeners.get(type) || []), fn]),
    removeEventListener: (type, fn) => listeners.set(type, (listeners.get(type) || []).filter((item) => item !== fn)),
    fire: (type, event) => (listeners.get(type) || []).forEach((fn) => fn(event)),
    count: () => [...listeners.values()].reduce((sum, list) => sum + list.length, 0),
  };
};
const fakeEditor = (view) => {
  const handlers = new Map();
  return {
    view,
    isDestroyed: false,
    on: (name, fn) => handlers.set(name, [...(handlers.get(name) || []), fn]),
    off: (name, fn) => handlers.set(name, (handlers.get(name) || []).filter((item) => item !== fn)),
    emit: (name, ...args) => (handlers.get(name) || []).forEach((fn) => fn(...args)),
    handlerCount: (name) => (handlers.get(name) || []).length,
  };
};
const withFakeWindow = async (run) => {
  const saved = { window: globalThis.window, raf: globalThis.requestAnimationFrame, caf: globalThis.cancelAnimationFrame };
  const win = fakeWindow();
  globalThis.window = win;
  globalThis.requestAnimationFrame = () => 0;
  globalThis.cancelAnimationFrame = () => {};
  try {
    await run(win);
  } finally {
    globalThis.window = saved.window;
    globalThis.requestAnimationFrame = saved.raf;
    globalThis.cancelAnimationFrame = saved.caf;
  }
};

test("블록 끌기 도중 편집기가 없어지면 끌기를 그만두고 마우스를 움직여도 오류가 나지 않는다", async () => {
  const { beginBlockDrag } = await import("../editor/components/blockDrag.js");
  await withFakeWindow(async (win) => {
    // 없어진 편집기 DOM을 재면 ProseMirror처럼 오류를 낸다
    const view = {
      isDestroyed: false,
      nodeDOM() {
        throw new TypeError("Cannot read properties of null (reading 'descAt')");
      },
    };
    const editor = fakeEditor(view);
    let ended = 0;
    beginBlockDrag({ editor, surface: {}, pos: 0, event: { clientX: 10, clientY: 10 }, onEnd: () => (ended += 1), onClick: () => {} });
    assert.equal(win.count(), 3);
    assert.equal(editor.handlerCount("destroy"), 1);
    // 편집기가 없어짐 (페이지 이동) → 마우스를 움직이고 떼도 오류 없이 끝난다
    view.isDestroyed = true;
    assert.doesNotThrow(() => win.fire("mousemove", { clientX: 200, clientY: 200, preventDefault() {} }));
    assert.doesNotThrow(() => win.fire("mouseup", { preventDefault() {}, stopPropagation() {} }));
    assert.equal(win.count(), 0);
    assert.equal(editor.handlerCount("destroy"), 0);
    assert.equal(ended, 0);
  });
});

test("편집기의 destroy 이벤트가 오면 끌기 이벤트를 모두 뗀다", async () => {
  const { beginBlockDrag } = await import("../editor/components/blockDrag.js");
  await withFakeWindow(async (win) => {
    const editor = fakeEditor({ isDestroyed: false });
    beginBlockDrag({ editor, surface: {}, pos: 0, event: { clientX: 10, clientY: 10 } });
    assert.equal(win.count(), 3);
    editor.emit("destroy");
    assert.equal(win.count(), 0);
    assert.equal(editor.handlerCount("destroy"), 0);
  });
});

test("표 행·열 끌기도 편집기가 없어지면 문서 이벤트를 떼고 그만둔다", () => {
  const controls = source("../editor/components/TableControls.jsx");
  assert.match(controls, /const gone = \(\) => view\.isDestroyed \|\| editor\.isDestroyed;/);
  assert.match(controls, /useEffect\(\(\) => \(\) => dragStopRef\.current\?\.\(\), \[editor\]\);/);
});
