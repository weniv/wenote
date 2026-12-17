// 문서 머리 정보(frontmatter: 문서 맨 위 --- 사이의 YAML)를 "속성" 목록으로 보여 준다.
//
// 마크다운 렌더러는 frontmatter를 모르면 여는 ---를 구분선으로, 내용과 닫는 ---를 큰 제목(setext 제목)으로 그린다.
// Claude 스킬(SKILL.md)·블로그 글처럼 frontmatter로 시작하는 문서가 회색 줄과 굵은 글 덩어리로 시작하던 까닭이다.
// 편집 화면(원문 블록), 미리보기, 내보내기(HTML·PDF)가 모두 이 파일로 같은 모양을 그린다. 쪽 윤곽의 쪽 나눔이 PDF와 같아야 한다.
//
// 원문은 그대로 둔다(원문 블록, 저장하면 한 글자도 바뀌지 않는다). 여기서는 보여 주기만 한다.
// YAML을 다 읽지는 않는다: 맨 앞 칸의 "이름: 값"과 그 아래 들여쓴 줄(여러 줄 글, 목록)만 읽고, 그 밖의 것은 적힌 그대로 보여 준다.

const KEY_LINE = /^([^\s#:][^:]*?)\s*:(?:\s+(.*?))?\s*$/;
const BLOCK_SCALAR = /^([|>])[+-]?\d*$/;

const unquote = (value) => {
  const text = value.trim();
  if (text.length >= 2 && text[0] === '"' && text.at(-1) === '"') return text.slice(1, -1).replace(/\\"/g, '"');
  if (text.length >= 2 && text[0] === "'" && text.at(-1) === "'") return text.slice(1, -1).replace(/''/g, "'");
  // 한 줄 목록: [a, b] → a, b
  if (text[0] === "[" && text.at(-1) === "]") return text.slice(1, -1).split(",").map(unquote).filter(Boolean).join(", ");
  return text;
};

/**
 * frontmatter 원문(--- 줄 포함 또는 YAML 본문만)을 [{ key, value }]로 읽는다. 읽을 것이 없으면 [].
 * @param {string} source
 */
export const frontmatterFields = (source) => {
  const lines = String(source || "").replace(/\r\n?/g, "\n").split("\n");
  if (lines[0]?.trim() === "---") lines.shift();
  if (lines.length && /^(---|\.\.\.)\s*$/.test(lines.at(-1))) lines.pop();
  const fields = [];
  let current = null;
  const flush = () => {
    if (!current) return;
    const { key, head, body } = current;
    const block = head.match(BLOCK_SCALAR);
    const indent = Math.min(...body.filter((line) => line.trim()).map((line) => line.match(/^\s*/)[0].length));
    const rest = body.map((line) => line.slice(Number.isFinite(indent) ? indent : 0)).join("\n").trim();
    let value;
    if (block) {
      // | 는 줄바꿈을 지키고, > 는 빈 줄만 문단으로 남기고 줄을 이어 붙인다
      value = block[1] === "|" ? rest : rest.split(/\n\s*\n/).map((part) => part.replace(/\s*\n\s*/g, " ")).join("\n");
    } else if (head) {
      // 따옴표 없는 여러 줄 값은 YAML에서 한 줄로 이어 읽는다
      value = unquote([head, ...body.map((line) => line.trim())].filter(Boolean).join(" "));
    } else if (rest && rest.split("\n").every((line) => /^-\s/.test(line.trim()) || !line.trim())) {
      value = rest.split("\n").filter((line) => line.trim()).map((line) => unquote(line.trim().slice(2))).join(", ");
    } else {
      value = rest;
    }
    fields.push({ key, value });
    current = null;
  };
  for (const line of lines) {
    if (!line.trim() || /^\s*#/.test(line)) {
      if (current) current.body.push("");
      continue;
    }
    const match = /^\S/.test(line) && line.match(KEY_LINE);
    if (match) {
      flush();
      current = { key: unquote(match[1]), head: match[2] || "", body: [] };
    } else if (current) {
      current.body.push(line);
    } else {
      // 이름 없이 시작하는 줄(목록만 있는 YAML 등)은 읽지 않는다
      return [];
    }
  }
  flush();
  return fields;
};

export const FRONTMATTER_CLASS = "doc-properties";

/**
 * 속성 목록의 HAST(rehype 트리) 요소. 읽을 수 없는 frontmatter는 적힌 그대로 코드 블록으로 보여 준다.
 * @param {string} source
 */
export const frontmatterHast = (source) => {
  const fields = frontmatterFields(source);
  const text = (value) => ({ type: "text", value });
  if (!fields.length) {
    const body = String(source || "").replace(/^---\r?\n/, "").replace(/\r?\n(---|\.\.\.)\s*$/, "");
    return {
      type: "element",
      tagName: "pre",
      properties: { className: [FRONTMATTER_CLASS] },
      children: [{ type: "element", tagName: "code", properties: { className: ["language-yaml"] }, children: [text(body)] }],
    };
  }
  return {
    type: "element",
    tagName: "dl",
    properties: { className: [FRONTMATTER_CLASS] },
    children: fields.flatMap(({ key, value }) => [
      { type: "element", tagName: "dt", properties: {}, children: [text(key)] },
      { type: "element", tagName: "dd", properties: {}, children: [text(value)] },
    ]),
  };
};

const escapeHtml = (value) => value.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char]);

const hastToHtml = (node) => {
  if (node.type === "text") return escapeHtml(node.value);
  const className = node.properties?.className?.length ? ` class="${escapeHtml(node.properties.className.join(" "))}"` : "";
  return `<${node.tagName}${className}>${node.children.map(hastToHtml).join("")}</${node.tagName}>`;
};

/** 편집 화면의 원문 블록에 그릴 HTML (글자는 모두 이스케이프한다) */
export const frontmatterHtml = (source) => hastToHtml(frontmatterHast(source));

/**
 * remark 플러그인: remark-frontmatter가 읽은 yaml 노드를 속성 목록으로 그리게 한다.
 * remark-frontmatter 다음에 쓴다. remark-rehype가 data.hName·hChildren을 따라 요소를 만든다.
 */
export const remarkFrontmatterProperties = () => (tree) => {
  tree.children?.forEach((node, index) => {
    if (node.type !== "yaml") return;
    const element = frontmatterHast(`---\n${node.value}\n---`);
    tree.children[index] = {
      type: "frontmatterProperties",
      position: node.position,
      data: { hName: element.tagName, hProperties: element.properties, hChildren: element.children },
    };
  });
};
