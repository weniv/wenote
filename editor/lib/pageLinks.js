// 문서 링크 블록: 다른 마크다운 문서로 가는 링크 하나만 있는 문단 (누르면 그 문서를 연다).
// 마크다운에는 평범한 링크 한 줄([회의록](노트/회의록.md))로 남는다.
// 어떤 주소를 문서로 볼지는 쓰는 곳이 정한다 (isPage 옵션, 기본은 이 컴퓨터의 .md 문서. 위룸은 /room/<페이지> 주소).
//
// open(href): 링크를 연다. 문서 링크 블록은 그냥 눌러도, 다른 링크는 Ctrl(Mac은 Cmd)을 누른 채 누르면 연다.
// clickOpen: 다른 링크도 그냥 누르면 연다 (위룸, 11/18 "누르면 바로 링크로, 고치기는 마우스를 올리면"). 마우스가 있는 화면만:
//   손가락으로는 마우스를 올릴 수 없어 누르면 전처럼 커서가 들어가고 링크 말풍선이 뜬다. Shift·Alt를 누른 채 누르면 커서만 옮긴다.
//   @멘션 이름표와 첨부 파일 카드는 열지 않는다 (멘션은 갈 곳이 없고, 카드는 제 단추가 있다).
// lock: 문서 링크 블록의 글자(= 그 문서 이름)를 본문에서 바로 고치지 못하게 한다 (위룸, 10/30 요청 "하위 페이지 이름은 앞의 점으로만").
//   이름은 블록 핸들(⋮⋮) 메뉴의 '이름 바꾸기'로만 바꾼다 (storage.rename, BlockHandle.jsx). 블록째 지우기·옮기기·복제는 된다.
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { selectedRows, setBlockSelection } from "./blockSelection";
import { isRemoteChange } from "./remoteChanges";
import { mentionIdOf } from "./mentions";

/** 마우스로 누른 것인지 (손가락으로 누른 것·마우스가 없는 화면은 아니다) */
const pointerCanHover = (event) => {
  if (event.pointerType && event.pointerType !== "mouse") return false;
  return typeof window === "undefined" || !window.matchMedia || window.matchMedia("(hover: hover)").matches;
};

export const pageLinksKey = new PluginKey("pageLinks");

const DOCUMENT_HREF = /\.(md|markdown|mdown|mkd)(?:[?#].*)?$/i;
const SCHEME = /^[a-z][a-z0-9+.-]*:/i;

/** 이 컴퓨터의 마크다운 문서를 가리키는 주소인지 (상대 경로, 절대 경로, file:) */
export const isPageHref = (href) => {
  const value = typeof href === "string" ? href.trim() : "";
  if (!DOCUMENT_HREF.test(value)) return false;
  return !SCHEME.test(value) || /^file:/i.test(value) || /^[a-z]:[\\/]/i.test(value);
};

/**
 * 문단이 문서 링크 하나뿐이면 그 주소, 아니면 null
 * @param {(href: string) => boolean} [isPage] 문서 주소인지 (기본 isPageHref)
 */
export const pageLinkOf = (node, isPage = isPageHref) => {
  if (node.type.name !== "paragraph" || node.childCount !== 1 || !node.firstChild.isText) return null;
  const link = node.firstChild.marks.find((mark) => mark.type.name === "link");
  return link && isPage(link.attrs.href) ? link.attrs.href : null;
};

// 잠근 글자를 바꾸는 거래에 이 메타를 달면 막지 않는다 (이름 바꾸기·제목 따라가기)
export const PAGE_LINK_TEXT_META = "pageLinks$text";

const decorate = (doc, isPage, lock) => {
  const decorations = [];
  // 잠그면 글자 칸이 아니게 둔다: 커서가 들어가지 않아 한글 조합도 시작되지 않는다 (누르면 문서가 열린다)
  const attrs = lock ? { class: "page-link-block", contenteditable: "false" } : { class: "page-link-block" };
  doc.descendants((node, pos) => {
    if (node.type.name !== "paragraph") return true;
    if (pageLinkOf(node, isPage)) decorations.push(Decoration.node(pos, pos + node.nodeSize, attrs));
    return false;
  });
  return DecorationSet.create(doc, decorations);
};

/** 위치가 든 문서 링크 블록의 시작 위치 (없으면 null) */
const pageLinkAround = ($pos, isPage) => ($pos.parent.type.name === "paragraph" && pageLinkOf($pos.parent, isPage) ? $pos.before() : null);

/**
 * 이 거래가 문서 링크 블록 안의 글자만 바꾸는지 (블록째 지우거나 블록 밖과 함께 바꾸는 것은 아니다).
 * 단계마다 그 단계 앞 문서에서 바뀐 범위가 링크 블록 글자 안(양끝 포함)에 들어가면 막는다.
 */
export const editsLockedText = (tr, isPage = isPageHref) => {
  for (let index = 0; index < tr.steps.length; index += 1) {
    const step = tr.steps[index];
    if (step.from == null || step.to == null) continue;
    const doc = tr.docs[index];
    const $from = doc.resolve(Math.min(step.from, doc.content.size));
    const $to = doc.resolve(Math.min(step.to, doc.content.size));
    if (pageLinkAround($from, isPage) !== null && $from.sameParent($to)) return true;
  }
  return false;
};

/** 블록이 문서 링크 블록이면 그 주소 (아니면 null). 블록 메뉴가 쓴다 */
export const pageLinkHrefOf = (editor, node) => {
  if (!editor?.extensionManager.extensions.some((extension) => extension.name === "pageLinks")) return null;
  const options = editor.extensionManager.extensions.find((extension) => extension.name === "pageLinks").options;
  return node ? pageLinkOf(node, options.isPage || isPageHref) : null;
};

/**
 * 주소가 href인 문서 링크 블록의 글자를 모두 title로 바꾼다 (이름 바꾸기 뒤). 잠금을 지나가고 되돌리기에 넣지 않는다.
 * @returns {number} 바꾼 블록 수
 */
export const setPageLinkText = (editor, href, title) => {
  const text = String(title || "").trim();
  if (!editor || editor.isDestroyed || !href || !text) return 0;
  const { state } = editor;
  const changes = [];
  state.doc.descendants((node, pos) => {
    if (node.type.name !== "paragraph") return true;
    if (node.childCount === 1 && node.firstChild.isText && pageLinkHrefOf(editor, node) === href && node.textContent !== text) {
      changes.push({ from: pos + 1, to: pos + node.nodeSize - 1, marks: node.firstChild.marks });
    }
    return false;
  });
  if (!changes.length) return 0;
  const { tr } = state;
  for (const change of changes.reverse()) tr.replaceWith(change.from, change.to, state.schema.text(text, change.marks));
  tr.setMeta(PAGE_LINK_TEXT_META, true).setMeta("addToHistory", false);
  editor.view.dispatch(tr);
  return changes.length;
};

/**
 * 잠근 링크 블록 둘레의 키.
 * 블록 안(화살표로 들어온 경우): Enter는 아래에 새 줄, Backspace·Delete는 블록을 고른다(한 번 더 누르면 지운다, blockSelection.js).
 * 바로 뒤 줄 맨 앞 Backspace·바로 앞 줄 맨 끝 Delete: 두 줄을 합치면 링크 글자에 글이 붙으므로 링크 블록을 고른다(빈 줄이면 그 줄만 지운다).
 */
const lockedKey = (view, event, lockedAt, isPage) => {
  const { state } = view;
  const at = lockedAt(state);
  if (at !== null) {
    if (event.key === "Enter") {
      const after = at + state.doc.nodeAt(at).nodeSize;
      const tr = state.tr.insert(after, state.schema.nodes.paragraph.create());
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, after + 1)).scrollIntoView());
      return true;
    }
    if (event.key === "Backspace" || event.key === "Delete") {
      view.dispatch(setBlockSelection(state.tr, [at]));
      return true;
    }
    return false;
  }
  const { selection } = state;
  if (!selection.empty || selectedRows(state) || (event.key !== "Backspace" && event.key !== "Delete")) return false;
  const { $from } = selection;
  if (!$from.parent.isTextblock || $from.depth < 1) return false;
  const backward = event.key === "Backspace";
  if (backward ? $from.parentOffset !== 0 : $from.parentOffset !== $from.parent.content.size) return false;
  const container = $from.node($from.depth - 1);
  const index = $from.index($from.depth - 1);
  const neighbor = container.maybeChild(backward ? index - 1 : index + 1);
  if (!neighbor || neighbor.type.name !== "paragraph" || !pageLinkOf(neighbor, isPage)) return false;
  const neighborPos = backward ? $from.before() - neighbor.nodeSize : $from.after();
  if ($from.parent.content.size === 0) {
    const tr = state.tr.delete($from.before(), $from.after());
    view.dispatch(setBlockSelection(tr, [backward ? neighborPos : $from.before()]));
    return true;
  }
  view.dispatch(setBlockSelection(state.tr, [neighborPos]));
  return true;
};

export const PageLinks = Extension.create({
  name: "pageLinks",
  // 잠근 링크 둘레의 Backspace·Delete를 기본 키(줄 합치기)보다 먼저 받는다
  priority: 1000,
  addOptions() {
    return { open: null, isPage: null, lock: false, clickOpen: false };
  },
  addStorage() {
    // rename(href, title): 블록 메뉴 '이름 바꾸기' (쓰는 곳이 넣는다, 없으면 메뉴에 안 나온다)
    return { rename: null };
  },
  addProseMirrorPlugins() {
    const { open, lock, clickOpen } = this.options;
    const isPage = this.options.isPage || isPageHref;
    // 잠근 블록 안에 커서가 있으면(화살표·프로그램이 옮긴 경우) 그 블록 시작 위치
    const lockedAt = (state) => {
      if (!lock || selectedRows(state)) return null;
      const { $from, $to } = state.selection;
      const pos = pageLinkAround($from, isPage);
      return pos !== null && $from.sameParent($to) ? pos : null;
    };
    return [
      new Plugin({
        key: pageLinksKey,
        state: {
          init: (_config, state) => decorate(state.doc, isPage, lock),
          apply: (tr, previous) => (tr.docChanged ? decorate(tr.doc, isPage, lock) : previous),
        },
        // 잠근 글자 안만 바꾸는 내 거래는 버린다 (남의 변경·이름 바꾸기·제목 따라가기는 둔다)
        filterTransaction: (tr) =>
          !lock || !tr.docChanged || isRemoteChange(tr) || Boolean(tr.getMeta(PAGE_LINK_TEXT_META)) || !editsLockedText(tr, isPage),
        props: {
          decorations: (state) => pageLinksKey.getState(state),
          handleTextInput: (view) => lockedAt(view.state) !== null,
          handlePaste: (view) => lockedAt(view.state) !== null,
          handleKeyDown: (view, event) => (lock && !event.isComposing ? lockedKey(view, event, lockedAt, isPage) : false),
          handleClick: (view, _pos, event) => {
            if (!open || event.button !== 0) return false;
            const anchor = event.target?.closest?.("a[href]");
            if (!anchor || !view.dom.contains(anchor)) return false;
            const href = anchor.getAttribute("href");
            const modified = event.ctrlKey || event.metaKey;
            const plainOpen =
              clickOpen &&
              !event.shiftKey &&
              !event.altKey &&
              pointerCanHover(event) &&
              mentionIdOf(href) === null &&
              !anchor.closest(".file-attachment");
            if (!href || (!modified && !plainOpen && !anchor.closest(".page-link-block"))) return false;
            event.preventDefault();
            open(href);
            return true;
          },
        },
      }),
    ];
  },
});
