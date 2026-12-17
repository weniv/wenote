// 바로 이어진 같은 종류 목록 떼어 쓰기
//
// 마크다운에서는 기호가 같은 목록 둘이 빈 줄로만 나뉘면 한 목록으로 읽힌다("- 가\n\n- 나"). 편집기에서는 사이 문단을 지우거나
// 할 일 목록 아래에 글머리 목록을 두면 이런 목록 둘이 생기고, 저장했다가 다시 열면 하나로 합쳐져 있었다(위룸 되살리기·복제).
// 쓸 때 앞 목록과 기호가 겹치면 다른 기호로 쓴다: 글머리·할 일 목록은 "-" ↔ "*", 번호 목록은 "." ↔ ")".
// 기호는 화면에 차이가 없고, 다시 읽으면 목록이 기억한 기호(marker·delimiter)가 그대로 남는다.

const familyOf = (node) => {
  if (node?.type === "bulletList" || node?.type === "taskList") return "bullet";
  if (node?.type === "orderedList") return "ordered";
  return null;
};

const markOf = (node, family) => (family === "ordered" ? node.attrs?.delimiter || "." : node.attrs?.marker || "-");

/**
 * 블록 목록(JSON)에서 앞 목록과 기호가 겹치는 목록에 다른 기호를 단 사본을 돌려준다. 바꿀 것이 없으면 받은 배열 그대로.
 * 할 일 목록의 marker는 스키마에 없는 값이다 (쓸 때만 쓴다, editorExtensions.js MixedTaskItem).
 * @param {object[]} content
 */
export const separateAdjacentLists = (content) => {
  if (!Array.isArray(content) || content.length < 2) return content;
  let previous = null;
  let changed = null;
  content.forEach((node, index) => {
    const family = familyOf(node);
    if (!family) {
      previous = null;
      return;
    }
    let mark = markOf(node, family);
    if (previous?.family === family && previous.mark === mark) {
      mark = family === "ordered" ? (mark === "." ? ")" : ".") : mark === "-" ? "*" : "-";
      changed ??= [...content];
      changed[index] = { ...node, attrs: { ...node.attrs, [family === "ordered" ? "delimiter" : "marker"]: mark } };
    }
    previous = { family, mark };
  });
  return changed || content;
};

/** 문서(JSON) 안의 모든 블록 묶음(문서·인용·목록 항목·상자 등)에 separateAdjacentLists를 적용한 사본 */
export const separateListRuns = (node) => {
  if (!node || !Array.isArray(node.content) || !node.content.some((child) => Array.isArray(child?.content))) return node;
  let changed = false;
  const mapped = node.content.map((child) => {
    const next = separateListRuns(child);
    if (next !== child) changed = true;
    return next;
  });
  const separated = separateAdjacentLists(mapped);
  if (separated !== mapped) changed = true;
  return changed ? { ...node, content: separated } : node;
};
