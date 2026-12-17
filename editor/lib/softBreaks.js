// 문단 안 줄바꿈 문자(마크다운의 "소프트 줄바꿈")를 화면에서 띄어쓰기로 보이게 한다.
//
// 마크다운에서 문단 중간의 줄바꿈 하나는 띄어쓰기와 같다 (GitHub·미리보기·HTML·PDF 모두 이어 붙여 그린다).
// Claude 스킬(SKILL.md)처럼 80자쯤에서 줄을 바꿔 쓴 문서가 편집 화면에서만 그 자리에서 줄이 바뀌어
// 오른쪽 여백이 들쭉날쭉하고, 쪽 윤곽의 쪽 나눔이 PDF와 달랐다 (같은 글이 화면에서 더 많은 줄을 차지했다).
//
// 편집기는 줄바꿈과 공백을 지키려고 글을 white-space: break-spaces로 그린다. 줄바꿈 문자만 감싸
// white-space: normal로 그리면 브라우저가 그 줄바꿈을 띄어쓰기 하나로 그린다. 문서의 글자는 바뀌지 않으므로
// 저장하면 원문의 줄바꿈이 그대로 남는다. 코드 블록 안 줄바꿈은 그대로 둔다. Shift+Enter 줄바꿈(hardBreak)은 따로 그린다.
import { Extension } from "@tiptap/core";
import { DOMParser } from "@tiptap/pm/model";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";

export const SOFT_BREAK_CLASS = "soft-break";

const softBreakKey = new PluginKey("softBreaks");

const isPlainTextblock = (node) => node.isTextblock && !node.type.spec.code;

const decorationsOf = (node, pos) => {
  const decorations = [];
  node.descendants((child, offset) => {
    if (!child.isText) return false;
    for (let index = child.text.indexOf("\n"); index >= 0; index = child.text.indexOf("\n", index + 1)) {
      const from = pos + 1 + offset + index;
      decorations.push(Decoration.inline(from, from + 1, { class: SOFT_BREAK_CLASS }));
    }
    return false;
  });
  return decorations;
};

const decorate = (doc) => {
  const decorations = [];
  doc.descendants((node, pos) => {
    if (!node.isTextblock) return true;
    if (isPlainTextblock(node)) decorations.push(...decorationsOf(node, pos));
    return false;
  });
  return DecorationSet.create(doc, decorations);
};

/** 바뀐 곳에 걸친 글 블록만 다시 찾는다 */
const redecorate = (tr, previous) => {
  let set = previous.map(tr.mapping, tr.doc);
  tr.mapping.maps.forEach((map, index) => {
    const rest = tr.mapping.slice(index + 1);
    map.forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      const from = Math.max(0, rest.map(newStart, -1));
      const to = Math.min(tr.doc.content.size, rest.map(newEnd, 1));
      tr.doc.nodesBetween(from, to, (node, pos) => {
        if (!node.isTextblock) return true;
        set = set.remove(set.find(pos, pos + node.nodeSize));
        if (isPlainTextblock(node)) set = set.add(tr.doc, decorationsOf(node, pos));
        return false;
      });
    });
  });
  return set;
};

/**
 * 입력(한글 조합 포함)한 뒤 ProseMirror가 화면(DOM)의 글을 다시 읽을 때 쓰는 변환기.
 * 기본 변환기는 글 블록 안의 줄바꿈 문자를 Shift+Enter 줄바꿈(hardBreak)으로 바꾼다 (prosemirror-model의
 * linebreakReplacement). 그러면 줄을 바꿔 쓴 문단의 앞쪽에 글자 하나만 쳐도 그 줄바꿈이 줄 끝 공백 두 칸(강제 줄바꿈)으로
 * 저장되어, 미리보기·PDF에서 줄이 끊기고 파일에 줄 끝 공백이 생긴다. 편집기 화면은 글자를 그대로(break-spaces)
 * 그리므로, 글 블록 안을 다시 읽을 때는 줄바꿈 문자도 글자 그대로 읽는다. 붙여넣기(parseSlice)는 바꾸지 않는다.
 */
export const keepNewlinesParser = (schema) => {
  const base = DOMParser.fromSchema(schema);
  const parser = Object.create(base);
  parser.parse = (dom, options = {}) => {
    const top = options.topNode;
    const keep = top?.isTextblock && !top.type.spec.code && options.preserveWhitespace === true;
    return base.parse(dom, keep ? { ...options, preserveWhitespace: "full" } : options);
  };
  return parser;
};

export const softBreaksPlugin = (schema) =>
  new Plugin({
    key: softBreakKey,
    state: {
      init: (_config, state) => decorate(state.doc),
      apply: (tr, value) => (tr.docChanged ? redecorate(tr, value) : value),
    },
    props: {
      decorations: (state) => softBreakKey.getState(state),
      ...(schema ? { domParser: keepNewlinesParser(schema) } : {}),
    },
  });

export const SoftBreaks = Extension.create({
  name: "softBreaks",
  addProseMirrorPlugins() {
    return [softBreaksPlugin(this.editor.schema)];
  },
});
