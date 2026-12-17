import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { IMAGE_NODE_TYPES, normalizeFloatAttrs } from "./floatingImages";
import { FILE_LINK_PREFIX } from "./fileLinks";
import { fileSizeTitle } from "./fileSize";

// 올리는 중인 자리 (그림·파일을 넣을 자리). 편집기 확장 UploadTargets가 자리를 들고 다니며 '그림 올리는 중…' 상자를 보인다.
//
// 함께 쓰는 문서에서는 다른 사람이 같은 목록·표를 고치면 y-tiptap이 그 맨 위 블록을 통째로 바꿔 끼우므로, 거래의 위치 대응
// (mapping)만으로는 자리가 블록 끝으로 밀려 그림이 목록 전체 아래로 들어갔다. 쓰는 곳이 위치 도우미(collabPositions 확장의
// storage: toRelative·toAbsolute)를 주면, 시작할 때 Yjs 상대 위치(그 글자를 가리킨다)를 두고 다른 사람의 변경 뒤에는 그것으로 자리를 찾는다.
export const uploadTargetsKey = new PluginKey("wenoteUploadTargets");

/**
 * 함께 쓰는 문서의 위치 도우미. 쓰는 곳(위룸 collab.js)이 이름이 collabPositions인 확장의 storage로 준다.
 *   toRelative(state, pos) → 상대 위치(그 글자·블록을 가리킨다) | null
 *   toAbsolute(state, relative) → 지금 문서의 위치 | null
 * @returns {{ toRelative: Function, toAbsolute: Function } | null}
 */
export const collabPositionsOf = (editor) => {
  const positions = editor?.storage?.collabPositions;
  return typeof positions?.toRelative === "function" && typeof positions?.toAbsolute === "function" ? positions : null;
};

// 다른 사람의 변경 (y-tiptap이 넣는 거래, 메타 키 "y-sync$")
const isRemoteChange = (tr) => Object.keys(tr.meta || {}).some((key) => /^y-sync\$/.test(key) && tr.getMeta(key)?.isChangeOrigin);

const safely = (run) => {
  try {
    return run();
  } catch {
    return null;
  }
};

// 올리는 중 상자 (문서에는 들어가지 않는 화면 장식)
const placeholderDOM = (label, block) => () => {
  const box = document.createElement("span");
  box.className = "wenote-upload-placeholder";
  box.contentEditable = "false";
  box.setAttribute("role", "status");
  box.textContent = label;
  Object.assign(box.style, {
    display: block ? "block" : "inline-block",
    width: block ? "fit-content" : undefined,
    margin: block ? "6px 0" : "0 2px",
    padding: "2px 10px",
    border: "1px dashed currentColor",
    borderRadius: "6px",
    fontSize: "0.85em",
    lineHeight: "1.6",
    opacity: "0.6",
    userSelect: "none",
    pointerEvents: "none",
  });
  return box;
};

/** 올리는 중인 자리를 들고 다니는 편집기 확장 (ContentEditor가 넣는다) */
export const UploadTargets = Extension.create({
  name: "uploadTargets",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: uploadTargetsKey,
        state: {
          init: () => new Map(),
          apply: (tr, targets, _oldState, newState) => {
            const meta = tr.getMeta(uploadTargetsKey);
            if (!tr.docChanged && !meta) return targets;
            const next = new Map();
            const size = newState.doc.content.size;
            const remote = tr.docChanged && isRemoteChange(tr);
            targets.forEach((target, id) => {
              if (!tr.docChanged) {
                next.set(id, target);
                return;
              }
              let from = tr.mapping.map(target.from, 1);
              let to = Math.max(from, tr.mapping.map(target.to, -1));
              // 다른 사람의 변경: 상대 위치로 찾는다 (찾지 못하면 위치 대응 그대로)
              const found = remote && target.positions && target.relative ? safely(() => target.positions.toAbsolute(newState, target.relative)) : null;
              if (Number.isInteger(found) && found >= 0 && found <= size) from = to = found;
              next.set(id, { ...target, from: Math.min(from, size), to: Math.min(to, size), stale: target.stale || !remote });
            });
            if (meta?.add) next.set(meta.add.id, meta.add);
            if (meta?.set && next.has(meta.set.id)) next.set(meta.set.id, { ...next.get(meta.set.id), ...meta.set, stale: true });
            if (meta?.remove) next.delete(meta.remove);
            return next;
          },
        },
        // 내 편집 뒤에는 상대 위치를 새로 둔다 (협업 확장이 Yjs 문서를 고친 뒤. 협업 확장이 먼저 돈다)
        view: () => ({
          update: (view) => {
            uploadTargetsKey.getState(view.state)?.forEach((target) => {
              if (!target.stale || !target.positions) return;
              target.relative = safely(() => target.positions.toRelative(view.state, target.from)) || target.relative;
              target.stale = false;
            });
          },
        }),
        props: {
          decorations: (state) => {
            const targets = uploadTargetsKey.getState(state);
            if (!targets?.size) return null;
            const decorations = [];
            targets.forEach((target, id) => {
              const pos = Math.min(target.from, state.doc.content.size);
              const block = !state.doc.resolve(pos).parent.inlineContent;
              decorations.push(Decoration.widget(pos, placeholderDOM(target.label, block), { key: `upload-${id}-${block ? "b" : "i"}`, side: -1, ignoreSelection: true }));
            });
            return DecorationSet.create(state.doc, decorations);
          },
        },
      }),
    ];
  },
});

let lastTargetId = 0;

// 업로드를 기다리는 동안의 편집을 따라가되, 사용자가 옮긴 커서는 따라가지 않는다.
// float: "front" | "behind"이면 떠 있는 그림(도장·서명, floatingImages.js)으로 넣는다.
// UploadTargets 확장이 없는 편집기(시험 등)는 거래의 위치 대응만 따라간다.
export const createEditorImageTarget = (editor, position, { float = null, asFile = false } = {}) => {
  let from = position ?? editor.state.selection.from;
  let to = position ?? editor.state.selection.to;
  const tracked = uploadTargetsKey.getState?.(editor.state) instanceof Map;
  const id = (lastTargetId += 1);
  const place = () => {
    const target = tracked && uploadTargetsKey.getState(editor.state)?.get(id);
    return target ? { from: target.from, to: target.to } : { from, to };
  };
  const map = ({ transaction }) => {
    from = transaction.mapping.map(from, 1);
    to = Math.max(from, transaction.mapping.map(to, -1));
  };
  if (tracked) {
    const positions = collabPositionsOf(editor);
    const relative = positions ? safely(() => positions.toRelative(editor.state, from)) : null;
    const label = asFile ? "파일 올리는 중…" : "그림 올리는 중…";
    editor.view.dispatch(editor.state.tr.setMeta(uploadTargetsKey, { add: { id, from, to, label, positions, relative, stale: false } }));
  } else {
    editor.on("transaction", map);
  }
  return {
    insert({ url, name, size }) {
      const { tr, schema } = editor.state;
      ({ from, to } = place());
      // asFile: 그림이 아닌 첨부 파일은 "📎 이름" 링크 한 줄로 넣는다 (SVG는 그림으로 보인다)
      const isSvg = /\.svg$/i.test(name);
      const node = asFile && !isSvg
        ? schema.nodes.paragraph.create(null, schema.text(`${FILE_LINK_PREFIX}${name}`, [schema.marks.link.create({ href: url, title: fileSizeTitle(size) })]))
        : float
          ? schema.nodes.floatingImage.create(normalizeFloatAttrs({ src: url, alt: name.replace(/\.[^.]+$/, ""), layer: float }))
          : schema.nodes.image.create({ src: url, alt: name });
      tr.replaceRangeWith(from, to, node);
      const end = tr.mapping.map(to, 1);
      if (tracked) tr.setMeta(uploadTargetsKey, { set: { id, from: end, to: end } });
      editor.view.dispatch(tr);
      from = to = end;
    },
    dispose: () => {
      if (!tracked) {
        editor.off("transaction", map);
        return;
      }
      if (!editor.isDestroyed && uploadTargetsKey.getState(editor.state)?.has(id)) {
        editor.view.dispatch(editor.state.tr.setMeta(uploadTargetsKey, { remove: id }));
      }
    },
  };
};

/**
 * 열어 둔 그림(속성 창·크기 손잡이)의 위치를 편집 뒤에도 따라간다. 거래의 위치 대응으로 옮긴 자리에 같은 주소의 그림이 없으면
 * (다른 사람의 변경이 그 블록을 통째로 바꿈) 같은 주소의 그림 중 가장 가까운 것을 찾는다. 그림이 지워졌으면 null.
 * @param {import("@tiptap/pm/model").Node} doc 바뀐 문서
 * @param {{ map: Function }} mapping 거래의 위치 대응
 * @param {number} pos 그림의 이전 위치
 * @param {string} src 그림 주소
 * @param {Set<string>} [types] 그림 노드 이름 (기본 floatingImages.js IMAGE_NODE_TYPES)
 * @returns {number|null}
 */
export const followImagePos = (doc, mapping, pos, src, types = IMAGE_NODE_TYPES) => {
  const mapped = Math.min(mapping.map(pos, 1), doc.content.size);
  const isImage = (node) => Boolean(node && types.has(node.type.name) && node.attrs.src === src);
  if (isImage(doc.nodeAt(mapped))) return mapped;
  let best = null;
  doc.descendants((node, at) => {
    if (isImage(node) && (best === null || Math.abs(at - mapped) < Math.abs(best - mapped))) best = at;
    return true;
  });
  return best;
};

// textarea에는 ProseMirror 트랜잭션이 없으므로, 바뀐 문자열 구간으로 삽입 위치를 옮긴다.
export const mapMarkdownUploadRange = (range, before, after) => {
  if (before === after) return;
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start += 1;
  let oldEnd = before.length;
  let newEnd = after.length;
  while (oldEnd > start && newEnd > start && before[oldEnd - 1] === after[newEnd - 1]) {
    oldEnd -= 1;
    newEnd -= 1;
  }
  const map = (pos, assoc) => {
    if (pos < start) return pos;
    if (pos > oldEnd) return pos + newEnd - oldEnd;
    if (start === oldEnd) return assoc < 0 ? start : newEnd;
    if (pos === start) return start;
    if (pos === oldEnd) return newEnd;
    return assoc < 0 ? start : newEnd;
  };
  range.from = map(range.from, 1);
  range.to = Math.max(range.from, map(range.to, -1));
};
