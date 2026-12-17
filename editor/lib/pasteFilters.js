// 끄기 prop을 끈 편집기에 붙여 넣는 내용 거르기 (ContentEditor의 transformPasted·마크다운 붙여넣기)
//
// fontStyles·memos·floatingImages를 끄면 그 기능을 새로 쓰는 메뉴·단추만 숨겼는데, 다른 문서(wenote 데스크톱 등)에서
// 복사해 붙여 넣으면 <span style="font-family…">·<span data-memo>·<img … data-wenote-float>(position:absolute)가
// 그대로 들어와 공개 화면(위니버시티)의 배치를 깨뜨렸다. 끈 기능은 붙여넣기에서도 들이지 않는다:
//   글꼴·크기 서식, 메모 → 글만 남긴다 (메모 내용 상자 memoStore는 버린다)
//   떠 있는 그림(도장·서명) → 보통 그림(같은 주소·설명)
// 원고를 열 때 읽는 파서는 그대로라, 문서에 이미 든 것은 원문 그대로 지킨다.
import { Fragment, Slice } from "@tiptap/pm/model";

/**
 * @param {import("@tiptap/pm/model").Slice} slice 붙여 넣을 내용
 * @param {import("@tiptap/pm/model").Schema} schema
 * @param {{ fontStyles?: boolean, memos?: boolean, floatingImages?: boolean }} features 켠 기능 (기본 모두 켜짐)
 * @returns {import("@tiptap/pm/model").Slice} 거른 내용. 거를 것이 없으면 받은 slice 그대로
 */
export const filterPastedSlice = (slice, schema, { fontStyles = true, memos = true, floatingImages = true } = {}) => {
  if (fontStyles && memos && floatingImages) return slice;
  const dropMarks = new Set([!fontStyles && "fontStyle", !memos && "memo"].filter(Boolean));
  let changed = false;
  const mapNode = (node) => {
    if (!memos && node.type.name === "memoStore") {
      changed = true;
      return null;
    }
    if (!floatingImages && node.type.name === "floatingImage" && schema.nodes.image) {
      changed = true;
      return schema.nodes.image.create({ src: node.attrs.src, alt: node.attrs.alt || null });
    }
    const marks = node.marks.filter((mark) => !dropMarks.has(mark.type.name));
    if (marks.length !== node.marks.length) changed = true;
    if (node.isText) return marks.length === node.marks.length ? node : node.mark(marks);
    const content = mapFragment(node.content);
    return node.type.create(node.attrs, content, marks);
  };
  const mapFragment = (fragment) => {
    const nodes = [];
    fragment.forEach((child) => {
      const mapped = mapNode(child);
      if (mapped) nodes.push(mapped);
    });
    return Fragment.fromArray(nodes);
  };
  const content = mapFragment(slice.content);
  return changed ? new Slice(content, slice.openStart, slice.openEnd) : slice;
};
