// 떠 있는 그림끼리 겹칠 때의 차례(z-index). 의존성이 없는 순수 계산이다
// (MCP는 CommonJS라 desktop/mcp/notes.cjs가 같은 계산을 따로 갖고, tests/float-order.test.mjs가 두 곳이 같은지 본다).
//
// 글 앞(front)은 z-index 1 이상, 글 뒤(behind)는 -1 이하. 글 앞 그림끼리는 클수록 위, 글 뒤 그림끼리는 클수록(0에 가까울수록) 위다.
// 값이 같으면 문서에서 뒤에 있는 그림이 위에 그려진다(브라우저의 기본 차례).
// 옛 문서의 z-index: 2 / -1(층 기본값)은 그대로 읽고 쓴다.

export const DEFAULT_Z = { front: 2, behind: -1 };
export const MAX_Z = 99;

/** 층(layer)에 맞는 정수 z-index로 다듬는다 (층 밖의 값은 층 기본값) */
export const normalizeZ = (layer, value) => {
  const z = Math.round(Number(value));
  if (!Number.isFinite(z)) return DEFAULT_Z[layer] ?? DEFAULT_Z.front;
  if (layer === "behind") return z >= 0 ? DEFAULT_Z.behind : Math.max(-MAX_Z, z);
  return z <= 0 ? DEFAULT_Z.front : Math.min(MAX_Z, z);
};

export const ORDER_OPS = ["front", "back", "forward", "backward"];

/**
 * 같은 층 그림들의 차례를 바꾼다.
 * @param {Array<{layer: string, z: number}>} items 문서 순서의 떠 있는 그림들
 * @param {number} index 바꿀 그림 (items의 자리)
 * @param {"front"|"back"|"forward"|"backward"} op 맨 앞으로 | 맨 뒤로 | 한 칸 앞으로 | 한 칸 뒤로 (같은 층 안에서)
 * @returns {Map<number, number>} 값이 바뀌는 그림의 자리 → 새 z-index (차례가 그대로면 빈 Map)
 */
export const reorderLayer = (items, index, op) => {
  const layer = items[index].layer;
  const group = items
    .map((item, at) => ({ at, z: normalizeZ(item.layer, item.z), layer: item.layer }))
    .filter((item) => item.layer === layer)
    .sort((a, b) => a.z - b.z || a.at - b.at);
  const from = group.findIndex((item) => item.at === index);
  const to = op === "front" ? group.length - 1 : op === "back" ? 0 : op === "forward" ? Math.min(group.length - 1, from + 1) : Math.max(0, from - 1);
  const changes = new Map();
  if (to === from) return changes;
  const [moved] = group.splice(from, 1);
  group.splice(to, 0, moved);
  group.forEach((item, rank) => {
    const z = layer === "behind" ? rank - group.length : rank + DEFAULT_Z.front;
    if (z !== normalizeZ(layer, items[item.at].z)) changes.set(item.at, z);
  });
  return changes;
};
