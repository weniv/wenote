// 메모 (고른 글자에 다는 의견)
//
// 저장 표기 (다른 곳에서는 글자만 보이고 메모는 보이지 않는다)
//   메모를 단 글자: <span data-memo="1">이 문장</span>
//   메모 내용: 문서 맨 끝의 숨은 메모 한 덩어리. 한 줄에 메모 하나(JSON).
//     <!-- wenote:memos
//     {"id":"1","date":"2026-10-06","author":"홍길동","text":"근거 자료를 덧붙이면 좋겠어요"}
//     -->
//   author(쓴 사람)는 한글처럼 메모 옆에 보인다. 앱 설정의 사용자 이름(없으면 컴퓨터 사용자 이름)을 쓴다. 옛 메모에는 없다.
//   edited·editedBy(고친 시각 "YYYY-MM-DD HH:MM"·고친 사람)는 메모를 고친 때만 붙는다. 옛 메모·고치지 않은 메모에는 없다.
//   replies(답장, 2026-11-16)는 답장이 있을 때만 붙는다: [{"id":"r…","date":"YYYY-MM-DD HH:MM","author":"…","text":"…"}].
//     답장도 고치면 edited가 붙는다. 답장이 없는 메모의 줄은 전과 한 글자도 같다.
//   authorId·pin(2026-11-19, 위룸)은 화면에 보이지 않는 쓴 사람 표시다. 메모와 답장 모두에 붙을 수 있고, 없으면 줄은 전과 같다.
//     authorId: 위룸 회원 번호(멘션 #mention-번호와 같은 번호). 닉네임을 바꿔도 자기 메모를 고칠 수 있게 이름 대신 이것으로 가린다.
//     pin: 방문자가 정한 비밀번호 4자리를 늘린 값("p1.<소금>.<값>", makeMemoPin). 방문자는 이 번호를 넣어야 자기 메모를 고치고 지운다.
// HTML 주석으로 글자를 감싸면 문단 맨 앞에서 줄 전체가 HTML 덩어리로 읽히므로, 글자는 <span>으로 감싼다.
import { Mark, Node, mergeAttributes } from "@tiptap/core";
import { DOMSerializer, Fragment, Slice } from "@tiptap/pm/model";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { lineStartIndex } from "./blockStart";

const MEMO_OPEN = /^<span data-memo="([A-Za-z0-9_-]+)">/;
const STORE = /^<!-- wenote:memos\n([\s\S]*?)\n?-->[ \t]*(?:\n|$)/;

/**
 * src 맨 앞의 <span …>…</span>을 안쪽 <span>까지 짝을 맞춰 자른다 (메모 안에 글자 서식 <span>이 들어갈 수 있다)
 * @returns {{ raw: string, open: string, inner: string } | null}
 */
export const matchSpan = (src) => {
  const open = /^<span\b[^<>]*>/.exec(src);
  if (!open) return null;
  const tags = /<span\b[^<>]*>|<\/span>/g;
  tags.lastIndex = open[0].length;
  let depth = 1;
  let match;
  while ((match = tags.exec(src))) {
    depth += match[0] === "</span>" ? -1 : 1;
    if (depth === 0) {
      return { raw: src.slice(0, tags.lastIndex), open: open[0], inner: src.slice(open[0].length, match.index) };
    }
  }
  return null;
};

/** 마크다운 원문의 HTML 조각이 메모 표기인지 (markdownBlocks.js가 원문 블록으로 둘지 정할 때 쓴다) */
/**
 * 메모·답장을 지금 회원(me = { id, name }, 편집기의 memoAuthorId·memoAuthor)이 썼는가.
 * 회원 번호(authorId)가 있으면 번호로만 가린다(닉네임을 바꿔도 내 것). 번호가 없는 옛 메모는 쓴 사람 이름으로 가린다
 * (위룸 닉네임은 회원끼리 겹치지 않는다). 방문자 메모(pin)·쓴 사람이 없는 메모는 어느 회원의 것도 아니다.
 * 메모 카드가 '고치기'를 쓴 사람에게만 보일 때 쓴다 (MemoPopover ownOnly, 2026-11-19 요청: 남의 댓글은 고치지 못하게, 지우기는 모두).
 */
export const isOwnMemo = (item, me) => {
  if (!item || item.pin) return false;
  const id = String(me?.id ?? "").trim();
  if (item.authorId) return Boolean(id) && String(item.authorId) === id;
  const author = String(item.author || "").trim();
  return Boolean(author) && author === String(me?.name || "").trim();
};

// 방문자 비밀번호 (2026-11-19 요청: "방문자 댓글은 비밀번호 4자리 붙여서 작성"). 숫자 4자리만 받는다
export const isMemoPinCode = (code) => /^[0-9]{4}$/.test(String(code || ""));
const PIN_VERSION = "p1";
const PIN_ROUNDS = 100000;
const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromBase64url = (text) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (char) => char.charCodeAt(0));
const derivePin = async (code, salt) => {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(code), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: PIN_ROUNDS }, key, 256));
};
/**
 * 비밀번호 4자리를 메모에 둘 값으로 늘린다 (메모마다 다른 소금, PBKDF2 10만 번).
 * 문서를 받은 사람은 이 값을 볼 수 있고 4자리는 경우가 1만 가지뿐이라, 마음먹고 풀면 풀린다. 남의 메모를 무심코 고치지 못하게 하는 정도다.
 */
export const makeMemoPin = async (code) => {
  if (!isMemoPinCode(code)) throw new Error("비밀번호는 숫자 4자리여야 합니다");
  const salt = crypto.getRandomValues(new Uint8Array(12));
  return `${PIN_VERSION}.${base64url(salt)}.${base64url(await derivePin(code, salt))}`;
};
/** 넣은 비밀번호가 메모의 pin과 맞는가 */
export const checkMemoPin = async (pin, code) => {
  const [version, salt, value] = String(pin || "").split(".");
  if (version !== PIN_VERSION || !salt || !value || !isMemoPinCode(code)) return false;
  try {
    return base64url(await derivePin(code, fromBase64url(salt))) === value;
  } catch {
    return false;
  }
};

// 메모·답장 줄의 숨은 쓴 사람 표시 (있을 때만)
const ownerJson = ({ authorId, pin }) => ({
  ...(authorId ? { authorId: String(authorId) } : {}),
  ...(pin ? { pin: String(pin) } : {}),
});
const ownerOf = (item) => ({
  ...(typeof item.authorId === "string" && item.authorId ? { authorId: item.authorId } : {}),
  ...(typeof item.pin === "string" && item.pin ? { pin: item.pin } : {}),
});

export const isMemoHtml = (html) => MEMO_OPEN.test(html) && /^<span data-memo="[A-Za-z0-9_-]+">$/.test(html);
export const isMemoStoreHtml = (html) => /^<!-- wenote:memos\n/.test(html);

const replyJson = ({ id, date, author, text, edited, authorId, pin }) => ({
  id: String(id),
  date: date || "",
  ...(author ? { author: String(author) } : {}),
  text: text || "",
  ...(edited ? { edited: String(edited) } : {}),
  ...ownerJson({ authorId, pin }),
});

// 주석 안에 -->가 생기지 않게 >를 JSON 이스케이프로 쓴다
const memoLine = ({ id, date, author, text, edited, editedBy, replies, authorId, pin }) =>
  JSON.stringify({
    id: String(id),
    date: date || "",
    ...(author ? { author: String(author) } : {}),
    text: text || "",
    ...(edited ? { edited: String(edited) } : {}),
    ...(editedBy ? { editedBy: String(editedBy) } : {}),
    ...ownerJson({ authorId, pin }),
    ...(Array.isArray(replies) && replies.length ? { replies: replies.map(replyJson) } : {}),
  }).replace(/>/g, "\\u003e");

export const formatMemoStore = (memos) => `<!-- wenote:memos\n${memos.map(memoLine).join("\n")}\n-->`;

/** 답장 목록을 읽는다. 하나라도 모양이 다르면 null */
const parseReplies = (value) => {
  if (!Array.isArray(value)) return null;
  const replies = [];
  for (const reply of value) {
    if (!reply || typeof reply.id !== "string" || typeof reply.text !== "string") return null;
    replies.push({
      id: reply.id,
      date: typeof reply.date === "string" ? reply.date : "",
      ...(typeof reply.author === "string" && reply.author ? { author: reply.author } : {}),
      text: reply.text,
      ...(typeof reply.edited === "string" && reply.edited ? { edited: reply.edited } : {}),
      ...ownerOf(reply),
    });
  }
  return replies;
};

/** 숨은 메모 덩어리를 읽는다. 한 줄이라도 읽을 수 없으면 null (원문 블록으로 둔다) */
export const parseMemoStore = (body) => {
  const memos = [];
  for (const line of body.split("\n")) {
    if (!line.trim()) continue;
    try {
      const memo = JSON.parse(line);
      if (!memo || typeof memo.id !== "string" || typeof memo.text !== "string") return null;
      const replies = memo.replies === undefined ? [] : parseReplies(memo.replies);
      if (!replies) return null;
      memos.push({
        id: memo.id,
        date: typeof memo.date === "string" ? memo.date : "",
        ...(typeof memo.author === "string" && memo.author ? { author: memo.author } : {}),
        text: memo.text,
        ...(typeof memo.edited === "string" && memo.edited ? { edited: memo.edited } : {}),
        ...(typeof memo.editedBy === "string" && memo.editedBy ? { editedBy: memo.editedBy } : {}),
        ...ownerOf(memo),
        ...(replies.length ? { replies } : {}),
      });
    } catch {
      return null;
    }
  }
  return memos;
};

const pad = (value) => String(value).padStart(2, "0");
const today = () => {
  const now = new Date();
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
};
// 고친 시각 (분까지)
const nowMinute = () => {
  const now = new Date();
  return `${today()} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
};
// 답장 번호: 여러 사람이 동시에 답장해도 겹치지 않게 시각과 무작위 글자로 만든다 ([A-Za-z0-9])
const newReplyId = (used) => {
  let id;
  do id = `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  while (used.has(id));
  return id;
};

// 맨 위 블록마다 그 안(자기 포함)의 숨은 메모 덩어리를 블록 시작 기준 자리와 함께 기억한다 (2026-11-11).
// 메모 지킴이(아래 appendTransaction)가 글자마다 덩어리를 서너 번 찾으며 문서 전체를 훑었다(3,000블록 약 0.8ms, 메모 없는
// 문서도). 노드는 바뀌지 않으므로 같은 블록이면 같은 답이라, 글자를 칠 때는 바뀐 블록 하나만 새로 훑는다.
const memoStoreCache = new WeakMap();
const memoStoresIn = (block) => {
  let found = memoStoreCache.get(block);
  if (found) return found;
  found = [];
  if (block.type.name === "memoStore") found.push({ node: block, pos: 0 });
  // 덩어리는 블록이라 글 블록(문단·제목) 안에는 없다
  else if (!block.isTextblock && !block.isLeaf) {
    block.descendants((node, pos) => {
      if (node.type.name === "memoStore") found.push({ node, pos: pos + 1 });
      return node.isBlock && !node.isTextblock;
    });
  }
  memoStoreCache.set(block, found);
  return found;
};

/** 문서의 (첫) 숨은 메모 덩어리 { node, pos } */
export const findMemoStore = (doc) => {
  let found = null;
  doc.forEach((block, offset) => {
    if (found) return;
    const first = memoStoresIn(block)[0];
    if (first) found = { node: first.node, pos: offset + first.pos };
  });
  return found;
};

/** 문서의 숨은 메모 덩어리 모두 { node, pos } (문서 순서). 보통 하나다 */
export const findMemoStores = (doc) => {
  const found = [];
  doc.forEach((block, offset) => {
    for (const item of memoStoresIn(block)) found.push({ node: item.node, pos: offset + item.pos });
  });
  return found;
};

/**
 * 여러 덩어리의 메모를 하나로 (번호 기준). 같은 번호가 둘이면 내용이 있는 것, 둘 다 있으면 나중에 고친 것
 * (고친 시각 → 쓴 날 순서, 같으면 앞 덩어리). 함께 쓰기에서 덩어리가 둘 생겼을 때 내용을 잃지 않게 한다.
 */
export const mergeMemoLists = (lists) => {
  const byId = new Map();
  // 답장은 덩어리마다 다를 수 있으니 번호별로 모은다 (같은 답장이면 나중에 고친 것)
  const repliesById = new Map();
  const stamp = (memo) => memo.edited || memo.date || "";
  for (const memo of lists.flat()) {
    const kept = byId.get(memo.id);
    if (!kept || (!kept.text && memo.text) || (Boolean(memo.text) === Boolean(kept.text) && stamp(memo) > stamp(kept))) byId.set(memo.id, memo);
    if (!memo.replies?.length) continue;
    const replies = repliesById.get(memo.id) || new Map();
    for (const reply of memo.replies) {
      const was = replies.get(reply.id);
      if (!was || stamp(reply) > stamp(was)) replies.set(reply.id, reply);
    }
    repliesById.set(memo.id, replies);
  }
  return [...byId.values()].map((memo) => {
    const replies = repliesById.get(memo.id);
    if (!replies) return memo;
    // 순서는 앞 덩어리의 순서, 뒤 덩어리에만 있는 답장은 그 뒤에 (같은 분에 단 답장이 섞이지 않게 다시 정렬하지 않는다)
    const merged = [...replies.values()];
    // 덩어리가 하나면(보통) 그대로 돌려준다
    const same = memo.replies?.length === merged.length && merged.every((reply, index) => reply === memo.replies[index]);
    return same ? memo : { ...memo, replies: merged };
  });
};

/** 문서의 모든 덩어리를 합친 메모 { 번호 → 메모 } */
const storedMemos = (doc) => new Map(mergeMemoLists(findMemoStores(doc).map((store) => store.node.attrs.memos || [])).map((memo) => [memo.id, memo]));

/** 본문에 남은 메모 표시의 번호들 */
export const memoIdsIn = (doc) => {
  const ids = new Set();
  doc.descendants((node) => {
    node.marks.forEach((mark) => mark.type.name === "memo" && ids.add(mark.attrs.id));
    return true;
  });
  return ids;
};

// 새 메모 번호: 쓰는 곳이 준 newId(겹치지 않는 번호), 없으면 1부터 비어 있는 번호
const pickMemoId = (storage, used) => {
  let id = storage?.newId?.(used);
  if (!id || used.has(id) || !/^[A-Za-z0-9_-]+$/.test(id)) {
    let next = 1;
    while (used.has(String(next))) next += 1;
    id = String(next);
  }
  return id;
};

// 거래 표시: removeMemo가 숨은 메모 덩어리를 지움 (지킴이가 되살리지 않는다)
const REMOVE_META = "wenoteMemoRemove";
// 다른 사람의 변경(y-tiptap이 넣는 거래, 메타 키 "y-sync$"). 그 사람 편집기가 지키므로 여기서는 손대지 않는다.
const isRemoteChange = (tr) => Object.keys(tr.meta || {}).some((key) => /^y-sync\$/.test(key) && tr.getMeta(key)?.isChangeOrigin);
// 문서 전체를 바꾸는 거래 (불러오기·다른 원고). 지킴이가 손대지 않는다
const replacesWholeDoc = (tr) => tr.steps.some((step, index) => step.from === 0 && step.to > 0 && step.to === tr.docs[index].content.size);
const memoGuardKey = new PluginKey("wenoteMemoGuard");
const memoClipboardKey = new PluginKey("wenoteMemoClipboard");

// 복사한 HTML의 메모 표시에 붙이는 메모 확인값 (memoClipboardSerializer). 메모 글은 싣지 않는다 (메일 등 밖으로 붙여도 새지 않게).
// 문서·저장 표기에는 없다.
const SIGNATURE_ATTR = "data-memo-sig";

/** 메모 확인값: 번호·쓴 날·쓴 사람·글로 만든 짧은 값 (같은 메모인지 견주기만 한다) */
export const memoSignature = (memo) => {
  let hash = 2166136261;
  for (const char of [memo.id, memo.date || "", memo.author || "", memo.text || ""].join("\u0000")) {
    hash ^= char.codePointAt(0);
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash.toString(36);
};

/**
 * 붙여 넣는 HTML에서 메모 표시에 붙어 온 확인값을 읽는다 { 번호 → 확인값 }.
 * @param {string} html
 */
export const memoSignaturesInHtml = (html) => {
  const signatures = new Map();
  if (!html || !html.includes(SIGNATURE_ATTR)) return signatures;
  for (const [tag] of html.matchAll(/<span\s[^>]*data-memo-sig="[^"]*"[^>]*>/gi)) {
    const id = /\sdata-memo="([A-Za-z0-9_-]+)"/.exec(tag)?.[1];
    const signature = /\sdata-memo-sig="([a-z0-9]+)"/.exec(tag)?.[1];
    if (id && signature && !signatures.has(id)) signatures.set(id, signature);
  }
  return signatures;
};

/** 메모를 단 글자 */
export const MemoMark = Mark.create({
  name: "memo",
  // 메모를 단 글자 끝에서 이어 친 글자는 메모에 넣지 않는다
  inclusive: false,
  excludes: "",
  addAttributes() {
    return { id: { default: null } };
  },
  parseHTML() {
    return [{ tag: "span[data-memo]", getAttrs: (el) => ({ id: el.getAttribute("data-memo") }) }];
  },
  renderHTML({ mark, HTMLAttributes }) {
    return ["span", mergeAttributes(HTMLAttributes, { "data-memo": mark.attrs.id, class: "memo-anchor" }), 0];
  },
  markdownTokenName: "memo",
  markdownTokenizer: {
    name: "memo",
    level: "inline",
    start: (src) => src.indexOf('<span data-memo="'),
    tokenize: (src, _tokens, helper) => {
      const id = MEMO_OPEN.exec(src)?.[1];
      const span = id && matchSpan(src);
      if (!span) return undefined;
      return { type: "memo", raw: span.raw, id, tokens: helper.inlineTokens(span.inner) };
    },
  },
  parseMarkdown: (token, helpers) => helpers.applyMark("memo", helpers.parseInline(token.tokens || []), { id: token.id }),
  renderMarkdown: (node, helpers) => {
    const inner = helpers.renderChildren(node);
    return node.attrs?.id ? `<span data-memo="${node.attrs.id}">${inner}</span>` : inner;
  },
});

/** 문서 끝의 메모 내용 (편집 화면에는 보이지 않는다). 저장할 때 늘 문서 맨 끝에 쓴다 (markdownBlocks.js). */
export const MemoStore = Node.create({
  name: "memoStore",
  group: "block",
  atom: true,
  selectable: false,
  draggable: false,
  addAttributes() {
    return { memos: { default: [], rendered: false } };
  },
  // 새 메모를 쓴 사람. 편집기를 쓰는 곳이 정한다 (ContentEditor의 memoAuthor). authorId는 숨은 회원 번호(memoAuthorId, 위룸)
  // newId(used): 새 메모 번호를 정하는 함수. 여러 사람이 함께 고치는 문서는 동시에 단 메모가 같은 번호를 갖지 않게
  // 겹치지 않는 번호를 준다 ([A-Za-z0-9_-]). 없으면 1부터 비어 있는 번호를 쓴다.
  // pendingCopies: 붙여 넣는 글에 따라온 메모 (remapPastedMemos가 넣고 지킴이가 덩어리에 옮긴다)
  addStorage() {
    return { author: "", authorId: "", newId: null, pendingCopies: [] };
  },
  parseHTML() {
    return [{ tag: "div[data-memo-store]", getAttrs: (el) => ({ memos: parseMemoStore(el.textContent || "") || [] }) }];
  },
  renderHTML({ node }) {
    return ["div", { "data-memo-store": "", hidden: "" }, (node.attrs.memos || []).map(memoLine).join("\n")];
  },
  markdownTokenName: "memoStore",
  markdownTokenizer: {
    name: "memoStore",
    level: "block",
    start: (src) => lineStartIndex(src, /<!-- wenote:memos\n/),
    tokenize: (src) => {
      const match = STORE.exec(src);
      const memos = match && parseMemoStore(match[1]);
      return memos ? { type: "memoStore", raw: match[0], memos } : undefined;
    },
  },
  parseMarkdown: (token, helpers) => helpers.createNode("memoStore", { memos: token.memos }),
  renderMarkdown: (node) => formatMemoStore(node.attrs?.memos || []),

  addCommands() {
    // 메모 목록을 바꾼다. 비면 숨은 메모 덩어리를 지운다.
    const writeMemos = (tr, store, memos) => {
      const type = tr.doc.type.schema.nodes.memoStore;
      if (store && memos.length) tr.setNodeMarkup(store.pos, undefined, { memos });
      else if (store) tr.delete(store.pos, store.pos + store.node.nodeSize).setMeta(REMOVE_META, true);
      else if (memos.length) tr.insert(tr.doc.content.size, type.create({ memos }));
      return tr;
    };
    return {
      /**
       * 고른 글자에 메모를 단다. 쓴 사람은 author, 없으면 편집기에 정한 사용자 이름이다.
       * 편집기에 회원 번호(storage.authorId)가 있으면 함께 남긴다. owner.pin: 방문자 비밀번호를 늘린 값(makeMemoPin)
       */
      addMemo:
        (text, author = this.storage?.author, owner = {}) =>
        ({ state, tr, dispatch }) => {
          const { from, to, empty } = state.selection;
          if (empty || !text.trim()) return false;
          const store = findMemoStore(state.doc);
          const memos = store?.node.attrs.memos || [];
          const id = pickMemoId(this.storage, new Set([...memos.map((memo) => memo.id), ...memoIdsIn(state.doc)]));
          if (dispatch) {
            tr.addMark(from, to, state.schema.marks.memo.create({ id }));
            const memo = {
              id,
              date: today(),
              ...(String(author || "").trim() ? { author: String(author).trim() } : {}),
              text: text.trim(),
              ...ownerJson({ authorId: this.storage?.authorId, ...owner }),
            };
            writeMemos(tr, findMemoStore(tr.doc), [...memos, memo]);
            dispatch(tr);
          }
          return true;
        },
      /**
       * 메모 내용을 고친다. 숨은 메모 덩어리나 그 번호가 없으면(내용이 사라진 빈 메모) 새로 넣는다.
       * 고친 사람(editor, 없으면 편집기에 정한 사용자 이름)과 시각을 남긴다. 빈 글이면 false.
       */
      updateMemo:
        (id, text, editor = this.storage?.author) =>
        ({ state, tr, dispatch }) => {
          if (!id || !String(text || "").trim()) return false;
          const store = findMemoStore(state.doc);
          const memos = store?.node.attrs.memos || [];
          const name = String(editor || "").trim();
          const stamp = { text: text.trim(), edited: nowMinute(), ...(name ? { editedBy: name } : {}) };
          // 회원 번호가 없는 옛 메모를 쓴 사람이 고치면 번호를 붙인다 (그 뒤로는 닉네임을 바꿔도 내 메모, isOwnMemo)
          const me = { id: this.storage?.authorId, name: this.storage?.author };
          const claim = (memo) => (me.id && !memo.authorId && !memo.pin && isOwnMemo(memo, me) ? { authorId: String(me.id) } : {});
          const next = memos.some((memo) => memo.id === id)
            ? memos.map((memo) => (memo.id === id ? { ...memo, ...stamp, ...claim(memo) } : memo))
            : [...memos, { id, date: today(), ...stamp }];
          if (dispatch) dispatch(writeMemos(tr, store, next));
          return true;
        },
      /** 메모에 답장을 단다. 쓴 사람은 author, 없으면 편집기에 정한 사용자 이름이다(회원 번호·owner.pin은 addMemo와 같다). 메모가 없거나 빈 글이면 false */
      addMemoReply:
        (id, text, author = this.storage?.author, owner = {}) =>
        ({ state, tr, dispatch }) => {
          const body = String(text || "").trim();
          const store = findMemoStore(state.doc);
          const memos = store?.node.attrs.memos || [];
          const memo = memos.find((item) => item.id === id);
          if (!memo || !body) return false;
          if (dispatch) {
            const replies = memo.replies || [];
            const name = String(author || "").trim();
            const reply = {
              id: newReplyId(new Set(replies.map((item) => item.id))),
              date: nowMinute(),
              ...(name ? { author: name } : {}),
              text: body,
              ...ownerJson({ authorId: this.storage?.authorId, ...owner }),
            };
            dispatch(writeMemos(tr, store, memos.map((item) => (item.id === id ? { ...item, replies: [...replies, reply] } : item))));
          }
          return true;
        },
      /** 답장을 고친다 (고친 시각을 남긴다). 답장이 없거나 빈 글이면 false */
      updateMemoReply:
        (id, replyId, text) =>
        ({ state, tr, dispatch }) => {
          const body = String(text || "").trim();
          const store = findMemoStore(state.doc);
          const memos = store?.node.attrs.memos || [];
          const memo = memos.find((item) => item.id === id);
          if (!body || !memo?.replies?.some((reply) => reply.id === replyId)) return false;
          if (dispatch) {
            // 옛 답장도 쓴 사람이 고치면 회원 번호를 붙인다 (updateMemo와 같다)
            const me = { id: this.storage?.authorId, name: this.storage?.author };
            const claim = (reply) => (me.id && !reply.authorId && !reply.pin && isOwnMemo(reply, me) ? { authorId: String(me.id) } : {});
            const replies = memo.replies.map((reply) => (reply.id === replyId ? { ...reply, text: body, edited: nowMinute(), ...claim(reply) } : reply));
            dispatch(writeMemos(tr, store, memos.map((item) => (item.id === id ? { ...item, replies } : item))));
          }
          return true;
        },
      /** 답장을 지운다. 답장이 없으면 false */
      removeMemoReply:
        (id, replyId) =>
        ({ state, tr, dispatch }) => {
          const store = findMemoStore(state.doc);
          const memos = store?.node.attrs.memos || [];
          const memo = memos.find((item) => item.id === id);
          if (!memo?.replies?.some((reply) => reply.id === replyId)) return false;
          if (dispatch) {
            const replies = memo.replies.filter((reply) => reply.id !== replyId);
            const next = (item) => {
              if (item.id !== id) return item;
              const { replies: _old, ...rest } = item;
              return replies.length ? { ...rest, replies } : rest;
            };
            dispatch(writeMemos(tr, store, memos.map(next)));
          }
          return true;
        },
      /** 메모를 지운다 (글자는 그대로 두고 표시만 뺀다) */
      removeMemo:
        (id) =>
        ({ state, tr, dispatch }) => {
          if (dispatch) {
            const type = state.schema.marks.memo;
            state.doc.descendants((node, pos) => {
              node.marks.forEach((mark) => {
                if (mark.type === type && mark.attrs.id === id) tr.removeMark(pos, pos + node.nodeSize, mark);
              });
            });
            const store = findMemoStore(tr.doc);
            writeMemos(tr, store, (store?.node.attrs.memos || []).filter((memo) => memo.id !== id));
            dispatch(tr);
          }
          return true;
        },
    };
  },

  // 숨은 메모 덩어리 지킴이. 덩어리는 atom이라 마지막 줄 맨 앞 Backspace(앞 블록과 잇기)·마지막 줄 끝 Delete가
  // 덩어리를 통째로 지워 모든 메모 내용이 사라졌다 (10/28 회의록의 빈 메모).
  //   1) removeMemo가 아닌 편집이 덩어리를 지웠는데 메모 표시가 남아 있으면, 이전 내용 그대로 문서 끝에 되살린다.
  //   2) 붙여 넣은 글에 따라온 메모 내용(remapPastedMemos)을 덩어리에 넣는다.
  //   3) 덩어리가 여럿이면 하나로 합치고, 덩어리 뒤에 블록이 있으면 그 블록들을 덩어리 앞으로 옮긴다
  //      (덩어리 뒤에 줄이 생기지 않게. 저장할 때도 늘 끝에 쓴다).
  //   4) 끝의 덩어리 앞이 문단이 아니면 빈 문단을 둔다 (문서 끝 빈 문단. TrailingNode는 덩어리 뒤에 붙이지 않는다).
  // 다른 사람의 변경(협업)은 그 사람 편집기가 지키므로 건드리지 않는다.
  addProseMirrorPlugins() {
    const storage = this.storage;
    let clipboardView = null;
    return [
      new Plugin({
        key: memoGuardKey,
        appendTransaction: (transactions, oldState, newState) => {
          const changed = transactions.filter((item) => item.docChanged);
          if (!changed.length || changed.every(isRemoteChange)) return null;
          const type = newState.schema.nodes.memoStore;
          const { tr } = newState;
          // 불러오기처럼 문서 전체를 바꾼 때는 손대지 않는다 (이전 문서의 메모를 옮기지 않고, 불러온 직후 문서로 만드는
          // 대응표(rekeyBaseline)가 어긋나지 않게 빈 문단도 넣지 않는다)
          if (changed.some(replacesWholeDoc)) {
            if (storage) storage.pendingCopies = [];
            return null;
          }
          const before = findMemoStore(oldState.doc);
          if (before && !findMemoStore(tr.doc) && !transactions.some((item) => item.getMeta(REMOVE_META))) {
            const ids = memoIdsIn(tr.doc);
            const memos = before.node.attrs.memos || [];
            if (memos.some((memo) => ids.has(memo.id))) tr.insert(tr.doc.content.size, type.create({ memos }));
          }
          const pending = storage?.pendingCopies || [];
          if (pending.length) {
            storage.pendingCopies = [];
            const ids = memoIdsIn(tr.doc);
            const store = findMemoStore(tr.doc);
            const memos = store?.node.attrs.memos || [];
            const have = new Set(memos.map((memo) => memo.id));
            const added = pending.filter((memo) => ids.has(memo.id) && !have.has(memo.id));
            if (added.length && store) tr.setNodeMarkup(store.pos, undefined, { memos: [...memos, ...added] });
            else if (added.length) tr.insert(tr.doc.content.size, type.create({ memos: added }));
          }
          // 아래 정리는 한글 조합 중에는 하지 않는다 (조합이 끊기지 않게. 조합이 끝난 뒤 다음 입력에서 한다)
          if (transactions.some((item) => item.getMeta("composition"))) return tr.docChanged ? tr : null;
          // 덩어리가 여럿이면(함께 쓰기에서 두 사람이 동시에 덩어리를 만들거나 되살림) 첫 덩어리에 내용을 모으고 나머지는 지운다.
          // 전에는 지킴이가 첫 덩어리만 끝으로 옮겨 입력마다 두 덩어리가 번갈아 옮겨지고 그때마다 빈 문단이 늘었다 (10/28 검토).
          const stores = findMemoStores(tr.doc);
          if (stores.length > 1) {
            const memos = mergeMemoLists(stores.map((item) => item.node.attrs.memos || []));
            for (const extra of stores.slice(1).reverse()) tr.delete(extra.pos, extra.pos + extra.node.nodeSize);
            tr.setNodeMarkup(stores[0].pos, undefined, { memos });
          }
          // 덩어리 뒤에 블록이 있으면 그 블록들을 덩어리 앞으로 옮긴다. 덩어리를 지우고 다시 넣으면 함께 쓰기에서 새 덩어리가 되어
          // 그사이 남이 단 메모가 사라질 수 있다. 뒤 블록 안에 있던 커서는 옮긴 자리로 따라간다.
          const store = findMemoStore(tr.doc);
          const storeEnd = store ? store.pos + store.node.nodeSize : 0;
          if (store && tr.doc.resolve(store.pos).depth === 0 && storeEnd < tr.doc.content.size) {
            const { anchor, head } = tr.selection;
            const caretAfter = tr.selection instanceof TextSelection && Math.min(anchor, head) >= storeEnd;
            const moved = tr.doc.slice(storeEnd, tr.doc.content.size).content;
            tr.delete(storeEnd, tr.doc.content.size);
            tr.insert(store.pos, moved);
            if (caretAfter) {
              const shift = (pos) => pos - storeEnd + store.pos;
              try {
                tr.setSelection(TextSelection.create(tr.doc, shift(anchor), shift(head)));
              } catch {
                // 옮긴 자리를 못 찾으면 ProseMirror가 옮긴 선택 그대로 둔다
              }
            }
          }
          const last = tr.doc.lastChild;
          if (last?.type === type) {
            const previous = tr.doc.childCount > 1 ? tr.doc.child(tr.doc.childCount - 2) : null;
            // 끝 덩어리 앞이 글 블록이 아니면 빈 문단을 둔다 (덩어리끼리 이어져 있으면 넣지 않는다)
            if (!previous || (previous.type.name !== "paragraph" && previous.type !== type)) {
              tr.insert(tr.doc.content.size - last.nodeSize, newState.schema.nodes.paragraph.create());
            }
          }
          return tr.docChanged ? tr : null;
        },
      }),
      // 복사할 때 메모 표시에 확인값을 붙이고, 붙여 넣을 때 읽어 둔다 (remapPastedMemos가 쓴다). 편집기 없이 쓸 때는 뺀다
      ...(this.editor?.schema
        ? [
            new Plugin({
              key: memoClipboardKey,
              view: (view) => {
                clipboardView = view;
                return {};
              },
              props: {
                clipboardSerializer: memoClipboardSerializer(this.editor.schema, () => clipboardView?.state.doc ?? null),
                transformPastedHTML: (html) => {
                  if (storage) storage.pastedSignatures = memoSignaturesInHtml(html);
                  return html;
                },
              },
            }),
          ]
        : []),
    ];
  },
});

/**
 * 문서의 메모 목록 (본문 순서). anchored: 본문에 그 메모를 단 글자가 남아 있는지
 * @returns {{ id: string, date: string, author?: string, text: string, quote: string, from: number|null, to: number|null, anchored: boolean }[]}
 */
export const listMemos = (doc) => {
  const cached = memoListCache.get(doc);
  if (cached) return cached;
  const ranges = new Map();
  const lists = [];
  // 맨 위 블록마다 기억해 둔 조각(memoPartsOf)을 문서 순서대로 잇는다: 글자를 칠 때는 바뀐 블록 하나만 새로 훑는다
  doc.forEach((block, offset) => {
    const parts = memoPartsOf(block);
    lists.push(...parts.lists);
    for (const [id, from, to, text] of parts.marks) {
      const range = ranges.get(id) || { from: offset + from, to: offset + from, quote: "" };
      range.to = offset + to;
      range.quote += text;
      ranges.set(id, range);
    }
  });
  // 덩어리가 여럿이면(함께 쓰기) 지킴이가 합치는 것과 같은 규칙으로 모아 본다
  const stored = mergeMemoLists(lists);
  const byId = new Map(stored.map((memo) => [memo.id, memo]));
  const ordered = [...ranges.keys()].map((id) => ({ ...(byId.get(id) || { id, date: "", text: "" }), ...ranges.get(id), anchored: true }));
  const loose = stored.filter((memo) => !ranges.has(memo.id)).map((memo) => ({ ...memo, quote: "", from: null, to: null, anchored: false }));
  const result = [...ordered, ...loose];
  memoListCache.set(doc, result);
  return result;
};

// 메모 여백(MemoMargin)·메모 카드(MemoPopover)가 거래마다 listMemos를 부른다. 전에는 부를 때마다 문서 전체(글자까지)를 훑어
// 3,000블록 문서에서 글자 하나에 약 1.4ms × 2가 들었다 (메모가 없는 문서도). ProseMirror 노드는 바뀌지 않으므로
// 같은 노드면 같은 결과다: 문서마다 결과를, 맨 위 블록마다 조각을 기억한다 (부르는 쪽은 결과를 읽기만 한다).
const memoListCache = new WeakMap();
const memoPartsCache = new WeakMap();
/** 맨 위 블록 하나의 메모 조각: lists(숨은 메모 덩어리의 목록들), marks([번호, 시작, 끝, 글] — 블록 시작 기준 자리) */
const memoPartsOf = (block) => {
  let parts = memoPartsCache.get(block);
  if (parts) return parts;
  parts = { lists: [], marks: [] };
  if (block.type.name === "memoStore") parts.lists.push(block.attrs.memos || []);
  block.descendants((node, pos) => {
    if (node.type.name === "memoStore") parts.lists.push(node.attrs.memos || []);
    if (!node.isText) return true;
    node.marks.forEach((mark) => {
      // 블록 시작 기준: 블록 여는 자리 1 + 블록 안 자리
      if (mark.type.name === "memo") parts.marks.push([mark.attrs.id, pos + 1, pos + 1 + node.nodeSize, node.text]);
    });
    return true;
  });
  memoPartsCache.set(block, parts);
  return parts;
};

/**
 * 메모를 뺀 사본 (메모 표시와 숨은 메모 보관함). 복사한 글·복제한 블록에 메모가 따라가면
 * 메모 하나가 두 곳에 붙거나(같은 번호) 다른 곳에 보이지 않는 표시가 남는다.
 * @param {import("@tiptap/pm/model").Fragment} fragment
 */
export const withoutMemoMarks = (fragment) => {
  const nodes = [];
  fragment.forEach((node) => {
    if (node.type.name === "memoStore") return;
    if (node.isText) nodes.push(node.mark(node.marks.filter((mark) => mark.type.name !== "memo")));
    else nodes.push(node.copy(withoutMemoMarks(node.content)));
  });
  return Fragment.fromArray(nodes);
};

const sameMemo = (a, b) => a.text === b.text && (a.author || "") === (b.author || "") && (a.date || "") === (b.date || "");

/**
 * 붙여 넣는 글의 메모 표시를 정리한다 (ContentEditor의 붙여넣기·끌어놓기).
 *   - 내용을 알 수 없는 메모(다른 페이지에서 복사해 보관 덩어리에 없는 번호)는 표시를 뺀다 (빈 메모가 생기지 않게).
 *   - 같은 문서에서 복사해 원래 글이 남아 있으면 새 번호를 주고 내용을 복사한다 (같은 번호 둘이 되지 않게).
 *   - 잘라 낸 글을 다시 붙이거나(원래 표시가 없음) 끌어 옮기면 번호를 그대로 둔다.
 *   - 복사한 글에 숨은 메모 덩어리가 따라오면(문서 끝까지 고름) 덩어리는 빼고 그 내용을 쓴다.
 *   - 복사한 HTML에 메모 확인값이 붙어 오면(memoClipboardSerializer) 이 문서의 같은 번호 메모와 견준다. 다르면 다른 문서의
 *     메모이므로 표시를 뺀다. 전에는 다른 문서의 메모 1번 글을 붙이면 이 문서의 메모 1번(다른 내용)이 붙었다 (10/28 검토).
 * 새로 넣을 메모 내용은 storage.pendingCopies에 두고, 붙여 넣는 거래 뒤에 지킴이(MemoStore 플러그인)가 덩어리에 넣는다.
 * @param {import("@tiptap/pm/model").Slice} slice
 * @param {import("@tiptap/pm/state").EditorState} state 붙여 넣을 편집기
 * @param {{ newId?: Function, pendingCopies?: object[] } | null} storage memoStore 확장의 storage
 * @param {{ moving?: boolean }} [options] moving: 같은 편집기 안에서 끌어 옮김 (원래 자리는 함께 지워진다)
 */
export const remapPastedMemos = (slice, state, storage, { moving = false } = {}) => {
  const memoType = state.schema.marks.memo;
  if (storage) storage.pendingCopies = [];
  // 붙여 넣는 HTML의 메모 확인값 (memoClipboard 플러그인이 읽어 둔 것). 이번 붙여넣기에만 쓴다
  const signed = storage?.pastedSignatures || new Map();
  if (storage) storage.pastedSignatures = null;
  if (!memoType) return slice;
  const carried = new Map();
  let found = false;
  slice.content.descendants((node) => {
    if (node.type.name === "memoStore") {
      found = true;
      (node.attrs.memos || []).forEach((memo) => carried.set(memo.id, memo));
      return false;
    }
    if (node.marks.some((mark) => mark.type === memoType)) found = true;
    return true;
  });
  if (!found) return slice;
  const stored = storedMemos(state.doc);
  const anchored = memoIdsIn(state.doc);
  const used = new Set([...stored.keys(), ...anchored]);
  const copies = [];
  const renamed = new Map();
  const choose = (id) => {
    const theirs = carried.get(id);
    // 확인값이 이 문서의 같은 번호 메모와 다르면 다른 문서의 메모다: 내용을 모르므로 표시를 뺀다 (이 문서 메모에 붙지 않게)
    const signature = signed.get(id);
    const mine = !theirs && signature && (!stored.get(id) || memoSignature(stored.get(id)) !== signature) ? null : stored.get(id);
    const foreign = Boolean(theirs && (!mine || !sameMemo(mine, theirs)));
    const memo = foreign ? theirs : mine;
    if (!memo) return null;
    if (!foreign && (moving || !anchored.has(id))) return id;
    if (foreign && !used.has(id)) {
      used.add(id);
      copies.push({ ...memo });
      return id;
    }
    const next = pickMemoId(storage, used);
    used.add(next);
    copies.push({ ...memo, id: next });
    return next;
  };
  const idOf = (id) => {
    if (!renamed.has(id)) renamed.set(id, choose(id));
    return renamed.get(id);
  };
  const marksOf = (node) =>
    node.marks.flatMap((mark) => {
      if (mark.type !== memoType) return [mark];
      const id = idOf(mark.attrs.id);
      if (!id) return [];
      return [id === mark.attrs.id ? mark : memoType.create({ ...mark.attrs, id })];
    });
  const mapFragment = (fragment) => {
    const nodes = [];
    fragment.forEach((node) => {
      if (node.type.name === "memoStore") return;
      if (node.isText) nodes.push(node.mark(marksOf(node)));
      else nodes.push(node.type.create(node.attrs, mapFragment(node.content), marksOf(node)));
    });
    return Fragment.fromArray(nodes);
  };
  const content = mapFragment(slice.content);
  if (storage) storage.pendingCopies = copies;
  return new Slice(content, content.size ? slice.openStart : 0, content.size ? slice.openEnd : 0);
};

/**
 * 메모 표시에 메모 확인값(memoSignature)을 붙여 복사하는 HTML 직렬화기 (MemoStore 플러그인의 clipboardSerializer). 붙여 넣는
 * 편집기는 이 값으로 같은 문서의 메모인지, 다른 문서에서 온 같은 번호의 메모인지 가린다 (remapPastedMemos).
 * 메모 글은 싣지 않는다. 문서·저장 표기는 그대로다 (복사한 HTML에만 붙인다).
 * @param {import("@tiptap/pm/model").Schema} schema
 * @param {() => import("@tiptap/pm/model").Node | null} getDoc 복사하는 편집기의 지금 문서
 */
export const memoClipboardSerializer = (schema, getDoc) => {
  const base = DOMSerializer.fromSchema(schema);
  const render = base.marks.memo;
  if (!render) return base;
  let cached = { doc: null, byId: new Map() };
  return new DOMSerializer(base.nodes, {
    ...base.marks,
    memo: (mark, inline) => {
      const spec = render(mark, inline);
      const doc = getDoc();
      if (doc && cached.doc !== doc) cached = { doc, byId: storedMemos(doc) };
      const memo = doc && cached.byId.get(mark.attrs.id);
      if (!memo || !Array.isArray(spec) || !spec[1] || typeof spec[1] !== "object" || Array.isArray(spec[1])) return spec;
      return [spec[0], { ...spec[1], [SIGNATURE_ATTR]: memoSignature(memo) }, ...spec.slice(2)];
    },
  });
};

export const memoExtensions = [MemoMark, MemoStore];
