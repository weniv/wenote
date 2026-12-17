// 목차·제목 링크로 갈 때 부드럽게 굴린다.
// 문서가 길어도 늘어지지 않게, 한 화면보다 멀면 목적지 한 화면 앞까지 바로 건너뛰고 마지막 한 화면만 짧게 미끄러진다.
// 굴리는 중에 사용자가 휠·키·마우스로 직접 움직이면 바로 멈춘다. 운영체제에서 "애니메이션 줄이기"를 켰으면 바로 간다.

const DURATION_MS = 380;
const easeOutCubic = (t) => 1 - (1 - t) ** 3;
const running = new WeakMap();

/**
 * @param {Window} win 굴릴 창 (앱 창 또는 iframe 창)
 * @param {number} delta 굴릴 거리 (px, 아래가 +)
 */
export const smoothScrollBy = (win, delta) => {
  running.get(win)?.();
  if (!win || !Number.isFinite(delta) || Math.abs(delta) < 1) return;
  const reduce = win.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (reduce) {
    win.scrollBy(0, delta);
    return;
  }
  const doc = win.document;
  const max = Math.max(0, doc.documentElement.scrollHeight - win.innerHeight);
  const target = Math.min(max, Math.max(0, win.scrollY + delta));
  // 멀면 한 화면 앞까지 바로 건너뛴다 (어느 쪽에서 왔는지만 보이게)
  const glide = win.innerHeight * 0.8;
  if (Math.abs(target - win.scrollY) > glide) win.scrollTo(win.scrollX, target - Math.sign(target - win.scrollY) * glide);
  const start = win.scrollY;
  const distance = target - start;
  if (Math.abs(distance) < 1) return;

  let frame = 0;
  let begin = 0;
  const stop = () => {
    win.cancelAnimationFrame(frame);
    ["wheel", "touchstart", "keydown", "mousedown"].forEach((type) => win.removeEventListener(type, stop, true));
    if (running.get(win) === stop) running.delete(win);
  };
  ["wheel", "touchstart", "keydown", "mousedown"].forEach((type) => win.addEventListener(type, stop, { capture: true, passive: true }));
  running.set(win, stop);
  const step = (now) => {
    begin ||= now;
    const t = Math.min(1, (now - begin) / DURATION_MS);
    win.scrollTo(win.scrollX, start + distance * easeOutCubic(t));
    if (t < 1) frame = win.requestAnimationFrame(step);
    else stop();
  };
  frame = win.requestAnimationFrame(step);
};
