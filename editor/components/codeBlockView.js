// 코드 블록 편집 화면 (ProseMirror 노드 뷰, React 없이 DOM으로 그린다)
//
// - 위쪽 머리줄 왼쪽에 언어 버튼을 둔다. 누르면 검색창이 있는 언어 목록이 열리고, 저장할 때 ```언어 로 쓴다.
// - 머리줄 오른쪽에 코드 복사 버튼을 둔다.
// - 언어가 mermaid이면 코드 아래에 다이어그램 미리보기를 붙인다. 머리줄의 [코드+그림 | 그림만 | 코드만]으로 보는 방식을 고른다
//   (블록마다, 화면에서만. 문서·마크다운에는 남기지 않아 함께 쓰는 사람의 화면은 바뀌지 않는다).
// - htmlPreview를 켠 화면은 HTML에도 [코드+미리보기 | 미리보기만 | 코드만]과 별도 프레임을 붙인다.
// - chartTools를 받은 화면은 언어가 chart인 블록을 그래프로 그리고(lib/chartBlock.js), 종류·가로축·값 칸·제목·자료(CSV 올리기,
//   이 페이지에 올린 CSV 다시 고르기)를 고르는 도구 줄을 붙인다. 고르면 블록 글(설정 줄)을 바꾼다. 처음 보기는 '그래프만'.
// - codeRunner(호스트가 넘기는 실행기, lib/codeRun.js)를 받은 화면은 그 실행기가 다루는 언어에 [실행] 단추와 결과 칸을 붙인다.
//   결과는 화면에만 그리고 문서에는 남기지 않는다. 읽기 전용이어도 실행할 수 있다.
// React 노드 뷰는 화면에 늦게 붙어서, 코드 블록을 새로 만든 직후 커서가 아래 문단으로 빠지는 문제가 있었다.
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { renderMermaidSvg } from "./host";
import { createHtmlPreview } from "./htmlPreview";
import { createChartPanel } from "./chartPanel";
import { spliceRange } from "../lib/chartTable";
import { ICON_PATHS } from "./EditorIcon";
import { codeLanguageLabel, codeLanguageName, filterCodeLanguages, findCodeLanguage, languageAfterPick } from "../lib/codeLanguages";
import { htmlPlayCss } from "../lib/htmlPlay";
import { createCodeRunSlot, isCodeRunner } from "../lib/codeRun";
import styles from "./EditorOverlays.module.scss";
import { visibleBottom } from "./menuPlace";

const MERMAID_DELAY = 400;
const COPIED_DELAY = 1500;
// 언어 목록을 아래로 펼칠 때 화면 아래쪽에 남길 자리 (앱의 상태 막대 등)
const MENU_BOTTOM_SPACE = 56;
// Mermaid 블록을 보는 방식: 코드와 그림 / 그림만 / 코드만
const MERMAID_VIEWS = [
  { id: "both", label: "코드+그림", title: "코드와 그림을 함께 보기" },
  { id: "preview", label: "그림만", title: "그림만 보기 (코드를 고치려면 '코드+그림'이나 '코드만')" },
  { id: "code", label: "코드만", title: "코드만 보기 (그림을 그리지 않는다)" },
];
const CHART_VIEWS = [
  { id: "both", label: "그래프+자료 글", title: "그래프와 설정·자료 글을 함께 보기" },
  { id: "preview", label: "그래프만", title: "그래프만 보기" },
  { id: "code", label: "자료 글만", title: "설정·자료 글만 보기" },
];
const HTML_VIEWS = [
  { id: "both", label: "코드+미리보기", title: "코드와 미리보기를 함께 보기" },
  { id: "preview", label: "미리보기만", title: "미리보기만 보기" },
  { id: "code", label: "코드만", title: "코드만 보기" },
];

const element = (tag, className, attrs = {}) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value));
  return el;
};

const SVG_NS = "http://www.w3.org/2000/svg";
// [실행] 단추 아이콘 (Heroicons play·stop)
const RUN_ICON_PATHS = {
  play: "M5.25 5.653c0-.856.917-1.398 1.667-.986l11.54 6.347a1.125 1.125 0 0 1 0 1.972l-11.54 6.347a1.125 1.125 0 0 1-1.667-.986V5.653Z",
  stop: ICON_PATHS.stop,
};
// Heroicons 아이콘 (EditorIcon과 같은 모양)
const icon = (name) => {
  const svg = document.createElementNS(SVG_NS, "svg");
  Object.entries({ viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", "stroke-width": "1.5", "aria-hidden": "true" }).forEach(
    ([key, value]) => svg.setAttribute(key, value)
  );
  svg.classList.add(styles.codeIcon);
  const path = document.createElementNS(SVG_NS, "path");
  path.setAttribute("stroke-linecap", "round");
  path.setAttribute("stroke-linejoin", "round");
  path.setAttribute("d", RUN_ICON_PATHS[name] || ICON_PATHS[name]);
  svg.append(path);
  return svg;
};

/**
 * @param {{ mermaidPreview: boolean, htmlPreview?: boolean, htmlPreviewRemote?: "auto"|"ask", codeRunner?: object|null, chartTools?: object|null }} options
 *   htmlPreviewRemote: HTML 미리보기가 바깥 주소의 그림·서식을 여는 방식 (components/htmlPreview.js). 기본 "auto".
 *   chartTools: 그래프 블록 도구 { upload(file) → 주소, listFiles() → [{ url, file_name }] }. 없으면 chart도 코드로만 보인다.
 *   codeRunner: 코드 실행기 (lib/codeRun.js의 모양). 없으면 [실행] 단추를 만들지 않는다.
 * @returns Tiptap addNodeView에 넘길 함수
 */
export const createCodeBlockView =
  ({ mermaidPreview, htmlPreview = false, htmlPreviewRemote = "auto", codeRunner = null, chartTools = null }) =>
  ({ node, editor, getPos }) => {
    let current = node;
    let renderTimer = null;
    let copiedTimer = null;
    let renderedSource = null;
    let items = [];
    let activeIndex = 0;
    // 그래프 블록은 처음에 그래프만 보인다 (설정·자료 글은 보기 단추로 연다)
    let previewView = chartTools && node.attrs.language === "chart" ? "preview" : "both";
    // HTML 미리보기가 보이는 중인지, 그때 함께 그린 같은 상자의 css (htmlPlay)
    let htmlShown = false;
    let playCss = "";
    let destroyed = false;

    const dom = element("div", styles.codeBlock);
    const header = element("div", styles.codeHeader, { contenteditable: "false" });
    const languageButton = element("button", styles.codeLanguageButton, {
      type: "button",
      "aria-haspopup": "listbox",
      "aria-expanded": "false",
      title: "코드 언어 바꾸기",
    });
    const languageName = element("span");
    languageButton.append(languageName, icon("chevron-down"));
    const copyButton = element("button", styles.codeCopyButton, { type: "button", title: "코드 복사" });
    const copyLabel = element("span");
    copyButton.append(icon("document-duplicate"), copyLabel);
    const viewSwitch = element("div", styles.mermaidViewSwitch, { role: "group", "aria-label": "Mermaid 보기 방식" });
    const viewButtons = MERMAID_VIEWS.map((view) => {
      const button = element("button", styles.mermaidViewButton, { type: "button", title: view.title, "aria-pressed": "false" });
      button.textContent = view.label;
      // 누를 때 편집기 선택이 움직이지 않게 한다
      button.addEventListener("mousedown", (event) => event.preventDefault());
      button.addEventListener("click", () => setPreviewView(view.id));
      viewSwitch.append(button);
      return button;
    });
    const tools = element("div", styles.codeTools);
    tools.append(viewSwitch, copyButton);
    // [실행]·[중지]와 결과 칸: 실행기를 받은 화면에서만 만든다
    const runner = isCodeRunner(codeRunner) ? codeRunner : null;
    const runButton = runner ? element("button", styles.codeRunButton, { type: "button" }) : null;
    const runPanel = runner ? element("div", styles.codeRunPanel, { contenteditable: "false", "data-code-run-panel": "" }) : null;
    let runLabel = "";
    const showRunState = ({ language, busy }) => {
      if (!runButton) return;
      runButton.hidden = !language;
      runLabel = codeLanguageName(language);
      runButton.replaceChildren(icon(busy ? "stop" : "play"), document.createTextNode(busy ? "중지" : "실행"));
      runButton.classList.toggle(styles.codeRunStop, busy);
      runButton.setAttribute("aria-label", busy ? `${runLabel} 실행 중지` : `${runLabel} 코드 실행`);
      runButton.title = busy ? "실행 중지" : "코드 실행";
      if (language) dom.dataset.codeRun = busy ? "busy" : "ready";
      else delete dom.dataset.codeRun;
    };
    const runSlot = runner ? createCodeRunSlot(runner, { panel: runPanel, onState: showRunState }) : null;
    if (runButton) {
      runButton.hidden = true;
      // 누를 때 편집기 선택이 움직이지 않게 한다
      runButton.addEventListener("mousedown", (event) => event.preventDefault());
      runButton.addEventListener("click", () => runSlot.toggle());
      tools.append(runButton);
    }

    const menu = element("div", `${styles.popover} ${styles.codeLanguageMenu}`);
    menu.hidden = true;
    const searchRow = element("label", styles.codeLanguageSearch);
    const search = element("input", null, {
      type: "text",
      placeholder: "언어 검색",
      "aria-label": "언어 검색",
      spellcheck: "false",
      autocomplete: "off",
    });
    searchRow.append(icon("magnifying-glass"), search);
    const list = element("div", styles.codeLanguageList, { role: "listbox", "aria-label": "코드 언어" });
    menu.append(searchRow, list);
    header.append(languageButton, tools, menu);

    const pre = element("pre");
    const code = element("code");
    pre.append(code);
    const preview = element("div", styles.mermaidPreview, { contenteditable: "false", "data-mermaid-preview": "" });
    const previewLabel = element("span", styles.mermaidLabel, { "data-mermaid-label": "" });
    previewLabel.textContent = "미리보기";
    const diagram = element("div", "mermaid-wrapper");
    const error = element("p", styles.mermaidError);
    preview.append(previewLabel, diagram, error);
    dom.append(header, pre);
    if (runPanel) dom.append(runPanel);
    dom.append(preview);
    // HTML은 위룸 등 요청한 화면에서만 켠다. 문서에는 코드만 저장한다.
    // htmlPreviewRemote "ask": 바깥 주소의 그림·서식은 사람이 [불러오기]를 누른 뒤에만 연다 (함께 쓰는 문서용)
    const remoteNotice = htmlPreview && htmlPreviewRemote === "ask" ? element("p", styles.htmlRemoteNotice, { "data-html-remote": "", hidden: "" }) : null;
    const remoteText = remoteNotice ? element("span") : null;
    const remoteButton = remoteNotice ? element("button", styles.htmlRemoteButton, { type: "button" }) : null;
    const html = htmlPreview
      ? createHtmlPreview({
          remote: htmlPreviewRemote,
          onRemoteChange: ({ blocked, hosts }) => {
            if (!remoteNotice) return;
            remoteNotice.hidden = !blocked;
            const where = hosts.length ? `(${hosts[0]}${hosts.length > 1 ? ` 외 ${hosts.length - 1}곳` : ""})` : "";
            if (blocked) remoteText.textContent = `바깥 주소${where}의 그림·서식은 불러오지 않았어요.`;
          },
        })
      : null;
    const htmlPanel = html ? element("div", styles.htmlPreview, { contenteditable: "false", "data-html-preview": "" }) : null;
    if (htmlPanel) {
      const label = element("span", styles.mermaidLabel);
      label.textContent = "미리보기";
      htmlPanel.append(label, html.dom);
      if (remoteNotice) {
        remoteButton.textContent = "불러오기";
        remoteButton.title = "이 미리보기에 든 바깥 주소의 그림·서식을 불러와요";
        // 단추를 눌러도 편집기 커서·선택이 바뀌지 않게
        remoteButton.addEventListener("mousedown", (event) => event.preventDefault());
        remoteButton.addEventListener("click", () => html.allowRemote());
        remoteNotice.append(remoteText, remoteButton);
        htmlPanel.append(remoteNotice);
      }
      dom.append(htmlPanel);
    }

    const position = () => (typeof getPos === "function" ? getPos() : null);
    const playCssNow = () => {
      try {
        return htmlPlayCss(editor.state.doc, position());
      } catch {
        return "";
      }
    };

    // 그래프 블록: 도구 줄·자료 표에서 고르면 블록 글을 바꾼다 (되돌리기로 돌아간다).
    // 달라진 곳만 고쳐서, 함께 쓰는 사람이 같은 블록의 다른 곳을 동시에 고쳐도 글이 겹쳐 쌓이지 않는다
    const chart = chartTools
      ? createChartPanel({
          editor,
          tools: chartTools,
          getSource: () => current.textContent,
          setSource: (text) => {
            const pos = position();
            if (typeof pos !== "number" || !editor.isEditable) return;
            const change = spliceRange(current.textContent, text);
            if (!change) return;
            const tr = editor.state.tr;
            if (change.insert) tr.replaceWith(pos + 1 + change.from, pos + 1 + change.to, editor.state.schema.text(change.insert));
            else tr.delete(pos + 1 + change.from, pos + 1 + change.to);
            editor.view.dispatch(tr);
          },
        })
      : null;
    if (chart) dom.append(chart.dom);

    // 쪽 윤곽은 그림을 그린 Mermaid 코드 블록을 인쇄처럼 그림만 보인다 (data-mermaid="ready", desktop.css).
    // 그림을 누르면 코드 끝으로 커서를 옮겨 코드를 펼친다.
    // '그림만'에서는 그림을 눌러도 코드를 펼치지 않는다 (코드는 보기 단추로 연다)
    preview.addEventListener("mousedown", (event) => {
      if (previewView === "preview") return;
      if (dom.dataset.mermaid !== "ready" || dom.hasAttribute("data-cursor-inside") || !editor.isEditable) return;
      const pos = position();
      if (typeof pos !== "number") return;
      event.preventDefault();
      editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, pos + current.nodeSize - 1)));
      editor.view.focus();
    });

    // 언어를 고르면 코드 끝으로 커서를 돌려보낸다
    const commitLanguage = (next) => {
      const pos = position();
      closeMenu();
      if (typeof pos !== "number") return;
      const tr = editor.state.tr;
      const language = current.attrs.language || null;
      const same = next === language || (next && findCodeLanguage(language)?.id === next);
      // 교재 실행 블록(python-exec)은 실행할 수 있는 다른 언어로 바꿔도 -exec를 남긴다 (codeLanguages.js languageAfterPick)
      if (!same) tr.setNodeMarkup(pos, undefined, { ...current.attrs, language: languageAfterPick(language, next) });
      tr.setSelection(TextSelection.create(tr.doc, pos + current.nodeSize - 1));
      editor.view.dispatch(tr);
      editor.view.focus();
    };

    // 목록을 닫고 편집기로 돌아간다 (선택은 그대로)
    const returnToEditor = () => {
      closeMenu();
      editor.view.focus();
    };

    const renderList = () => {
      list.replaceChildren();
      const selected = current.attrs.language || null;
      items.forEach((item, index) => {
        const option = element("button", styles.codeLanguageOption, { type: "button", role: "option" });
        const label = element("span");
        label.textContent = item.custom ? `"${item.label}" 그대로 쓰기` : item.label;
        option.append(label);
        const isSelected = item.id === selected || (item.id && findCodeLanguage(selected)?.id === item.id);
        if (isSelected) option.append(icon("check"));
        option.setAttribute("aria-selected", String(index === activeIndex));
        if (index === activeIndex) option.classList.add(styles.codeLanguageActive);
        option.addEventListener("mousemove", () => setActive(index, false));
        option.addEventListener("click", () => commitLanguage(item.id));
        list.append(option);
      });
      if (!items.length) {
        const empty = element("p", styles.empty);
        empty.textContent = "맞는 언어가 없어요";
        list.append(empty);
      }
    };

    const setActive = (index, scroll = true) => {
      if (index === activeIndex || !items.length) return;
      list.children[activeIndex]?.classList.remove(styles.codeLanguageActive);
      list.children[activeIndex]?.setAttribute("aria-selected", "false");
      activeIndex = (index + items.length) % items.length;
      const option = list.children[activeIndex];
      option?.classList.add(styles.codeLanguageActive);
      option?.setAttribute("aria-selected", "true");
      if (scroll) scrollToOption(option);
    };

    // 목록 안에서만 움직인다 (scrollIntoView는 문서 전체까지 굴린다)
    function scrollToOption(option) {
      if (!option) return;
      const top = option.offsetTop - list.offsetTop;
      if (top < list.scrollTop) list.scrollTop = top;
      else if (top + option.offsetHeight > list.scrollTop + list.clientHeight) list.scrollTop = top + option.offsetHeight - list.clientHeight;
    }

    const filter = () => {
      items = filterCodeLanguages(search.value);
      const selected = current.attrs.language || null;
      // 검색어가 없으면 지금 언어에, 있으면 첫 결과에 둔다
      const selectedIndex = items.findIndex((item) => item.id === selected || (item.id && findCodeLanguage(selected)?.id === item.id));
      activeIndex = !search.value.trim() && selectedIndex >= 0 ? selectedIndex : 0;
      renderList();
      scrollToOption(list.children[activeIndex]);
    };

    // 아래에 자리가 모자라고 위가 더 넓으면 위로 펼친다
    const placeMenu = () => {
      menu.classList.remove(styles.codeLanguageMenuUp);
      const anchor = languageButton.getBoundingClientRect();
      const below = visibleBottom() - MENU_BOTTOM_SPACE - anchor.bottom;
      if (menu.offsetHeight > below && anchor.top > below) menu.classList.add(styles.codeLanguageMenuUp);
    };

    const onOutsideDown = (event) => {
      if (!header.contains(event.target)) closeMenu();
    };

    const openMenu = () => {
      if (!editor.isEditable) return;
      search.value = "";
      menu.hidden = false;
      languageButton.setAttribute("aria-expanded", "true");
      dom.classList.add(styles.codeMenuOpen);
      filter();
      placeMenu();
      search.focus({ preventScroll: true });
      document.addEventListener("mousedown", onOutsideDown, true);
    };

    function closeMenu() {
      if (menu.hidden) return;
      menu.hidden = true;
      languageButton.setAttribute("aria-expanded", "false");
      dom.classList.remove(styles.codeMenuOpen);
      document.removeEventListener("mousedown", onOutsideDown, true);
    }

    // 버튼을 누를 때 편집기 선택이 움직이지 않게 한다
    languageButton.addEventListener("mousedown", (event) => event.preventDefault());
    languageButton.addEventListener("click", () => (menu.hidden ? openMenu() : returnToEditor()));
    search.addEventListener("input", filter);
    search.addEventListener("keydown", (event) => {
      if (event.isComposing) return;
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        setActive(activeIndex + (event.key === "ArrowDown" ? 1 : -1));
      } else if (event.key === "Enter") {
        event.preventDefault();
        if (items[activeIndex]) commitLanguage(items[activeIndex].id);
      } else if (event.key === "Escape") {
        event.preventDefault();
        returnToEditor();
      } else if (event.key === "Tab") {
        event.preventDefault();
        returnToEditor();
      }
    });

    copyButton.addEventListener("mousedown", (event) => event.preventDefault());
    copyButton.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(current.textContent);
        copyLabel.textContent = "복사됨";
        copyButton.classList.add(styles.codeCopied);
        clearTimeout(copiedTimer);
        copiedTimer = setTimeout(() => {
          copyLabel.textContent = "";
          copyButton.classList.remove(styles.codeCopied);
        }, COPIED_DELAY);
      } catch {
        copyLabel.textContent = "복사하지 못했어요";
      }
    });

    const renderMermaid = async (source) => {
      if (source === renderedSource) return;
      renderedSource = source;
      if (!source.trim()) {
        diagram.innerHTML = "";
        error.textContent = "";
        delete dom.dataset.mermaid;
        return;
      }
      // 쓰는 곳이 테마를 직접 골랐으면(<html data-color-theme="light|dark">, 위룸 보기 설정) 그것, 아니면 시스템 설정
      const forced = document.documentElement.getAttribute("data-color-theme");
      const dark = forced === "dark" || (forced !== "light" && window.matchMedia?.("(prefers-color-scheme: dark)").matches);
      try {
        const svg = await renderMermaidSvg(source, dark ? "dark" : "default");
        if (renderedSource !== source) return;
        diagram.innerHTML = svg;
        error.textContent = "";
        dom.dataset.mermaid = "ready";
      } catch (renderError) {
        // 문법이 틀리면 마지막으로 그린 그림을 두고 오류만 보여준다 (쪽 윤곽에서도 코드를 펼쳐 둔다)
        if (renderedSource === source) {
          delete dom.dataset.mermaid;
          error.textContent = `그리지 못했어요: ${String(renderError?.message || renderError).split("\n")[0]}`;
        }
      }
    };

    // 미리보기만 고를 때 커서가 코드 안에 있으면 블록 밖으로 옮긴다.
    function setPreviewView(view) {
      previewView = view;
      if (view === "preview") {
        const pos = position();
        const { from } = editor.state.selection;
        if (typeof pos === "number" && from > pos && from < pos + current.nodeSize) {
          const after = editor.state.doc.resolve(Math.min(pos + current.nodeSize, editor.state.doc.content.size));
          let selection = TextSelection.near(after);
          // 마지막 블록 뒤에는 글자 커서를 둘 자리가 없을 수 있다. 문서를 바꾸지 않고 블록을 고른다.
          if (selection.from > pos && selection.from < pos + current.nodeSize) selection = NodeSelection.create(editor.state.doc, pos);
          editor.view.dispatch(editor.state.tr.setSelection(selection));
        }
      }
      sync(current);
    }

    const sync = (next) => {
      const language = next.attrs.language || "";
      languageName.textContent = codeLanguageLabel(language);
      languageButton.disabled = !editor.isEditable;
      code.className = language ? `language-${language}` : "";
      const isMermaid = mermaidPreview && language === "mermaid";
      const isHtml = Boolean(html) && findCodeLanguage(language)?.id === "html";
      const isChart = Boolean(chart) && language === "chart";
      const showPreview = isMermaid && previewView !== "code";
      const showHtml = isHtml && previewView !== "code";
      const showChart = isChart && previewView !== "code";
      viewSwitch.hidden = !isMermaid && !isHtml && !isChart;
      viewSwitch.setAttribute("aria-label", isChart ? "그래프 보기 방식" : isHtml ? "HTML 보기 방식" : "Mermaid 보기 방식");
      const views = isChart ? CHART_VIEWS : isHtml ? HTML_VIEWS : MERMAID_VIEWS;
      viewButtons.forEach((button, index) => {
        button.textContent = views[index].label;
        button.title = views[index].title;
        button.setAttribute("aria-pressed", String(views[index].id === previewView));
      });
      if (isMermaid) dom.dataset.mermaidView = previewView;
      else delete dom.dataset.mermaidView;
      // 그래프도 HTML 미리보기와 같은 머리줄·'그래프만'일 때 글 숨기기를 쓴다
      if (isHtml || isChart) dom.dataset.htmlView = previewView;
      else delete dom.dataset.htmlView;
      if (chart) {
        chart.dom.hidden = !showChart;
        if (showChart) chart.sync(next.textContent);
      }
      preview.hidden = !showPreview;
      if (htmlPanel) {
        htmlPanel.hidden = !showHtml;
        if (!showHtml) html.clear();
      }
      if (!showPreview) {
        delete dom.dataset.mermaid;
        renderedSource = null;
      }
      runSlot?.sync({ language, code: next.textContent });
      clearTimeout(renderTimer);
      htmlShown = showHtml;
      if (showPreview) renderTimer = setTimeout(() => renderMermaid(next.textContent), MERMAID_DELAY);
      else if (showHtml) {
        // 처음 그릴 때는 편집기 화면이 아직 없을 수 있어 css는 그리는 때 읽는다
        renderTimer = setTimeout(() => {
          playCss = playCssNow();
          html.render(next.textContent, playCss);
        }, MERMAID_DELAY);
      }
    };
    sync(node);

    // 교재 HTML 실습 상자(:::div{.htmlPlay}) 안의 html 코드 블록은 같은 상자의 css 코드 블록도 함께 그린다 (lib/htmlPlay.js).
    // css 블록은 이 블록이 바뀌지 않아도 바뀌므로 문서가 바뀔 때마다 그 글만 다시 본다.
    const onEditorUpdate = () => {
      if (!htmlShown || destroyed) return;
      const css = playCssNow();
      if (css === playCss) return;
      playCss = css;
      clearTimeout(renderTimer);
      renderTimer = setTimeout(() => html?.render(current.textContent, playCss), MERMAID_DELAY);
    };
    if (html) editor.on("update", onEditorUpdate);

    return {
      dom,
      contentDOM: code,
      update: (next) => {
        if (next.type !== current.type) return false;
        current = next;
        sync(next);
        return true;
      },
      // 머리줄(언어 목록 포함)·미리보기 안의 입력은 편집기가 처리하지 않는다
      stopEvent: (event) =>
        header.contains(event.target) ||
        preview.contains(event.target) ||
        Boolean(htmlPanel?.contains(event.target)) ||
        Boolean(chart?.dom.contains(event.target)) ||
        Boolean(runPanel?.contains(event.target)),
      ignoreMutation: (mutation) => {
        if (mutation.type === "selection") return false;
        if (mutation.type === "attributes" && (mutation.target === code || mutation.target === dom)) return true;
        return !code.contains(mutation.target);
      },
      destroy: () => {
        destroyed = true;
        if (html) editor.off("update", onEditorUpdate);
        clearTimeout(renderTimer);
        clearTimeout(copiedTimer);
        renderedSource = null;
        html?.destroy();
        chart?.destroy();
        runSlot?.destroy();
        document.removeEventListener("mousedown", onOutsideDown, true);
      },
    };
  };
