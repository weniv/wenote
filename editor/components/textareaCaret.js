// 글 입력란(textarea) 안 커서의 화면 높이와, 요소를 감싼 스크롤 자리 (보기를 바꿀 때 커서 줄을 같은 높이에 두는 데 쓴다)

const COPIED = [
  "boxSizing", "width", "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
  "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth", "borderStyle",
  "fontFamily", "fontSize", "fontWeight", "fontStyle", "fontVariantLigatures", "letterSpacing", "lineHeight",
  "textTransform", "wordSpacing", "tabSize", "textIndent", "overflowWrap", "wordBreak",
];

/** offset 자리 커서 줄 윗변의 화면 좌표(clientY). 입력란과 같은 글꼴·폭의 보이지 않는 거울에 글을 그려 잰다 */
export const caretClientTop = (area, offset) => {
  const style = window.getComputedStyle(area);
  const mirror = document.createElement("div");
  for (const name of COPIED) mirror.style[name] = style[name];
  Object.assign(mirror.style, { position: "absolute", visibility: "hidden", top: "0", left: "-10000px", whiteSpace: "pre-wrap", overflow: "hidden" });
  mirror.textContent = area.value.slice(0, offset);
  const mark = document.createElement("span");
  mark.textContent = "​";
  mirror.append(mark);
  document.body.append(mirror);
  const top = mark.offsetTop;
  mirror.remove();
  return area.getBoundingClientRect().top + top - area.scrollTop;
};

/** 요소를 감싼 가장 가까운 스크롤 상자 (없으면 창) */
const scrollParent = (element) => {
  for (let node = element?.parentElement; node; node = node.parentElement) {
    const { overflowY } = window.getComputedStyle(node);
    if (/(auto|scroll)/.test(overflowY) && node.scrollHeight > node.clientHeight) return node;
  }
  return null;
};

/** element가 든 스크롤 자리를 dy만큼 내린다 */
export const scrollAround = (element, dy) => {
  if (!dy || !Number.isFinite(dy)) return;
  const parent = scrollParent(element);
  if (parent) parent.scrollTop += dy;
  else window.scrollBy(0, dy);
};

/** 화면 안에 보이는 높이인지 (보이던 커서만 같은 높이로 맞춘다. 굴려서 커서가 화면 밖이면 스크롤을 건드리지 않는다) */
export const isOnScreen = (y) => Number.isFinite(y) && y >= 0 && y <= window.innerHeight;
