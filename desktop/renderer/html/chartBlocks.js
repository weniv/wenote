// ```chart 코드 블록을 그래프(SVG)로 바꾸는 rehype 플러그인. 내보내기(HTML·PDF)와 미리보기(Ctrl+3)가 함께 쓴다.
// 이 블록에 적은 자료(블록 안 CSV)로만 그린다. 올린 CSV 주소(data: https://…)는 내보낼 때 바깥으로 요청하지 않으려고
// 코드 블록 그대로 둔다. 그리지 못해도(자료 없음 등) 코드 블록 그대로 둔다. DOM 없이 동작한다.
import { fromHtml } from "hast-util-from-html";
import { parseChartSource, parseCsvText, renderChartHtml } from "../../../editor/lib/chartBlock.js";

const textOf = (node) => (node.type === "text" ? node.value : (node.children || []).map(textOf).join(""));

/** 그래프 블록 글 → 그래프 상자 hast 노드 (그릴 수 없으면 null) */
export const chartFigureNode = (source) => {
  const { config, csv } = parseChartSource(source);
  if (config.data) return null;
  const result = renderChartHtml({ config, rows: parseCsvText(csv) }, { width: 640 });
  if (!result.ok) return null;
  const tree = fromHtml(`<div class="chart-block">${result.html}</div>`, { fragment: true });
  return tree.children[0];
};

export const rehypeChartBlocks = () => (tree) => {
  const visit = (node) => {
    (node.children || []).forEach((child, index) => {
      const code = child.type === "element" && child.tagName === "pre" ? child.children?.find((item) => item.tagName === "code") : null;
      if (code && (code.properties?.className || []).includes("language-chart")) {
        const figure = chartFigureNode(textOf(code));
        if (figure) node.children[index] = figure;
      } else visit(child);
    });
  };
  visit(tree);
};
