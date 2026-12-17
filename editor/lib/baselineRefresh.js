// 함께 쓰는 문서의 대응표(고치지 않은 블록의 원문 표기를 지킬 기준)를 입력이 잠잠할 때 새로 만든다 (2026-11-10)
//
// 협업 서버는 저장할 때마다(마지막 변경 2초 뒤, 길어도 10초마다) 저장본을 모두에게 보내고, 화면은 그 저장본을 통째로 다시 읽어
// 대응표를 만든다. 읽는 시간은 문서 길이에 비례해(300블록 약 0.2초, 1,000블록 약 0.7초) 긴 문서에서는 누가 치고 있는 동안
// 저장될 때마다 그 문서를 연 모든 사람의 화면이 그만큼 멈췄다 (치던 글자가 늦게 찍힌다).
// 대응표는 꼭 마지막 저장본일 필요가 없다. 옛 저장본의 대응표로도 같은 뜻의 마크다운이 나오고, 그 사이 고친 블록만 새로 쓴다.
// 그래서 첫 저장본만 바로 읽고, 그다음부터는
//   - 내 입력이 quietMs 동안 없을 때 마지막 저장본 하나만 읽는다 (그사이 온 저장본은 건너뛴다)
//   - 계속 치고 있어도 maxWaitMs가 지나면 한 번 읽는다 (옛 대응표로 새로 쓸 블록이 끝없이 늘지 않게)
//   - 읽는 데 걸린 시간의 coolFactor배 안에는 다시 읽지 않는다 (아주 긴 문서에서도 읽느라 멈추는 시간이 5%를 넘지 않게)

/**
 * @param {object} options
 * @param {(markdown: string) => void} options.build 저장본으로 대응표를 만든다
 * @param {() => { composing: boolean, idleMs: number }} options.state 지금 조합 중인지, 내 마지막 입력 뒤 지난 시간
 * @param {number} [options.quietMs] 내 입력이 이만큼 없으면 만든다
 * @param {number} [options.maxWaitMs] 계속 입력해도 이만큼 지나면 만든다
 * @param {number} [options.coolFactor] 만드는 데 걸린 시간의 이 배수 안에는 다시 만들지 않는다
 */
export const createBaselineRefresher = ({
  build,
  state,
  quietMs = 1200,
  maxWaitMs = 15000,
  coolFactor = 20,
  now = Date.now,
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (id) => clearTimeout(id),
}) => {
  // 아직 대응표로 만들지 않은 마지막 저장본 (없으면 null)
  let pending = null;
  let built = false;
  let timer = null;
  // 기다리기 시작한 때
  let since = 0;
  // 마지막으로 만든 때와 걸린 시간
  let builtAt = 0;
  let buildMs = 0;

  const flush = () => {
    if (timer !== null) clearTimer(timer);
    timer = null;
    if (pending === null) return false;
    const markdown = pending;
    pending = null;
    since = 0;
    built = true;
    const started = now();
    try {
      build(markdown);
    } finally {
      builtAt = now();
      buildMs = builtAt - started;
    }
    return true;
  };
  const tick = () => {
    timer = null;
    if (pending === null) return;
    const at = now();
    const cooling = builtAt + buildMs * coolFactor - at;
    if (cooling > 0) {
      timer = setTimer(tick, cooling);
      return;
    }
    const { composing, idleMs } = state();
    const busy = composing || idleMs < quietMs;
    if (busy && at - since < maxWaitMs) {
      timer = setTimer(tick, composing ? quietMs : Math.max(quietMs - idleMs, 50));
      return;
    }
    flush();
  };

  return {
    /** 새 저장본이 왔다. 첫 저장본은 바로 만들고(true), 그다음부터는 잠잠할 때 만든다(false) */
    push(markdown) {
      pending = markdown;
      if (!built) return flush();
      if (!since) since = now();
      if (timer === null) timer = setTimer(tick, quietMs);
      return false;
    },
    /** 기다리던 저장본이 있으면 지금 만든다 */
    flush,
    /** 기다리던 것을 버린다 (편집기가 사라질 때) */
    cancel() {
      if (timer !== null) clearTimer(timer);
      timer = null;
      pending = null;
      since = 0;
    },
    get waiting() {
      return pending !== null;
    },
  };
};
