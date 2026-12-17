// 바깥 틀의 묻는 창 (Electron dialog.showMessageBox 대신). 브라우저의 confirm()처럼 화면을 멈추지 않고 Promise로 답한다.

import { containModal } from "./modal.js";

const root = () => document.getElementById("dialogs");
let queue = Promise.resolve();

/**
 * @param {{ type?: "info"|"warning"|"error"|"question", message: string, detail?: string, buttons?: string[], defaultId?: number, cancelId?: number }} options
 * @returns {Promise<number>} 누른 단추의 번호 (Esc·바깥 누르기는 cancelId)
 */
export const showMessage = (options) => {
  // 한 번에 하나씩 묻는다
  const run = () => new Promise((resolve) => open(options, resolve));
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
};

const open = ({ type = "info", message, detail = "", buttons = ["확인"], defaultId = 0, cancelId = buttons.length - 1 }, resolve) => {
  const backdrop = document.createElement("dialog");
  backdrop.className = "shell-dialog-backdrop";
  const box = document.createElement("div");
  box.className = `shell-dialog is-${type}`;
  box.setAttribute("role", type === "warning" || type === "error" ? "alertdialog" : "dialog");
  box.setAttribute("aria-modal", "true");
  const title = document.createElement("h2");
  title.id = `shell-dialog-${Date.now()}`;
  title.textContent = message;
  box.setAttribute("aria-labelledby", title.id);
  box.append(title);
  if (detail) {
    const body = document.createElement("p");
    body.textContent = detail;
    box.append(body);
  }
  const actions = document.createElement("div");
  actions.className = "shell-dialog-actions";
  let done = false;
  let releaseFocus = () => {};
  const finish = (index) => {
    if (done) return;
    done = true;
    backdrop.remove();
    document.removeEventListener("keydown", onKey, true);
    releaseFocus();
    resolve(index);
  };
  const onKey = (event) => {
    if (event.key === "Escape") {
      event.preventDefault();
      finish(cancelId);
    }
  };
  // 오른쪽 끝이 기본 단추가 되도록 거꾸로 늘어놓는다 (Windows의 [저장] [저장 안 함] [취소] 순서는 그대로 보이게)
  buttons.forEach((label, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    if (index === defaultId) button.className = "is-primary";
    button.addEventListener("click", () => finish(index));
    actions.append(button);
  });
  box.append(actions);
  backdrop.append(box);
  backdrop.addEventListener("mousedown", (event) => {
    if (event.target === backdrop) finish(cancelId);
  });
  document.addEventListener("keydown", onKey, true);
  root().append(backdrop);
  releaseFocus = containModal(backdrop, box);
  actions.children[defaultId]?.focus();
};

/** 화면 아래에 잠깐 뜨는 알림 (문서 화면이 없을 때) */
export const showToast = (message, type = "info") => {
  const box = document.createElement("div");
  box.className = `shell-toast is-${type}`;
  box.setAttribute("role", type === "error" ? "alert" : "status");
  box.textContent = message;
  root().append(box);
  setTimeout(() => box.classList.add("is-leaving"), 4200);
  setTimeout(() => box.remove(), 4600);
};
