// 내보내기(HTML·PDF)의 메모 (editor/lib/memos.js)
// - 빼고 내보내기: 문서 끝의 숨은 메모 덩어리를 지운다. 메모를 단 글자(<span data-memo>)는 서식이 없어 글자만 보인다.
// - 함께 내보내기: 메모를 단 글자 뒤에 작은 번호를 달고, 문서 끝에 "메모" 목록을 붙인다 (한글의 메모 인쇄처럼).
// DOM 없이 hast(rehype 트리)만 다룬다.
import { parseMemoStore } from "../../../editor/lib/memos.js";

const STORE_PREFIX = /^\s*wenote:memos\n/;

const text = (value) => ({ type: "text", value });
const element = (tagName, properties, children) => ({ type: "element", tagName, properties, children });
const textOf = (node) => (node.type === "text" ? node.value : (node.children || []).map(textOf).join(""));

/**
 * @param {object} tree remark-rehype + rehype-raw를 거친 hast
 * @param {{ includeMemos?: boolean }} options
 */
export const applyMemos = (tree, { includeMemos = false } = {}) => {
  // 숨은 메모 덩어리를 찾아 읽고 트리에서 뺀다
  let stored = [];
  const removeStore = (node) => {
    if (!node.children) return;
    node.children = node.children.filter((child) => {
      if (child.type === "comment" && STORE_PREFIX.test(child.value)) {
        stored = parseMemoStore(child.value.replace(STORE_PREFIX, "").replace(/\n?\s*$/, "")) || [];
        return false;
      }
      removeStore(child);
      return true;
    });
  };
  removeStore(tree);
  if (!includeMemos) return;

  const byId = new Map(stored.map((memo) => [memo.id, memo]));
  const memoIdOf = (node) => (node.type === "element" && node.tagName === "span" ? node.properties?.dataMemo : null);

  // 1) 본문 순서대로 메모 번호를 매기고, 메모마다 마지막 조각을 찾는다 (굵게 등으로 나뉘어도 번호는 하나)
  const numbers = new Map();
  const notes = [];
  const lastPiece = new Map();
  const collect = (node) => {
    (node.children || []).forEach((child) => {
      const id = memoIdOf(child);
      const memo = id != null && byId.get(String(id));
      if (memo) {
        if (!numbers.has(memo.id)) {
          numbers.set(memo.id, notes.length + 1);
          notes.push({ memo, quote: "" });
        }
        notes[numbers.get(memo.id) - 1].quote += textOf(child);
        lastPiece.set(memo.id, child);
        return;
      }
      collect(child);
    });
  };
  collect(tree);

  // 2) 마지막 조각 바로 뒤에 번호를 단다
  const pieces = new Map([...lastPiece].map(([id, node]) => [node, id]));
  const mark = (node) => {
    if (!node.children) return;
    node.children = node.children.flatMap((child) => {
      const id = pieces.get(child);
      if (id == null) {
        mark(child);
        return [child];
      }
      return [child, element("sup", { className: ["memo-ref"] }, [text(String(numbers.get(id)))])];
    });
  };
  mark(tree);
  if (!notes.length) return;

  tree.children.push(
    element("section", { className: ["memo-notes"] }, [
      element("h2", {}, [text("메모")]),
      element(
        "ol",
        {},
        notes.map(({ memo, quote }) =>
          element("li", {}, [
            element("span", { className: ["memo-quote"] }, [text(`“${quote}”`)]),
            text(" "),
            ...memo.text.split("\n").flatMap((line, index) => (index ? [element("br", {}, []), text(line)] : [text(line)])),
            ...(memo.date ? [element("span", { className: ["memo-date"] }, [text(` (${memo.date})`)])] : []),
            // 답장: 메모 아래에 쓴 사람·때와 함께
            ...(memo.replies?.length
              ? [
                  element(
                    "ul",
                    { className: ["memo-replies"] },
                    memo.replies.map((reply) =>
                      element("li", {}, [
                        ...(reply.author ? [element("strong", {}, [text(reply.author)]), text(" ")] : []),
                        ...reply.text.split("\n").flatMap((line, index) => (index ? [element("br", {}, []), text(line)] : [text(line)])),
                        ...(reply.date ? [element("span", { className: ["memo-date"] }, [text(` (${reply.date})`)])] : []),
                      ])
                    )
                  ),
                ]
              : []),
          ])
        )
      ),
    ])
  );
};

/** 메모를 함께 내보낼 때 쓰는 서식. 흑백 인쇄에 맞게 색을 쓰지 않는다. */
export const MEMO_EXPORT_CSS = `
.memo-ref { margin-left: 0.1em; color: #555; font-size: 0.7em; font-weight: 600; line-height: 0; vertical-align: super; }
.memo-notes { margin-top: 4rem; padding-top: 1.6rem; border-top: 1px solid #c8cbd0; break-inside: avoid; page-break-inside: avoid; }
.memo-notes h2 { margin: 0 0 1.2rem; font-size: 1.8rem; }
.memo-notes ol { margin: 0; padding-left: 2em; }
.memo-notes li { margin-top: 0.6rem; font-size: 1.4rem; line-height: 1.7; }
.memo-quote { color: #555; }
.memo-date { color: #888; font-size: 0.9em; }
.memo-replies { margin: 0.2rem 0 0; padding-left: 1.2em; list-style: "↳ "; }
.memo-replies li { margin-top: 0.2rem; font-size: 1.3rem; }
`.trim();
