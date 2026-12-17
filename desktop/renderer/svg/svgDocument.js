// SVG 그림 문서: 원문을 그림으로 보여 줄 주소와 내보낼 HTML.
// 그림은 <img>로만 그린다. <img> 속 SVG는 스크립트를 실행하지 않고 바깥 파일·인터넷 주소도 읽지 않는다.

/** SVG 원문을 <img src>에 넣을 data: 주소로 */
export const svgDataUrl = (source) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(String(source ?? ""))}`;

const escapeHtml = (text) =>
  String(text ?? "").replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);

/**
 * 내보내기(HTML 파일 하나로·PDF)용 HTML. 그림을 <img>로 넣어 SVG 속 스크립트가 돌지 않게 한다.
 * @param {string} source SVG 원문
 * @param {string} title 문서 제목 (파일 이름)
 */
export const svgExportHtml = (source, title) => `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>${escapeHtml(title)}</title>
<style>
body { margin: 0; display: flex; justify-content: center; }
img { display: block; max-width: 100%; height: auto; }
</style>
</head>
<body>
<img src="${svgDataUrl(source)}" alt="${escapeHtml(title)}">
</body>
</html>
`;

/**
 * 원문에 잘못 쓴 곳이 있는지 (브라우저의 XML 읽기). 문제가 없으면 null, 있으면 알릴 말.
 * @param {string} source
 * @param {typeof DOMParser} [Parser]
 */
export const svgProblem = (source, Parser = globalThis.DOMParser) => {
  if (!Parser) return null;
  if (!String(source ?? "").trim()) return "내용이 비어 있어요.";
  const parsed = new Parser().parseFromString(source, "image/svg+xml");
  const error = parsed.getElementsByTagName("parsererror")[0];
  if (error) {
    // 크로미움은 "This page contains the following errors: error on line 3 at column 5: …" 꼴로 알린다
    const detail = (error.textContent || "").match(/line (\d+) at column (\d+)/);
    return detail ? `${detail[1]}번째 줄 ${detail[2]}번째 글자 근처에 잘못 쓴 곳이 있어요.` : "SVG 원문에 잘못 쓴 곳이 있어요.";
  }
  if (parsed.documentElement?.localName !== "svg") return "맨 바깥 요소가 <svg>가 아니에요.";
  return null;
};
