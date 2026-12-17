// 창 위쪽의 탭 줄 (메모장·VS Code처럼). 탭 하나가 문서 하나이고, 문서 화면은 탭마다 따로 뜬다 (main.cjs).
// 저장하지 않은 탭은 ●, 저장한 탭은 ×. ●에 마우스를 올리면 ×로 바뀌어 바로 닫을 수 있다(닫을 때 저장할지 묻는다).
// 가운데 단추로 누르면 닫고, 끌어서 순서를 바꾼다. 빈 곳을 두 번 누르거나 +를 누르면 새 탭이다.
import "../fonts.css";
import "./tabs.css";
import { ICON_PATHS } from "../../../editor/components/EditorIcon.jsx";

const api = window.wenoteTabs;
const list = document.querySelector(".tabs");

const icon = (name) => {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 24 24");
  svg.setAttribute("fill", "none");
  svg.setAttribute("stroke", "currentColor");
  svg.setAttribute("stroke-width", "1.8");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  path.setAttribute("d", ICON_PATHS[name]);
  svg.appendChild(path);
  return svg;
};

let dragId = null;

const render = ({ tabs, activeId }) => {
  list.replaceChildren();
  tabs.forEach((tab) => {
    const item = document.createElement("div");
    item.className = ["tab", tab.id === activeId && "is-active", tab.dirty && "is-dirty"].filter(Boolean).join(" ");
    item.setAttribute("role", "tab");
    item.setAttribute("aria-selected", String(tab.id === activeId));
    item.title = tab.path || tab.title;
    item.draggable = true;

    const label = document.createElement("span");
    label.className = "tab-title";
    label.textContent = tab.title;

    const close = document.createElement("button");
    close.type = "button";
    close.className = "tab-close";
    close.title = tab.dirty ? "닫기 (저장하지 않은 내용이 있어요)" : "닫기 (Ctrl+W)";
    close.setAttribute("aria-label", `${tab.title} 닫기`);
    const dot = document.createElement("span");
    dot.className = "tab-dot";
    close.append(dot, icon("x-mark"));
    close.addEventListener("click", (event) => {
      event.stopPropagation();
      api.close(tab.id);
    });

    item.append(label, close);
    item.addEventListener("mousedown", (event) => {
      if (event.button === 0 && !event.target.closest(".tab-close")) api.activate(tab.id);
    });
    // 가운데 단추로 누르면 닫는다
    item.addEventListener("auxclick", (event) => {
      if (event.button === 1) api.close(tab.id);
    });
    // 오른쪽 클릭: 다른 탭 닫기·경로 복사·위치 열기·닫은 탭 다시 열기 (탭 줄이 좁아 바깥 틀이 메뉴를 띄운다)
    item.addEventListener("contextmenu", (event) => {
      event.preventDefault();
      api.contextMenu?.(tab.id, event.clientX, event.clientY);
    });
    item.addEventListener("dragstart", (event) => {
      dragId = tab.id;
      event.dataTransfer.effectAllowed = "move";
      item.classList.add("is-dragging");
    });
    item.addEventListener("dragend", () => {
      dragId = null;
      item.classList.remove("is-dragging");
    });
    item.addEventListener("dragover", (event) => {
      if (dragId == null || dragId === tab.id) return;
      event.preventDefault();
      const rect = item.getBoundingClientRect();
      item.dataset.drop = event.clientX < rect.left + rect.width / 2 ? "before" : "after";
    });
    item.addEventListener("dragleave", () => delete item.dataset.drop);
    item.addEventListener("drop", (event) => {
      event.preventDefault();
      const side = item.dataset.drop;
      delete item.dataset.drop;
      if (dragId == null) return;
      const from = tabs.findIndex((other) => other.id === dragId);
      let to = tabs.findIndex((other) => other.id === tab.id) + (side === "after" ? 1 : 0);
      if (from < to) to -= 1;
      if (from !== to) api.move(dragId, to);
    });
    list.appendChild(item);
  });

  const add = document.createElement("button");
  add.type = "button";
  add.className = "tab-add";
  add.title = "새 탭 (Ctrl+N)";
  add.setAttribute("aria-label", "새 탭");
  add.appendChild(icon("plus"));
  add.addEventListener("click", () => api.newTab());
  list.appendChild(add);

  list.querySelector(".is-active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
};

// 탭이 없는 빈 곳을 두 번 누르면 새 탭
list.addEventListener("dblclick", (event) => {
  if (event.target === list) api.newTab();
});
// 세로 바퀴로도 탭 줄을 가로로 넘긴다
list.addEventListener("wheel", (event) => {
  if (Math.abs(event.deltaY) > Math.abs(event.deltaX)) list.scrollLeft += event.deltaY;
});

// 사이드바를 숨겼을 때만 보이는 왼쪽 끝 단추 (그 자리에서 다시 연다)
const sidebarButton = document.querySelector(".tabs-sidebar");
sidebarButton.appendChild(icon("folder"));
sidebarButton.addEventListener("click", () => api.toggleSidebar());

api.onUpdate(render);
api.ready();
