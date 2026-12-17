// 원문 블록 잠금: 여럿이 함께 쓰는 문서에서 한 원문 블록은 한 사람만 고치게 한다.
// 원문 블록은 원문 문자열 하나를 속성으로 들고 있어, 둘이 함께 고치면 나중에 쓴 사람 것만 남는다.
//
// 쓰는 곳(위룸)이 ContentEditor의 rawLock prop으로 잠금을 준다. 모양:
//   claim(editor, pos) → boolean   그 자리 원문 블록을 내가 고치겠다고 알린다. 다른 사람이 고치는 중이면 false
//   release(editor, pos)          내가 고치던 것을 놓는다 (pos를 주면 그 블록을 잡고 있을 때만, 없으면 무엇이든)
//   holderOf(editor, pos) → string|null   다른 사람이 고치는 중이면 그 사람 이름
//   subscribe(listener) → () => void      누가 무엇을 고치는지 바뀔 때 부른다
// 잠금이 없으면(혼자 쓰는 편집기) 원문 블록은 예전과 같다.

const locks = new WeakMap();

/** 편집기에 잠금을 붙인다 (ContentEditor가 부른다). ref.current가 잠금이다 */
export const attachRawLock = (editor, ref) => {
  if (editor) locks.set(editor, ref);
};

/** 이 편집기의 잠금 (없으면 null) */
export const rawLockOf = (editor) => (editor ? locks.get(editor)?.current || null : null);
