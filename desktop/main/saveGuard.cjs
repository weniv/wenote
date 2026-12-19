// 저장하는 동안 파일 지켜보기가 "지워졌어요/다른 프로그램이 고쳤어요"를 거짓으로 알리지 않게 한다.
// 드라이브에 따라 저장은 원본을 옆으로 비킨 뒤 새 파일을 바꿔 넣는데(textFile.cjs swapReplacing), 그 사이가 지켜보기 간격보다
// 길어지면 파일이 없는 것처럼 보인다. 그래서 저장 중에는 확인을 미루고, 없는 것으로 보일 때는 한 번 더 확인한 뒤에만 알린다.

/** 저장을 시작한다 (겹쳐도 되도록 세는 값) */
const beginSave = (state) => {
  state.saving = (state.saving || 0) + 1;
};

const endSave = (state) => {
  state.saving = Math.max(0, (state.saving || 0) - 1);
};

/** 파일이 실제로 읽혔을 때 부른다: 재확인 표시를 지운다 (확인을 시작할 때마다 지우면 알림이 영영 안 뜬다) */
const clearMissing = (state) => {
  state.missingRechecked = false;
};

/**
 * 파일 확인을 미뤄야 하는지. 저장 중이면 true. 파일이 없다고 나왔을 때(missing)는 처음 한 번만 true (다음 확인에서 다시 본다).
 */
const shouldDefer = (state, { missing = false } = {}) => {
  if (state.saving > 0) return true;
  if (!missing) return false;
  if (state.missingRechecked) return false;
  state.missingRechecked = true;
  return true;
};

module.exports = { beginSave, endSave, shouldDefer, clearMissing };
