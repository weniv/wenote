// 그래프 블록 편집 화면 (코드 블록 노드 뷰 안, React 없이 DOM으로 그린다)
// 위: 도구 줄 (종류·가로축·값 칸·제목·자료). 자료는 '이 블록에 적은 자료' 또는 이 페이지에 올린 CSV 파일 —
// [CSV 올리기]로 한 번 올리면 페이지에 남아, 같은 페이지의 다른 그래프에서도 목록에서 골라 쓴다(쓰는 곳의 listFiles).
// 아래: 그래프(lib/chartBlock.js)와 접힌 '자료 보고 수정하기' 표(chartDataEditor.js, 칸마다 바로 고친다. 고칠 수 없는 화면은 '자료 보기').
// 고르거나 고치면 블록 글(설정 줄·CSV)을 바꾼다 → 함께 쓰는 사람도 같은 그래프.
import { CHART_TYPES, chartData, chartRows, decodeCsvBytes, formatChartSource, parseChartSource, parseCsvText, renderChartHtml } from "../lib/chartBlock";
import { TABLE_LIMITS, formatCsv } from "../lib/chartTable";
import { createChartDataEditor } from "./chartDataEditor";
import styles from "./EditorOverlays.module.scss";
import "./ChartBlock.scss";

const RENDER_DELAY = 250;

const element = (tag, className, attrs = {}) => {
  const el = document.createElement(tag);
  if (className) el.className = className;
  Object.entries(attrs).forEach(([key, value]) => el.setAttribute(key, value));
  return el;
};

const option = (value, label, selected) => {
  const el = element("option", null, { value });
  el.textContent = label;
  el.selected = selected;
  return el;
};

/**
 * @param {{ editor, tools: { upload: (file: File) => Promise<string>, listFiles: () => Promise<{ url: string, file_name: string }[]> },
 *   getSource: () => string, setSource: (text: string) => void }} options
 * @returns {{ dom: HTMLElement, sync: (source: string) => void, destroy: () => void }}
 */
export const createChartPanel = ({ editor, tools, getSource, setSource }) => {
  let source = null;
  let rows = [];
  let files = null;
  let timer = null;
  let renderedKey = "";
  let alive = true;
  // 표에서 고친 글은 그래프에 바로 반영한다 (고치는 지연 0.25초는 chartDataEditor.js가 맡는다)
  let fastRender = false;
  let shownEditable = null;
  let importNote = "";
  let opened = false;

  const dom = element("div", styles.chartPanel, { contenteditable: "false", "data-chart-panel": "" });
  const bar = element("div", styles.chartTools);
  const field = (label, control) => {
    const wrap = element("label", styles.chartField);
    const text = element("span");
    text.textContent = label;
    wrap.append(text, control);
    return wrap;
  };
  const typeSelect = element("select", null, { "aria-label": "그래프 종류" });
  CHART_TYPES.forEach((item) => typeSelect.append(option(item.id, item.label, false)));
  const xSelect = element("select", null, { "aria-label": "가로축 칸" });
  const yBox = element("div", styles.chartSeries, { role: "group", "aria-label": "값 칸" });
  const titleInput = element("input", null, { type: "text", placeholder: "그래프 제목", "aria-label": "그래프 제목", maxlength: "80" });
  const dataSelect = element("select", null, { "aria-label": "자료" });
  const fileInput = element("input", null, { type: "file", accept: ".csv,.tsv,text/csv,text/tab-separated-values", hidden: "" });
  const uploadButton = element("button", styles.chartUpload, { type: "button" });
  // 올려 둘 곳이 없는 화면(wenote 앱)은 CSV를 이 블록 글 안으로 가져온다: 문서 하나에 자료까지 들어 있어 옮겨도 그대로다
  const inlineOnly = tools.canUpload?.() === false;
  uploadButton.textContent = inlineOnly ? "CSV 가져오기" : "CSV 올리기";
  const status = element("span", styles.chartStatus, { role: "status" });
  bar.append(field("종류", typeSelect), field("가로축", xSelect), field("값", yBox), field("제목", titleInput), ...(inlineOnly ? [] : [field("자료", dataSelect)]), uploadButton, fileInput, status);
  const figure = element("div", "chart-block");
  const data = element("details", "chart-data");
  const summary = element("summary");
  summary.textContent = "자료 보기";
  data.append(summary);
  dom.append(bar, figure, data);

  const current = () => parseChartSource(getSource());
  const write = (change) => {
    const parsed = current();
    const next = change(parsed);
    if (next) setSource(formatChartSource(next));
  };

  // 올린 CSV의 자료를 이 블록 글로 옮겨 적는다 (그 뒤로는 표에서 고친다). 그래프가 쓰는 앞 500줄까지만
  const importRows = () => {
    const kept = rows.slice(0, TABLE_LIMITS.rows + 1);
    if (kept.length < rows.length) importNote = `그래프가 쓰는 앞 ${TABLE_LIMITS.rows}줄만 가져왔어요.`;
    write(({ config }) => ({ config: { ...config, data: "" }, csv: formatCsv(kept) }));
  };
  const dataEditor = createChartDataEditor({
    getSource,
    setSource: (text) => {
      fastRender = true;
      setSource(text);
    },
    importToBlock: importRows,
  });
  data.append(dataEditor.dom);

  const fillFiles = () => {
    const { config } = current();
    dataSelect.replaceChildren(option("", "이 블록에 적은 자료", !config.data));
    const list = files || [];
    list.forEach((file) => dataSelect.append(option(file.url, file.file_name, file.url === config.data)));
    if (config.data && !list.some((file) => file.url === config.data)) dataSelect.append(option(config.data, "올린 CSV 파일", true));
  };
  const loadFiles = async () => {
    try {
      files = (await tools.listFiles()) || [];
    } catch {
      files = files || [];
    }
    if (alive) fillFiles();
  };

  const fillControls = (config) => {
    typeSelect.value = config.type;
    const headers = rows[0] || [];
    const shown = chartData(rows, config);
    xSelect.replaceChildren(...headers.map((name) => option(name, name, name === shown.x)));
    yBox.replaceChildren(
      ...headers
        .filter((name) => name !== shown.x)
        .map((name) => {
          const label = element("label");
          const box = element("input", null, { type: "checkbox" });
          box.checked = shown.y.includes(name);
          box.addEventListener("change", () =>
            write(({ config: now, csv }) => {
              const picked = chartData(rows, now).y;
              const y = box.checked ? [...picked, name] : picked.filter((item) => item !== name);
              return { config: { ...now, y: headers.filter((item) => y.includes(item)) }, csv };
            })
          );
          const text = element("span");
          text.textContent = name;
          label.append(box, text);
          return label;
        })
    );
    if (document.activeElement !== titleInput) titleInput.value = config.title;
    fillFiles();
  };

  const render = async () => {
    const text = getSource();
    try {
      const loaded = await chartRows(text);
      if (!alive || text !== getSource()) return;
      rows = loaded.rows;
      const editable = editor.isEditable;
      const width = figure.clientWidth || 640;
      const key = `${text}|${Math.round(width)}|${editable}`;
      if (key === renderedKey) return;
      renderedKey = key;
      const result = renderChartHtml(loaded, { width });
      // 이 블록에 적은 자료가 모자라면 표에서 적으라고 안내한다 (고칠 수 있는 화면에서만)
      const inBlock = editable && !loaded.config.data;
      const message = inBlock && rows.length < 2 ? "자료가 없어요. 아래 '자료 보고 수정하기'를 펴서 적거나, CSV를 올려 주세요." : result.message;
      figure.innerHTML = result.ok ? result.html : `<p class="chart-message">${message}</p>`;
      summary.textContent = editable ? "자료 보고 수정하기" : "자료 보기";
      data.toggleAttribute("data-editing", editable);
      dataEditor.update({ rows, config: loaded.config, editable });
      // 이 블록에 적은 자료가 비어 있으면 표를 바로 펴 준다 (고칠 수 있는 화면에서 한 번만)
      if (inBlock && rows.length < 2 && !opened) {
        opened = true;
        data.open = true;
      }
      data.hidden = !rows.length && !inBlock;
      fillControls(loaded.config);
      status.textContent = importNote;
      importNote = "";
    } catch (error) {
      if (!alive) return;
      figure.innerHTML = "";
      status.textContent = error?.message || "그래프를 그리지 못했어요.";
    }
  };

  typeSelect.addEventListener("change", () => write(({ config, csv }) => ({ config: { ...config, type: typeSelect.value }, csv })));
  xSelect.addEventListener("change", () =>
    write(({ config, csv }) => ({ config: { ...config, x: xSelect.value, y: config.y.filter((name) => name !== xSelect.value) }, csv }))
  );
  titleInput.addEventListener("change", () => write(({ config, csv }) => ({ config: { ...config, title: titleInput.value.trim() }, csv })));
  titleInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) titleInput.blur();
  });
  dataSelect.addEventListener("focus", () => files === null && loadFiles());
  dataSelect.addEventListener("change", () => {
    const url = dataSelect.value;
    // 파일 → 이 블록: 지금 받은 자료를 글로 옮겨 적는다 (그 뒤로는 표에서 고친다)
    if (!url) {
      importRows();
      return;
    }
    write(({ config }) => ({ config: { ...config, data: url, x: "", y: [] }, csv: "" }));
  });
  uploadButton.addEventListener("mousedown", (event) => event.preventDefault());
  uploadButton.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", async () => {
    const file = fileInput.files?.[0];
    fileInput.value = "";
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      status.textContent = "CSV는 5MB까지 올릴 수 있어요.";
      return;
    }
    if (inlineOnly) {
      try {
        const imported = parseCsvText(decodeCsvBytes(new Uint8Array(await file.arrayBuffer())));
        if (imported.length < 2) throw new Error("CSV에서 자료를 읽지 못했어요. 첫 줄은 칸 이름이어야 해요.");
        const kept = imported.slice(0, TABLE_LIMITS.rows + 1);
        importNote = kept.length < imported.length ? `그래프가 쓰는 앞 ${TABLE_LIMITS.rows}줄만 가져왔어요.` : "가져왔어요. 아래 표에서 고칠 수 있어요.";
        write(({ config }) => ({ config: { ...config, data: "", x: "", y: [] }, csv: formatCsv(kept) }));
      } catch (error) {
        status.textContent = error?.message || "가져오지 못했어요.";
      }
      return;
    }
    status.textContent = "올리는 중…";
    uploadButton.disabled = true;
    try {
      const url = await tools.upload(file);
      if (!alive) return;
      files = null;
      // 새 자료는 첫 칸을 가로축, 숫자 칸을 값으로 (도구 줄에서 바꾼다)
      write(({ config }) => ({ config: { ...config, data: url, x: "", y: [] }, csv: "" }));
      loadFiles();
      status.textContent = "올렸어요. 이 페이지의 다른 그래프에서도 '자료'에서 고를 수 있어요.";
    } catch (error) {
      status.textContent = error?.detail || error?.message || "올리지 못했어요.";
    } finally {
      uploadButton.disabled = false;
    }
  });

  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(render, RENDER_DELAY);
  }) : null;
  observer?.observe(figure);

  // 고칠 수 있는지가 바뀌면(읽기 전용으로 바뀜 등) 글이 같아도 표를 다시 맞춘다. 노드 뷰는 글이 바뀔 때만 sync를 받는다
  let listening = false;
  const onEditableChange = () => {
    if (alive && shownEditable !== null && editor.isEditable !== shownEditable) panel.sync(getSource());
  };
  const panel = {
    dom,
    sync: (next) => {
      // 그래프 블록으로 쓰일 때(sync가 올 때)부터 듣는다. 그래프가 아닌 코드 블록은 듣지 않는다
      if (!listening) {
        listening = true;
        editor.on?.("update", onEditableChange);
      }
      const editable = editor.isEditable;
      bar.hidden = !editable;
      // 고칠 수 있는지가 바뀌면 표 모양도 바꿔야 하니 글이 같아도 다시 그린다
      if (editable !== shownEditable) {
        shownEditable = editable;
        source = null;
      }
      if (next === source) return;
      source = next;
      clearTimeout(timer);
      timer = setTimeout(render, fastRender ? 0 : RENDER_DELAY);
      fastRender = false;
    },
    destroy: () => {
      alive = false;
      clearTimeout(timer);
      dataEditor.destroy();
      observer?.disconnect();
      editor.off?.("update", onEditableChange);
    },
  };
  return panel;
};
