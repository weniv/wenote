// 화면 아래에 잠깐 띄우는 알림. 편집기의 notify(host.js)와 앱이 함께 쓴다.
const listeners = new Set();
let nextId = 0;

/** @param {string} message @param {"success"|"error"|"warning"|"info"} [type] */
export const notify = (message, type = "info") => {
  if (!message) return;
  nextId += 1;
  const toast = { id: nextId, message, type };
  listeners.forEach((listener) => listener(toast));
};

export const subscribeToasts = (listener) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
