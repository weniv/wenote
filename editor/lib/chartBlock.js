// 그래프 블록: 언어가 chart인 코드 블록을 그래프로 그린다 (막대·가로 막대·누적 막대·선·영역·산점도·원·도넛).
//
//   ```chart
//   type: bar
//   title: 월별 매출
//   x: 월
//   y: 매출, 비용
//   data: https://…/매출.csv        ← 올린 CSV (없으면 아래 빈 줄 뒤의 CSV를 쓴다)
//
//   월,매출,비용
//   1월,100,80
//   ```
//
// 문서에는 이 글자만 남는다(함께 쓰는 사람·공개 화면·내보내기 모두 같은 글). 그림은 화면이 그때마다 그린다.
// DOM 없이 SVG 글자를 만든다 (편집기 노드 뷰·위룸 읽기 화면이 같이 쓴다). 색은 dataviz 기본 팔레트(8색, 고정 순서, 밝음·어두움 검증).

import { canAutoLoad } from "./assetTrust";

export const CHART_TYPES = [
  { id: "bar", label: "막대" },
  { id: "hbar", label: "가로 막대" },
  { id: "stack", label: "누적 막대" },
  { id: "line", label: "선" },
  { id: "area", label: "영역" },
  { id: "scatter", label: "산점도" },
  { id: "pie", label: "원" },
  { id: "donut", label: "도넛" },
];
const TYPE_IDS = new Set(CHART_TYPES.map((item) => item.id));
// 색은 쓰는 곳의 변수(--chart-1…8, 밝음·어두움)를 쓰고, 없으면 밝은 색
const FALLBACK = ["#2a78d6", "#eb6834", "#1baf7a", "#eda100", "#e87ba4", "#008300", "#4a3aa7", "#e34948"];
export const seriesColor = (index) => `var(--chart-${(index % 8) + 1}, ${FALLBACK[index % 8]})`;
const MAX_SERIES = 8;
const MAX_POINTS = 500;

/** 그래프 블록 글 → { config: { type, title, x, y: [], data }, csv } */
export const parseChartSource = (source) => {
  const text = String(source || "").replace(/\r\n?/g, "\n");
  const lines = text.split("\n");
  const config = { type: "bar", title: "", x: "", y: [], data: "" };
  let at = 0;
  for (; at < lines.length; at += 1) {
    const line = lines[at];
    if (!line.trim()) {
      at += 1;
      break;
    }
    const match = line.match(/^([a-z]+)\s*:\s*(.*)$/i);
    if (!match) break;
    const [, key, value] = match;
    const name = key.toLowerCase();
    if (name === "type") config.type = TYPE_IDS.has(value.trim()) ? value.trim() : "bar";
    else if (name === "y") config.y = value.split(",").map((item) => item.trim()).filter(Boolean);
    else if (name in config) config[name] = value.trim();
  }
  return { config, csv: lines.slice(at).join("\n").trim() };
};

/** { config, csv } → 그래프 블록 글 */
export const formatChartSource = ({ config, csv = "" }) => {
  const head = [`type: ${config.type || "bar"}`];
  if (config.title) head.push(`title: ${config.title}`);
  if (config.x) head.push(`x: ${config.x}`);
  if (config.y?.length) head.push(`y: ${config.y.join(", ")}`);
  if (config.data) head.push(`data: ${config.data}`);
  return `${head.join("\n")}\n\n${config.data ? "" : String(csv || "").trim()}`.trimEnd();
};

/** 처음 넣는 그래프 (예시 자료) */
export const SAMPLE_CHART = formatChartSource({
  config: { type: "bar", title: "월별 매출", x: "월", y: ["매출", "비용"] },
  csv: "월,매출,비용\n1월,120,80\n2월,150,95\n3월,170,110\n4월,140,90",
});

/**
 * 구분자로 나눈 글 → 줄들 (따옴표·구분자·줄바꿈 든 칸도). 칸 앞뒤 공백은 지운다.
 * 빈 줄은 기본으로 버리고, keepEmptyRows면 그대로 둔다 (표에 붙여 넣을 때 줄 자리를 지키려고).
 */
export const parseDelimited = (text, separator, { keepEmptyRows = false } = {}) => {
  const source = String(text || "").replace(/^\uFEFF/, "");
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === separator) {
      row.push(cell.trim());
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && source[index + 1] === "\n") index += 1;
      row.push(cell.trim());
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell || row.length) {
    row.push(cell.trim());
    rows.push(row);
  }
  return keepEmptyRows ? rows : rows.filter((cells) => cells.some((value) => value !== ""));
};

/** CSV 글 → 줄들 (따옴표·쉼표·줄바꿈 든 칸, 탭으로 나눈 TSV도) */
export const parseCsvText = (text) => {
  const source = String(text || "").replace(/^\uFEFF/, "");
  const firstLine = source.split("\n", 1)[0];
  const separator = firstLine.includes("\t") && !firstLine.includes(",") ? "\t" : ",";
  return parseDelimited(source, separator);
};

/** 올린 CSV 바이트 → 글 (엑셀이 만든 한글 CSV는 EUC-KR이 많다) */
export const decodeCsvBytes = (bytes) => {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder("euc-kr").decode(bytes);
    } catch {
      return new TextDecoder("utf-8").decode(bytes);
    }
  }
};

/** '1,200' '12.5%' '₩3,000' → 숫자 (아니면 null) */
export const toNumber = (value) => {
  const text = String(value ?? "").replace(/[,\s%₩$원]/g, "");
  if (!text || !/^-?\d*\.?\d+(e-?\d+)?$/i.test(text)) return null;
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
};

/**
 * 표 → 그릴 자료. x 칸이 없으면 첫 칸, y 칸이 없으면 숫자인 칸 모두 (8개까지)
 * @returns {{ headers: string[], x: string, y: string[], labels: string[], xs: (number|null)[], series: { name: string, values: (number|null)[] }[] }}
 */
export const chartData = (rows, config) => {
  const [headers = [], ...body] = rows;
  const data = body.slice(0, MAX_POINTS);
  const xIndex = Math.max(0, headers.indexOf(config.x));
  const numeric = headers.map((_, index) => index !== xIndex && data.some((cells) => toNumber(cells[index]) !== null));
  let yIndexes = (config.y || []).map((name) => headers.indexOf(name)).filter((index) => index >= 0 && index !== xIndex);
  if (!yIndexes.length) yIndexes = headers.map((_, index) => index).filter((index) => numeric[index]);
  yIndexes = yIndexes.slice(0, MAX_SERIES);
  return {
    headers,
    x: headers[xIndex] || "",
    y: yIndexes.map((index) => headers[index]),
    labels: data.map((cells) => String(cells[xIndex] ?? "")),
    xs: data.map((cells) => toNumber(cells[xIndex])),
    series: yIndexes.map((index) => ({ name: headers[index], values: data.map((cells) => toNumber(cells[index])) })),
  };
};

const escape = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const fmt = (value) => (Number.isInteger(value) ? value.toLocaleString("ko-KR") : Number(value.toPrecision(4)).toLocaleString("ko-KR"));

/** 보기 좋은 눈금 (0을 포함, 4~6칸) */
export const niceTicks = (min, max) => {
  let low = Math.min(0, min);
  let high = Math.max(0, max);
  if (low === high) high = low + 1;
  const raw = (high - low) / 5;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((unit) => unit * power).find((unit) => unit >= raw) || raw;
  low = Math.floor(low / step) * step;
  high = Math.ceil(high / step) * step;
  const ticks = [];
  for (let value = low; value <= high + step / 2; value += step) ticks.push(Number(value.toPrecision(12)));
  return ticks;
};

const truncate = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** 범례 (계열이 둘 넘을 때만, 색 상자 + 글자) */
const legendHtml = (names) =>
  names.length < 2
    ? ""
    : `<ul class="chart-legend">${names
        .map((name, index) => `<li><span class="chart-swatch" style="background:${seriesColor(index)}"></span>${escape(name)}</li>`)
        .join("")}</ul>`;

/** 막대 끝(값 쪽)만 둥근 사각형 경로 */
const barPath = (x, y, w, h, horizontal) => {
  const r = Math.min(4, (horizontal ? h : w) / 2, horizontal ? w : h);
  if (w <= 0 || h <= 0) return "";
  if (horizontal) return `M${x},${y}h${w - r}a${r},${r} 0 0 1 ${r},${r}v${h - 2 * r}a${r},${r} 0 0 1 -${r},${r}h-${w - r}z`;
  return `M${x},${y + h}v-${h - r}a${r},${r} 0 0 1 ${r},-${r}h${w - 2 * r}a${r},${r} 0 0 1 ${r},${r}v${h - r}z`;
};

const axisColor = "var(--chart-axis, #8d9299)";
const gridColor = "var(--chart-grid, #e7e9ee)";

/** 세로 눈금선과 값 글자 (가로 막대는 가로축) */
const valueGrid = ({ ticks, scale, left, right, top, bottom, horizontal }) =>
  ticks
    .map((tick) => {
      const at = scale(tick);
      return horizontal
        ? `<line x1="${at}" x2="${at}" y1="${top}" y2="${bottom}" stroke="${tick === 0 ? axisColor : gridColor}"/><text x="${at}" y="${bottom + 16}" text-anchor="middle">${fmt(tick)}</text>`
        : `<line x1="${left}" x2="${right}" y1="${at}" y2="${at}" stroke="${tick === 0 ? axisColor : gridColor}"/><text x="${left - 8}" y="${at + 4}" text-anchor="end">${fmt(tick)}</text>`;
    })
    .join("");

/** 막대·가로 막대·누적 막대 */
const barChart = (data, { width, height, type }) => {
  const horizontal = type === "hbar";
  const stacked = type === "stack";
  const count = data.labels.length;
  const totals = data.labels.map((_, row) => data.series.reduce((sum, item) => sum + Math.max(0, item.values[row] ?? 0), 0));
  const values = stacked ? totals : data.series.flatMap((item) => item.values.filter((value) => value !== null));
  const negatives = stacked ? [0] : values;
  const ticks = niceTicks(Math.min(0, ...negatives), Math.max(0, ...values));
  const left = horizontal ? Math.min(140, 16 + 7 * Math.max(...data.labels.map((label) => truncate(label, 14).length), 2)) : 52;
  const top = 12;
  const right = width - 16;
  const bottom = height - (horizontal ? 28 : 32);
  const lo = ticks[0];
  const hi = ticks.at(-1);
  const span = horizontal ? right - left : bottom - top;
  const scale = (value) => (horizontal ? left + ((value - lo) / (hi - lo)) * span : bottom - ((value - lo) / (hi - lo)) * span);
  const band = (horizontal ? bottom - top : right - left) / Math.max(count, 1);
  const groups = stacked ? 1 : data.series.length;
  const inner = Math.max(2, (band * 0.72 - (groups - 1) * 2) / groups);
  const parts = [valueGrid({ ticks, scale, left, right, top, bottom, horizontal })];
  const zero = scale(0);
  data.labels.forEach((label, row) => {
    const start = (horizontal ? top : left) + row * band + band * 0.14;
    let stackFrom = 0;
    data.series.forEach((item, index) => {
      const value = item.values[row];
      if (value === null) return;
      const tip = `<title>${escape(label)} · ${escape(item.name)}: ${fmt(value)}</title>`;
      if (stacked) {
        const from = scale(stackFrom);
        const to = scale(stackFrom + Math.max(0, value));
        stackFrom += Math.max(0, value);
        // 누적 조각 사이는 2px 틈
        const y = Math.min(from, to) + (index ? 1 : 0);
        const h = Math.max(0, Math.abs(from - to) - (index ? 1 : 0) - 1);
        parts.push(`<rect x="${start}" y="${y}" width="${band * 0.72}" height="${h}" fill="${seriesColor(index)}" rx="${index === data.series.length - 1 ? 3 : 0}">${tip}</rect>`);
        return;
      }
      const offset = start + index * (inner + 2);
      const end = scale(value);
      const path = horizontal
        ? value >= 0
          ? barPath(zero, offset, end - zero, inner, true)
          : barPath(end, offset, zero - end, inner, true)
        : value >= 0
          ? barPath(offset, end, inner, zero - end, false)
          : barPath(offset, zero, inner, end - zero, false);
      parts.push(`<path d="${path}" fill="${seriesColor(index)}">${tip}</path>`);
    });
    const step = Math.ceil(count / Math.max(1, Math.floor((horizontal ? bottom - top : right - left) / (horizontal ? 18 : 64))));
    if (row % step === 0) {
      parts.push(
        horizontal
          ? `<text x="${left - 8}" y="${start + (band * 0.72) / 2 + 4}" text-anchor="end">${escape(truncate(label, 14))}</text>`
          : `<text x="${start + (band * 0.72) / 2}" y="${bottom + 18}" text-anchor="middle">${escape(truncate(label, 10))}</text>`
      );
    }
  });
  return parts.join("");
};

/** 선·영역 (값이 빈 곳은 끊는다) */
const lineChart = (data, { width, height, type }) => {
  const values = data.series.flatMap((item) => item.values.filter((value) => value !== null));
  const ticks = niceTicks(Math.min(...values), Math.max(...values));
  const left = 52;
  const top = 12;
  const right = width - 16;
  const bottom = height - 32;
  const lo = ticks[0];
  const hi = ticks.at(-1);
  const scale = (value) => bottom - ((value - lo) / (hi - lo)) * (bottom - top);
  const count = data.labels.length;
  const xAt = (row) => (count < 2 ? (left + right) / 2 : left + (row / (count - 1)) * (right - left));
  const parts = [valueGrid({ ticks, scale, left, right, top, bottom })];
  data.series.forEach((item, index) => {
    const segments = [];
    let current = [];
    item.values.forEach((value, row) => {
      if (value === null) {
        if (current.length) segments.push(current);
        current = [];
      } else current.push([xAt(row), scale(value)]);
    });
    if (current.length) segments.push(current);
    for (const points of segments) {
      const d = points.map(([x, y], at) => `${at ? "L" : "M"}${x},${y}`).join("");
      if (type === "area" && points.length > 1)
        parts.push(`<path d="${d}L${points.at(-1)[0]},${scale(Math.max(lo, 0))}L${points[0][0]},${scale(Math.max(lo, 0))}z" fill="${seriesColor(index)}" fill-opacity="0.16"/>`);
      parts.push(`<path d="${d}" fill="none" stroke="${seriesColor(index)}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>`);
    }
    // 점은 30개 이하일 때만, 커서를 올리면 값
    item.values.forEach((value, row) => {
      if (value === null) return;
      const r = count <= 30 ? 4 : 0;
      parts.push(
        `<circle cx="${xAt(row)}" cy="${scale(value)}" r="${r || 6}" fill="${r ? seriesColor(index) : "transparent"}" stroke="var(--chart-surface, #fff)" stroke-width="${r ? 2 : 0}"><title>${escape(data.labels[row])} · ${escape(item.name)}: ${fmt(value)}</title></circle>`
      );
    });
  });
  const step = Math.ceil(count / Math.max(1, Math.floor((right - left) / 64)));
  data.labels.forEach((label, row) => {
    if (row % step === 0) parts.push(`<text x="${xAt(row)}" y="${bottom + 18}" text-anchor="middle">${escape(truncate(label, 10))}</text>`);
  });
  return parts.join("");
};

/** 산점도: x 칸도 숫자 */
const scatterChart = (data, { width, height }) => {
  const xs = data.xs.filter((value) => value !== null);
  const ys = data.series.flatMap((item) => item.values.filter((value) => value !== null));
  const xTicks = niceTicks(Math.min(...xs), Math.max(...xs));
  const yTicks = niceTicks(Math.min(...ys), Math.max(...ys));
  const left = 52;
  const top = 12;
  const right = width - 16;
  const bottom = height - 40;
  const sx = (value) => left + ((value - xTicks[0]) / (xTicks.at(-1) - xTicks[0])) * (right - left);
  const sy = (value) => bottom - ((value - yTicks[0]) / (yTicks.at(-1) - yTicks[0])) * (bottom - top);
  const parts = [valueGrid({ ticks: yTicks, scale: sy, left, right, top, bottom })];
  for (const tick of xTicks) parts.push(`<text x="${sx(tick)}" y="${bottom + 18}" text-anchor="middle">${fmt(tick)}</text>`);
  parts.push(`<text x="${(left + right) / 2}" y="${bottom + 34}" text-anchor="middle" class="chart-axis-name">${escape(data.x)}</text>`);
  data.series.forEach((item, index) => {
    item.values.forEach((value, row) => {
      const x = data.xs[row];
      if (value === null || x === null) return;
      parts.push(
        `<circle cx="${sx(x)}" cy="${sy(value)}" r="4.5" fill="${seriesColor(index)}" stroke="var(--chart-surface, #fff)" stroke-width="2"><title>${escape(data.labels[row])} · ${escape(data.x)} ${fmt(x)} · ${escape(item.name)} ${fmt(value)}</title></circle>`
      );
    });
  });
  return parts.join("");
};

/** 원·도넛: 첫 계열을 x 칸 항목마다 (8개 넘으면 나머지는 '기타') */
const pieChart = (data, { width, height, type }) => {
  const item = data.series[0];
  let slices = data.labels.map((label, row) => ({ label, value: Math.max(0, item.values[row] ?? 0) })).filter((slice) => slice.value > 0);
  if (slices.length > MAX_SERIES) {
    const kept = [...slices].sort((a, b) => b.value - a.value).slice(0, MAX_SERIES - 1);
    const rest = slices.filter((slice) => !kept.includes(slice)).reduce((sum, slice) => sum + slice.value, 0);
    slices = [...kept, { label: "기타", value: rest }];
  }
  const total = slices.reduce((sum, slice) => sum + slice.value, 0);
  const cx = width / 2;
  const cy = height / 2;
  const r = Math.min(width, height) / 2 - 12;
  const inner = type === "donut" ? r * 0.58 : 0;
  let angle = -Math.PI / 2;
  const point = (radius, at) => [cx + radius * Math.cos(at), cy + radius * Math.sin(at)];
  const parts = slices.map((slice, index) => {
    const sweep = (slice.value / total) * Math.PI * 2;
    const from = angle;
    const to = angle + sweep;
    angle = to;
    const large = sweep > Math.PI ? 1 : 0;
    const tip = `<title>${escape(slice.label)}: ${fmt(slice.value)} (${((slice.value / total) * 100).toFixed(1)}%)</title>`;
    if (slices.length === 1) return `<circle cx="${cx}" cy="${cy}" r="${(r + inner) / 2}" fill="none" stroke="${seriesColor(0)}" stroke-width="${r - inner || r * 2}">${tip}</circle>`;
    const [x1, y1] = point(r, from);
    const [x2, y2] = point(r, to);
    const outer = `M${x1},${y1}A${r},${r} 0 ${large} 1 ${x2},${y2}`;
    const d = inner
      ? `${outer}L${point(inner, to).join(",")}A${inner},${inner} 0 ${large} 0 ${point(inner, from).join(",")}z`
      : `${outer}L${cx},${cy}z`;
    // 조각 사이는 2px 바탕색 틈
    return `<path d="${d}" fill="${seriesColor(index)}" stroke="var(--chart-surface, #fff)" stroke-width="2">${tip}</path>`;
  });
  if (inner) parts.push(`<text x="${cx}" y="${cy + 5}" text-anchor="middle" class="chart-total">${fmt(total)}</text>`);
  return { svg: parts.join(""), legend: slices.map((slice) => slice.label) };
};

/**
 * 그래프 HTML (제목 + SVG + 범례). 자료가 모자라면 안내 글.
 * @param {{ config, rows: string[][] }} input
 * @param {{ width?: number, height?: number }} size
 * @returns {{ html: string, ok: boolean, message?: string }}
 */
export const renderChartHtml = ({ config, rows }, { width = 640, height = 300 } = {}) => {
  if (!rows || rows.length < 2) return { html: "", ok: false, message: "자료가 없어요. CSV를 올리거나 아래 자료 칸에 적어 주세요." };
  const data = chartData(rows, config);
  if (!data.series.length) return { html: "", ok: false, message: "숫자인 칸이 없어요. 값 칸(y)을 골라 주세요." };
  const type = TYPE_IDS.has(config.type) ? config.type : "bar";
  if (type === "scatter" && !data.xs.some((value) => value !== null))
    return { html: "", ok: false, message: "산점도는 가로축(x) 칸도 숫자여야 해요." };
  const w = Math.max(280, Math.round(width));
  const h = type === "hbar" ? Math.max(height, 40 + data.labels.length * 26) : type === "pie" || type === "donut" ? Math.min(height, w) : height;
  let body;
  let legend = data.series.map((item) => item.name);
  if (type === "pie" || type === "donut") ({ svg: body, legend } = pieChart(data, { width: w, height: h, type }));
  else if (type === "line" || type === "area") body = lineChart(data, { width: w, height: h, type });
  else if (type === "scatter") body = scatterChart(data, { width: w, height: h });
  else body = barChart(data, { width: w, height: h, type });
  const title = config.title ? `<p class="chart-title">${escape(config.title)}</p>` : "";
  const label = escape(config.title || `${data.y.join(", ")} 그래프`);
  const svg = `<svg class="chart-svg" viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="${label}" xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
  const showLegend = type === "pie" || type === "donut" ? legend.length > 1 : legend.length > 1;
  return { html: `${title}${svg}${showLegend ? legendHtml(legend) : ""}`, ok: true };
};

/** 자료 표 HTML (그래프를 읽기 어려울 때 '자료 보기', 앞 100줄) */
export const dataTableHtml = (rows) => {
  const [head = [], ...body] = rows || [];
  if (!head.length) return "";
  const cells = (row, tag) => row.map((cell) => `<${tag}>${escape(cell)}</${tag}>`).join("");
  return `<table class="chart-table"><thead><tr>${cells(head, "th")}</tr></thead><tbody>${body
    .slice(0, 100)
    .map((row) => `<tr>${cells(row, "td")}</tr>`)
    .join("")}</tbody></table>`;
};

// 올린 CSV는 주소마다 한 번만 받는다 (같은 페이지의 여러 그래프가 같은 파일을 쓴다)
const csvCache = new Map();
/** 올린 CSV 주소 → 줄들 */
export const loadCsvRows = (url) => {
  if (!/^https:\/\//i.test(String(url || ""))) return Promise.reject(new Error("자료 주소가 잘못됐어요."));
  // 제품이 정한 주소(자기 저장소)가 아니면 받지 않는다: 남이 써 둔 주소로 요청이 저절로 나가지 않게
  if (!canAutoLoad(url)) return Promise.reject(new Error("이 주소의 자료는 불러오지 않아요. CSV 파일을 올려서 써 주세요."));
  if (!csvCache.has(url)) {
    csvCache.set(
      url,
      fetch(url)
        .then((response) => {
          if (!response.ok) throw new Error("자료 파일을 받지 못했어요.");
          return response.arrayBuffer();
        })
        .then((buffer) => parseCsvText(decodeCsvBytes(new Uint8Array(buffer))))
        .catch((error) => {
          csvCache.delete(url);
          throw error;
        })
    );
  }
  return csvCache.get(url);
};

/** 그래프 블록 글 → 그릴 줄들 (올린 CSV면 받아 온다) */
export const chartRows = async (source) => {
  const { config, csv } = parseChartSource(source);
  const rows = config.data ? await loadCsvRows(config.data) : parseCsvText(csv);
  return { config, rows };
};

/**
 * 읽기 화면(공개·발표·이력)에서 상자 하나에 그래프를 그린다: 그래프 + 접힌 '자료 보기' 표
 * @param {HTMLElement} box 그래프를 넣을 상자 (안을 바꾼다)
 * @param {string} source 그래프 블록 글
 */
export const drawChartInto = async (box, source) => {
  box.classList.add("chart-block");
  try {
    const { config, rows } = await chartRows(source);
    const result = renderChartHtml({ config, rows }, { width: box.clientWidth || 640 });
    box.innerHTML = result.ok
      ? `${result.html}<details class="chart-data"><summary>자료 보기</summary>${dataTableHtml(rows)}</details>`
      : `<p class="chart-message">${escape(result.message)}</p>`;
  } catch (error) {
    box.innerHTML = `<p class="chart-message">${escape(error?.message || "그래프를 그리지 못했어요.")}</p>`;
  }
};
