// 코드 블록 글자 색칠 (편집 화면). 미리보기(rehype-prism-plus)와 같은 Prism(refractor)으로 나누고,
// 같은 클래스(token keyword 등)를 달아 미리보기의 색(.wmde-markdown .token.*)을 그대로 받는다.
// 문서는 바꾸지 않고 화면 장식(decoration)만 단다. 바뀌지 않은 코드 블록은 앞서 나눈 결과를 다시 쓴다.
//
// 언어: 처음에는 자주 쓰는 언어(refractor common)와 언어 고르기 목록(codeLanguages.js)의 언어만 싣는다.
// Prism 언어 400개(refractor all)를 모두 싣고 등록하면 편집기를 열 때마다 실행이 약 90ms(느린 기기 0.3초 넘게) 들었다.
// 목록에 없는 언어의 코드 블록이 보이면 그때 나머지 언어를 받아 다시 칠한다 (loadAllLanguages).
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { refractor } from "refractor/lib/common.js";
import jsx from "refractor/lang/jsx.js";
import tsx from "refractor/lang/tsx.js";
import dart from "refractor/lang/dart.js";
import powershell from "refractor/lang/powershell.js";
import docker from "refractor/lang/docker.js";
import mermaid from "refractor/lang/mermaid.js";
import { CODE_LANGUAGES, baseCodeLanguage } from "./codeLanguages";

// 언어 고르기 목록 가운데 common에 없는 것 (목록의 언어·줄임말은 처음부터 칠한다)
[jsx, tsx, dart, powershell, docker, mermaid].forEach((language) => refractor.register(language));

// 이보다 긴 코드는 칠하지 않는다 (치는 동안 느려지지 않게)
const MAX_CODE_LENGTH = 30000;
const highlightKey = new PluginKey("wenoteCodeHighlight");
// 색이 없는 글로 쓰는 이름: 나머지 언어를 받으러 가지 않는다
// chart(그래프 블록)는 설정 줄·CSV라 칠하지 않는다
const PLAIN_LANGUAGES = new Set(["text", "plain", "plaintext", "txt", "output", "none", "nohighlight", "no-highlight", "chart", "graph", "그래프"]);

// 나머지 언어: 받은 뒤 languagesVersion이 오르고, 열린 편집 화면을 다시 칠한다
let allLanguages = null;
let languagesVersion = 0;
const liveViews = new Set();

/** Prism 언어를 모두 받는다 (한 번만). 받으면 열린 편집 화면의 코드 블록을 다시 칠한다 */
export const loadAllLanguages = () => {
  if (!allLanguages) {
    allLanguages = import("refractor/lib/all.js").then(
      () => {
        languagesVersion += 1;
        for (const view of liveViews) {
          if (!view.isDestroyed) view.dispatch(view.state.tr.setMeta(highlightKey, "languages"));
        }
      },
      () => {
        // 받지 못하면 그 언어는 색 없이 둔다 (다음에 다시 시도한다)
        allLanguages = null;
      }
    );
  }
  return allLanguages;
};

/** 코드 블록 언어 이름을 Prism이 아는 이름으로 (js·py 같은 줄임도, 교재 실행 블록 python-exec의 -exec도 안다). 모르면 null */
export const prismLanguage = (language) => {
  const name = baseCodeLanguage(language);
  if (!name) return null;
  if (refractor.registered(name)) return name;
  // 언어 고르기 목록의 줄임말(node, golang, c++ 등)은 그 언어로
  const known = CODE_LANGUAGES.find((item) => item.aliases?.includes(name));
  return known && refractor.registered(known.id) ? known.id : null;
};

/**
 * 코드를 칠할 조각들: [{ from, to, className }] (코드 안 글자 위치)
 * @param {string} code
 * @param {string} language
 */
export const highlightRanges = (code, language) => {
  const name = prismLanguage(language);
  if (!name || !code || code.length > MAX_CODE_LENGTH) return [];
  let tree;
  try {
    tree = refractor.highlight(code, name);
  } catch {
    return [];
  }
  const ranges = [];
  let offset = 0;
  const walk = (nodes, classes) => {
    for (const node of nodes) {
      if (node.type === "text") {
        const length = node.value.length;
        if (classes.length && length) ranges.push({ from: offset, to: offset + length, className: classes.join(" ") });
        offset += length;
      } else if (node.children) {
        const own = node.properties?.className || [];
        walk(node.children, own.length ? [...classes, ...own.filter((name) => !classes.includes(name))] : classes);
      }
    }
  };
  walk(tree.children, []);
  return ranges;
};

// 코드 블록 노드 → 칠할 조각 (노드는 바뀌지 않으면 같은 객체라 그대로 다시 쓴다. 언어를 더 받으면 다시 나눈다)
const cache = new WeakMap();
const rangesOf = (node) => {
  let entry = cache.get(node);
  if (!entry || entry.version !== languagesVersion) {
    const language = baseCodeLanguage(node.attrs.language);
    if (language && !PLAIN_LANGUAGES.has(language) && !prismLanguage(language)) loadAllLanguages();
    entry = { version: languagesVersion, ranges: highlightRanges(node.textContent, node.attrs.language) };
    cache.set(node, entry);
  }
  return entry.ranges;
};

const decorationsOf = (node, pos) =>
  rangesOf(node).map((range) => Decoration.inline(pos + 1 + range.from, pos + 1 + range.to, { class: range.className }));

const decorate = (doc) => {
  const decorations = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== "codeBlock") return true;
    decorations.push(...decorationsOf(node, pos));
    return false;
  });
  return DecorationSet.create(doc, decorations);
};

/** 바뀐 곳에 걸친 코드 블록만 다시 칠한다 (코드 블록이 많은 원고에서도 칠 때마다 전체를 다시 나누지 않게) */
const redecorate = (tr, previous) => {
  let set = previous.map(tr.mapping, tr.doc);
  const { maps } = tr.mapping;
  maps.forEach((map, index) => {
    const rest = tr.mapping.slice(index + 1);
    map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      const from = Math.max(0, rest.map(newStart, -1));
      const to = Math.min(tr.doc.content.size, rest.map(newEnd, 1));
      tr.doc.nodesBetween(from, to, (node, pos) => {
        if (node.type.name === "codeBlock") {
          set = set.remove(set.find(pos, pos + node.nodeSize)).add(tr.doc, decorationsOf(node, pos));
          return false;
        }
        // 코드 블록이 문단·제목으로 바뀌었으면 옛 색을 지운다
        if (node.isTextblock) {
          set = set.remove(set.find(pos, pos + node.nodeSize));
          return false;
        }
        return true;
      });
    });
  });
  return set;
};

/**
 * 미리보기(rehype)용: 코드 블록 언어 줄임말(node, golang, c++ 등)을 Prism이 아는 이름으로 바꾼다.
 * 미리보기 라이브러리는 이 플러그인 다음에 Prism으로 칠하므로, 편집 화면과 같은 언어를 칠하게 된다.
 */
export const rehypeCodeLanguageAliases = () => (tree) => {
  const visit = (node) => {
    if (node.type === "element" && node.tagName === "code" && Array.isArray(node.properties?.className)) {
      node.properties.className = node.properties.className.map((name) => {
        if (typeof name !== "string" || !name.startsWith("language-")) return name;
        const language = name.slice("language-".length);
        const known = prismLanguage(language);
        return known && known !== language.toLowerCase() ? `language-${known}` : name;
      });
    }
    (node.children || []).forEach(visit);
  };
  visit(tree);
};

/** 코드 블록을 칠하는 ProseMirror 플러그인 */
export const codeHighlightPlugin = () =>
  new Plugin({
    key: highlightKey,
    state: {
      init: (_config, state) => decorate(state.doc),
      // 나머지 언어를 받았으면 처음부터 다시 칠한다
      apply: (tr, value) => (tr.getMeta(highlightKey) === "languages" ? decorate(tr.doc) : tr.docChanged ? redecorate(tr, value) : value),
    },
    props: {
      decorations: (state) => highlightKey.getState(state),
    },
    view: (view) => {
      liveViews.add(view);
      return { destroy: () => liveViews.delete(view) };
    },
  });

export const CodeHighlight = Extension.create({
  name: "codeHighlight",
  addProseMirrorPlugins: () => [codeHighlightPlugin()],
});
