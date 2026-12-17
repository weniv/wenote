// 빈 줄에 주소 하나만 붙여 넣으면 위니버시티 콘텐츠 카드로 (위룸, 11/10)
//
// 붙여 넣는 순간은 전처럼 링크가 들어가고, 쓰는 곳(위룸)이 그 주소를 확인해 카드({ kind, id, title })를 주면 그 줄을 카드로 바꾼다.
// 묻는 창·제안 띠는 없다. 바꾸기는 붙여넣기와 다른 되돌리기 단계라 Ctrl+Z 한 번이면 링크로 돌아가고, 다시 바뀌지 않는다.
// 카드로 만들 수 없는 주소(다른 사이트, 없는 콘텐츠)는 링크 그대로 둔다.
//
// 바꾸는 때는 좁게 잡는다:
//   - 빈 문단에 커서만 있고, 붙여 넣은 글이 http(s) 주소 하나뿐일 때 (글 중간·여러 줄·서식 없이 붙이기는 링크 그대로)
//   - 그 자리에 카드 블록을 둘 수 있을 때 (목록 항목 첫 줄·표 칸은 안 된다)
//   - 확인이 끝났을 때 그 줄이 여전히 그 주소뿐일 때 (그 사이 글을 더 썼으면 바꾸지 않는다)
// 확인을 기다리는 동안 그 줄의 자리는 거래마다 옮긴다 (함께 쓰는 문서에서 남의 변경이 들어와도, remoteChanges.js).
import { closeHistory } from "@tiptap/pm/history";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { isContentCard } from "./contentCards";
import { mapThroughChange } from "./remoteChanges";

export const contentCardPasteKey = new PluginKey("contentCardPaste");

const URL_MAX = 2000;
// 카드로 바꾼 바로 뒤의 Enter 한 번은 삼킨다 (붙여 넣고 Enter를 누르는 버릇: 커서는 이미 카드 아래 새 줄에 있다)
const ENTER_GRACE_MS = 1500;
// 한글 조합 중에는 문서를 바꾸지 않고 잠깐 뒤에 다시 본다
const COMPOSING_RETRY_MS = 200;
const COMPOSING_RETRY_MAX = 25;

/** 붙여 넣은 글이 http(s) 주소 하나뿐이면 그 주소, 아니면 null */
export const singleUrlOf = (text) => {
  const value = String(text ?? "").trim();
  if (!value || value.length > URL_MAX || /\s/.test(value) || !/^https?:\/\//i.test(value)) return null;
  try {
    return new URL(value).host ? value : null;
  } catch {
    return null;
  }
};

/** pos에서 시작하는 블록이 그 주소 글자만 든 문단인가 (링크 표시가 붙었든 아니든) */
export const lineIsUrl = (doc, pos, url) => {
  if (pos == null || pos < 0 || pos >= doc.content.size) return false;
  const node = doc.nodeAt(pos);
  if (!node || node.type.name !== "paragraph" || !node.childCount) return false;
  let onlyText = true;
  node.forEach((child) => {
    if (!child.isText) onlyText = false;
  });
  return onlyText && node.textContent === url;
};

// 표 칸은 스키마로는 블록을 받지만, 칸 안 블록은 tableCellGuard.js가 문단으로 편다. 카드(글자 없는 atom)를 넣으면
// 빈 문단이 되어 붙여 넣은 주소까지 사라진다 (11/10 독립 검토). 그래서 칸 안은 링크 그대로 둔다.
const CELL_TYPES = new Set(["tableCell", "tableHeader"]);
const inTableCell = ($pos) => {
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if (CELL_TYPES.has($pos.node(depth).type.name)) return true;
  }
  return false;
};

/** 커서가 있는 빈 문단을 카드로 바꿀 수 있으면 그 문단의 시작 위치, 아니면 null */
export const cardSpotOf = (state) => {
  const type = state.schema.nodes.contentCardBlock;
  const { selection } = state;
  if (!type || !selection.empty) return null;
  const { $from } = selection;
  if ($from.depth < 1 || $from.parent.type.name !== "paragraph" || $from.parent.content.size !== 0) return null;
  if (inTableCell($from)) return null;
  const index = $from.index($from.depth - 1);
  return $from.node($from.depth - 1).canReplaceWith(index, index + 1, type) ? $from.before() : null;
};

const jobOf = (state, id) => contentCardPasteKey.getState(state)?.jobs.find((job) => job.id === id) || null;

// 되돌리기 단계를 나눈다: 혼자 쓰는 문서(prosemirror-history)는 closeHistory, 함께 쓰는 문서(y-undo)는 묶기를 끊는다.
// 편집기는 y-tiptap을 불러오지 않으므로 플러그인 이름("y-undo$")으로 찾는다
const splitUndo = (state, tr) => {
  closeHistory(tr);
  const yUndo = state.plugins.find((plugin) => typeof plugin.key === "string" && plugin.key.startsWith("y-undo$"));
  yUndo?.getState(state)?.undoManager?.stopCapturing?.();
};

/**
 * 그 줄을 카드로 바꾸는 거래 (바꿀 수 없으면 null).
 * 커서가 그 줄에 있었으면 카드 아래 빈 줄로 옮긴다(없으면 만든다). 다른 데 있었으면 그대로 둔다.
 * @returns {{ tr: import("@tiptap/pm/state").Transaction, landed: number|null } | null} landed: 커서를 둔 빈 줄의 시작 위치
 */
export const cardSwapTransaction = (state, pos, url, card) => {
  const type = state.schema.nodes.contentCardBlock;
  if (!type || !card || !isContentCard(card.kind, card.id) || !lineIsUrl(state.doc, pos, url)) return null;
  const $pos = state.doc.resolve(pos);
  if (inTableCell($pos) || !$pos.parent.canReplaceWith($pos.index(), $pos.index() + 1, type)) return null;
  const line = state.doc.nodeAt(pos);
  const { selection } = state;
  const inLine = selection.from >= pos && selection.to <= pos + line.nodeSize;
  const node = type.create({ kind: card.kind, id: String(card.id), title: String(card.title || "") });
  const tr = state.tr.replaceWith(pos, pos + line.nodeSize, node);
  let landed = null;
  if (inLine) {
    const after = pos + node.nodeSize;
    const next = tr.doc.resolve(after).nodeAfter;
    if (!(next && next.type.name === "paragraph" && next.content.size === 0)) tr.insert(after, state.schema.nodes.paragraph.create());
    tr.setSelection(TextSelection.create(tr.doc, after + 1));
    landed = after;
  }
  return { tr, landed };
};

/**
 * @param {object} options
 * @param {(url: string) => Promise<{ kind: string, id: string, title?: string } | null> | null} options.resolve
 *   주소를 카드로 (쓰는 곳이 준다). 없으면(null을 돌려주는 함수가 없으면) 아무것도 하지 않는다. 부를 때마다 지금 값을 읽는다
 */
export const contentCardPaste = ({ resolve }) => {
  let nextId = 1;

  const drop = (view, id) => {
    if (view.isDestroyed || !jobOf(view.state, id)) return;
    view.dispatch(view.state.tr.setMeta(contentCardPasteKey, { remove: id }).setMeta("addToHistory", false));
  };

  const finish = (view, id, card, tries = 0) => {
    if (view.isDestroyed) return;
    const job = jobOf(view.state, id);
    if (!job) return;
    if (view.composing && tries < COMPOSING_RETRY_MAX) {
      setTimeout(() => finish(view, id, card, tries + 1), COMPOSING_RETRY_MS);
      return;
    }
    const swap = view.editable && !view.composing ? cardSwapTransaction(view.state, job.pos, job.url, card) : null;
    if (!swap) {
      drop(view, id);
      return;
    }
    splitUndo(view.state, swap.tr);
    swap.tr.setMeta(contentCardPasteKey, { remove: id, landed: swap.landed == null ? null : { pos: swap.landed, at: Date.now() } });
    view.dispatch(swap.tr.scrollIntoView());
  };

  // 붙여넣기가 끝난 뒤(같은 사건 안에서 끝난다) 그 줄이 주소 하나뿐이면 묻는다
  const ask = (view, id) => {
    if (view.isDestroyed) return;
    const job = jobOf(view.state, id);
    const resolver = resolve();
    if (!job || !resolver || !lineIsUrl(view.state.doc, job.pos, job.url)) {
      drop(view, id);
      return;
    }
    Promise.resolve()
      .then(() => resolver(job.url))
      .then(
        (card) => finish(view, id, card),
        () => drop(view, id)
      );
  };

  return new Plugin({
    key: contentCardPasteKey,
    state: {
      // jobs: 확인을 기다리는 줄 [{ id, pos, url }], landed: 카드로 바꾼 뒤 커서를 둔 빈 줄 { pos, at }
      init: () => ({ jobs: [], landed: null }),
      apply(tr, value) {
        const meta = tr.getMeta(contentCardPasteKey);
        let { jobs, landed } = value;
        if (tr.docChanged) {
          if (jobs.length) jobs = jobs.map((job) => ({ ...job, pos: mapThroughChange(tr, job.pos) })).filter((job) => job.pos != null);
          // 카드로 바꾼 뒤 문서가 또 바뀌면(글을 쳤다) Enter를 삼키지 않는다
          if (landed && !meta?.landed) landed = null;
        }
        if (meta?.add) jobs = [...jobs, meta.add];
        if (meta?.remove != null) jobs = jobs.filter((job) => job.id !== meta.remove);
        if (meta && "landed" in meta) landed = meta.landed;
        return jobs === value.jobs && landed === value.landed ? value : { jobs, landed };
      },
    },
    props: {
      handleDOMEvents: {
        paste(view, event) {
          if (!view.editable || !resolve()) return false;
          const data = event.clipboardData;
          if (!data || data.files?.length) return false;
          // 서식 없이 붙이기(Ctrl+Shift+V)는 글자 그대로 둔다 (Shift+Insert는 보통 붙여넣기: 마지막 키 45)
          if (view.input?.shiftKey && view.input.lastKeyCode !== 45) return false;
          const url = singleUrlOf(data.getData("text/plain"));
          const pos = url ? cardSpotOf(view.state) : null;
          if (pos == null) return false;
          const id = nextId++;
          view.dispatch(view.state.tr.setMeta(contentCardPasteKey, { add: { id, pos, url } }).setMeta("addToHistory", false));
          setTimeout(() => ask(view, id), 0);
          // 붙여넣기 자체는 전처럼 편집기가 한다 (링크가 들어간다)
          return false;
        },
      },
      handleKeyDown(view, event) {
        const landed = contentCardPasteKey.getState(view.state)?.landed;
        if (!landed) return false;
        const clear = () => view.dispatch(view.state.tr.setMeta(contentCardPasteKey, { landed: null }).setMeta("addToHistory", false));
        const { selection } = view.state;
        const here = selection.empty && selection.$from.depth >= 1 && selection.$from.before() === landed.pos && selection.$from.parent.content.size === 0;
        if (event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) {
          // 다른 글쇠를 누르면 거기서 끝 (조합 키·방향키 등은 문서를 바꾸지 않아 apply가 지우지 못한다)
          if (!["Shift", "Control", "Alt", "Meta"].includes(event.key)) clear();
          return false;
        }
        clear();
        return here && Date.now() - landed.at < ENTER_GRACE_MS;
      },
    },
  });
};
