// 미리보기(Ctrl+3)에 그리는 HTML에서 앱 밖으로 나가거나 화면을 바꾸는 것을 걷어 낸다 (rehype 플러그인).
// 원고의 HTML(<div align>, <details>, <img width> 등)은 그대로 그리되, 다음은 뺀다.
// - 페이지를 옮기거나 바깥을 불러오는 요소: <meta http-equiv="refresh">, <iframe>, <object>, <link>, <base>, <form> …
// - 스크립트·이벤트 속성(onclick 등)
// - 네트워크 경로(//서버/…, 역슬래시 둘로 시작하는 주소)와 url()이 든 인라인 서식: 앱 화면은 file: 주소라
//   이런 주소가 Windows 공유 폴더 접속이 되고, 그때 Windows가 그 서버에 로그인 정보를 보낸다.
// DOM 없이 동작한다 (tests/desktop-html.test.mjs).

const BLOCKED_TAGS = new Set([
  "script",
  "style",
  "meta",
  "link",
  "base",
  "iframe",
  "frame",
  "frameset",
  "object",
  "embed",
  "applet",
  "form",
  "portal",
]);

/**
 * 네트워크 경로를 가리키는 주소인지. 역슬래시를 /로 바꿔 본다 (/\서버, file:\\서버 같은 표기도 같은 뜻이다).
 * 이 컴퓨터의 파일 주소(file:///C:/…, file:///Users/…)는 아니다.
 */
export const isNetworkUrl = (value) => {
  const text = String(value ?? "").trim().replace(/\\/g, "/");
  if (/^\/\//.test(text)) return true;
  if (/^file:/i.test(text)) return !/^file:\/\/\/(?!\/)/i.test(text) && !/^file:\/(?!\/)/i.test(text);
  return false;
};

const cleanProperties = (properties) => {
  for (const key of Object.keys(properties)) {
    const value = properties[key];
    const text = Array.isArray(value) ? value.join(" ") : String(value ?? "");
    if (/^on/i.test(key) || key === "srcSet" || key === "srcset") delete properties[key];
    else if (key === "style" && /url\s*\(|expression\s*\(|@import/i.test(text)) delete properties[key];
    else if (isNetworkUrl(text)) delete properties[key];
  }
};

/** @returns rehype 변환 함수 */
export const rehypeSafePreview = () => (tree) => {
  const walk = (node) => {
    if (!node.children) return;
    node.children = node.children.filter((child) => !(child.type === "element" && BLOCKED_TAGS.has(child.tagName.toLowerCase())));
    for (const child of node.children) {
      if (child.type === "element" && child.properties) cleanProperties(child.properties);
      walk(child);
    }
  };
  walk(tree);
};
