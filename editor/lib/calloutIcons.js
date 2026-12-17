// 위룸 콜아웃 아이콘 바꾸기 (siteBlocks 편집기만)
//
// 콜아웃(:::div{.callout})의 왼쪽 위 동그라미 아이콘을 누르면 아이콘 목록이 뜨고, 고르면 상자 속성의 종류 class를 바꾼다.
//   기본 {.callout} · 팁 {.callout .tip} · 주의 {.callout .warn} · 중요 {.callout .danger} · 질문 {.callout .question} · 메모 {.callout .note}
// 아이콘 그림은 CSS(_roomBlocks.scss)가 ::before(동그라미)·::after(아이콘)로 그린다. 그래서 공개 화면은 class만 알면 같은 모양이다.
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { parseDirectiveAttributes } from "./bookSyntax";
import { visibleBottom } from "../components/menuPlace";

/** 고를 수 있는 종류 (순서대로 목록에 보인다). kind: 덧붙이는 class (기본은 없음) */
export const CALLOUT_KINDS = [
  { kind: "", label: "기본" },
  { kind: "tip", label: "팁" },
  { kind: "warn", label: "주의" },
  { kind: "danger", label: "중요" },
  { kind: "question", label: "질문" },
  { kind: "note", label: "메모" },
];

const KIND_CLASSES = CALLOUT_KINDS.map((item) => item.kind).filter(Boolean);

/** 상자 속성의 콜아웃 종류 ("" = 기본, 콜아웃이 아니면 null) */
export const calloutKind = (attrs = "") => {
  const classes = String(parseDirectiveAttributes(attrs).class || "").split(/\s+/).filter(Boolean);
  if (!classes.includes("callout")) return null;
  return KIND_CLASSES.find((kind) => classes.includes(kind)) || "";
};

/**
 * 콜아웃 종류를 바꾼 속성 문자열. 다른 속성(id 등)은 그대로 둔다.
 * "{.callout .warn}" → "{.callout .tip}", "{.callout .warn}" → "{.callout}"
 */
export const setCalloutKind = (attrs = "", kind = "") => {
  const body = String(attrs).replace(/^\{|\}$/g, "");
  const kindPattern = new RegExp(`(^|\\s)\\.(?:${KIND_CLASSES.join("|")})(?=\\s|$)`, "g");
  let next = body.replace(kindPattern, "");
  if (/(^|\s)\.callout(?=\s|$)/.test(next)) {
    next = kind ? next.replace(/(^|\s)\.callout(?=\s|$)/, `$1.callout .${kind}`) : next;
  } else {
    // class="callout warn" 꼴
    next = next.replace(/(^|\s)class=(["'])([^"']*)\2/, (_match, space, quote, value) => {
      const classes = value.split(/\s+/).filter((item) => item && !KIND_CLASSES.includes(item));
      if (kind) classes.splice(classes.indexOf("callout") + 1, 0, kind);
      return `${space}class=${quote}${classes.join(" ")}${quote}`;
    });
  }
  next = next.replace(/\s+/g, " ").trim();
  return next ? `{${next}}` : "";
};

const calloutIconsKey = new PluginKey("calloutIcons");

/** 누른 자리가 콜아웃 동그라미 아이콘(::before) 위인가 */
const onIcon = (element, event) => {
  const style = window.getComputedStyle(element, "::before");
  const width = parseFloat(style.width);
  const height = parseFloat(style.height);
  if (!width || !height) return false;
  const rect = element.getBoundingClientRect();
  const left = rect.left + element.clientLeft + parseFloat(style.left);
  const top = rect.top + element.clientTop + parseFloat(style.top);
  // 손가락으로 누르기 쉽게 둘레를 조금 넓게 받는다
  const slack = 4;
  return event.clientX >= left - slack && event.clientX <= left + width + slack && event.clientY >= top - slack && event.clientY <= top + height + slack;
};

/** 화면의 콜아웃 요소에 해당하는 상자 노드 위치 */
const containerPos = (view, element) => {
  let inside;
  try {
    inside = view.posAtDOM(element, 0);
  } catch {
    return null;
  }
  const $pos = view.state.doc.resolve(inside);
  for (let depth = $pos.depth; depth > 0; depth -= 1) {
    if ($pos.node(depth).type.name !== "directiveContainer") continue;
    const pos = $pos.before(depth);
    if (view.nodeDOM(pos) === element) return pos;
  }
  return null;
};

const createMenu = (view, element, pos) => {
  const node = view.state.doc.nodeAt(pos);
  if (!node) return null;
  const current = calloutKind(node.attrs.attrs);
  const menu = document.createElement("div");
  menu.className = "callout-icon-menu";
  menu.setAttribute("role", "menu");
  menu.setAttribute("aria-label", "콜아웃 아이콘");
  CALLOUT_KINDS.forEach(({ kind, label }) => {
    const item = document.createElement("button");
    item.type = "button";
    item.className = "callout-icon-option";
    item.setAttribute("role", "menuitemradio");
    item.setAttribute("aria-checked", String(kind === current));
    item.dataset.kind = kind;
    const badge = document.createElement("span");
    badge.className = `callout-icon-badge${kind ? ` ${kind}` : ""}`;
    badge.setAttribute("aria-hidden", "true");
    const text = document.createElement("span");
    text.textContent = label;
    item.append(badge, text);
    menu.append(item);
  });
  return menu;
};

/** 아이콘 목록을 연다. 고르면 상자 속성을 바꾸고 닫는다. 바깥을 누르거나 Esc·스크롤이면 닫는다. */
const openMenu = (view, element, pos, close) => {
  const menu = createMenu(view, element, pos);
  if (!menu) return null;
  document.body.append(menu);
  const style = window.getComputedStyle(element, "::before");
  const rect = element.getBoundingClientRect();
  const iconLeft = rect.left + element.clientLeft + parseFloat(style.left);
  const iconBottom = rect.top + element.clientTop + parseFloat(style.top) + parseFloat(style.height);
  const menuRect = menu.getBoundingClientRect();
  const gap = 6;
  const below = visibleBottom() - iconBottom - gap - 8;
  const top = below >= menuRect.height ? iconBottom + gap : Math.max(8, rect.top + parseFloat(style.top) - gap - menuRect.height);
  menu.style.top = `${top}px`;
  menu.style.left = `${Math.max(8, Math.min(iconLeft, window.innerWidth - menuRect.width - 8))}px`;

  const choose = (kind) => {
    const node = view.state.doc.nodeAt(pos);
    if (node?.type.name === "directiveContainer") {
      const attrs = setCalloutKind(node.attrs.attrs, kind);
      if (attrs !== node.attrs.attrs) view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, attrs }));
    }
    close();
    view.focus();
  };
  const items = [...menu.querySelectorAll("button")];
  menu.addEventListener("mousedown", (event) => event.preventDefault());
  menu.addEventListener("click", (event) => {
    const item = event.target.closest("button");
    if (item) choose(item.dataset.kind);
  });
  menu.addEventListener("keydown", (event) => {
    const index = items.indexOf(document.activeElement);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      items[(index + step + items.length) % items.length].focus();
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
      view.focus();
    } else if (event.key === "Tab") {
      close();
    }
  });
  (items.find((item) => item.getAttribute("aria-checked") === "true") || items[0]).focus({ preventScroll: true });
  return menu;
};

export const CalloutIcons = Extension.create({
  name: "calloutIcons",
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: calloutIconsKey,
        view: (view) => {
          let menu = null;
          const close = () => {
            if (!menu) return;
            menu.remove();
            menu = null;
            document.removeEventListener("mousedown", onOutside, true);
            window.removeEventListener("scroll", close, true);
            window.removeEventListener("resize", close);
          };
          const onOutside = (event) => {
            if (menu && !menu.contains(event.target)) close();
          };
          const onMouseDown = (event) => {
            if (event.button !== 0 || !view.editable) return;
            const element = event.target.closest?.(".callout[data-directive-container]");
            if (!element || !view.dom.contains(element) || !onIcon(element, event)) return;
            const pos = containerPos(view, element);
            if (pos == null) return;
            event.preventDefault();
            event.stopPropagation();
            const wasOpen = menu?.dataset.pos === String(pos);
            close();
            if (wasOpen) return;
            menu = openMenu(view, element, pos, close);
            if (!menu) return;
            menu.dataset.pos = String(pos);
            document.addEventListener("mousedown", onOutside, true);
            window.addEventListener("scroll", close, true);
            window.addEventListener("resize", close);
          };
          view.dom.addEventListener("mousedown", onMouseDown, true);
          return {
            // 문서가 바뀌면(다른 사람이 고침 등) 위치가 어긋날 수 있으니 닫는다
            update: (_view, prevState) => {
              if (menu && !prevState.doc.eq(view.state.doc)) close();
            },
            destroy: () => {
              close();
              view.dom.removeEventListener("mousedown", onMouseDown, true);
            },
          };
        },
      }),
    ];
  },
});
