// 사용자 문서(HTML)를 그리는 iframe에 넣는 보안 정책 (웹판).
//
// 문서 안 상대 주소(images/a.png, style.css)는 <base>로 서비스 워커 주소나 어디에도 묻지 않는 주소로 돌린다.
// 그런데 Firefox는 srcdoc 문서를 미리 읽으며(speculative load) <base>를 보지 않고 화면 주소 기준으로 풀어
// 서버에 /images/a.png를 묻는다 (문서 옆 파일 이름이 서버로 간다). 그래서 문서 화면에는 따로 정책을 넣어,
// 이 사이트에서는 앱 글꼴(/assets/)과 서비스 워커 주소(/__wenote/)만 읽게 한다.
// 문서가 직접 가리키는 인터넷 주소(그림·서식·글꼴)는 사용자가 넣은 것이라 그 사이트만 허용한다.
// DOM 없이 동작한다.

const VALID_ORIGIN = /^https?:\/\/[a-z0-9.-]+(?::\d+)?$/i;
const ABSOLUTE_URL = /\bhttps?:\/\/[^\s"'()<>\\]+/gi;

/** 문서에 적힌 인터넷 주소의 출처들 (이 사이트 제외) */
export const documentOrigins = (source, selfOrigin) => {
  const origins = new Set();
  for (const [url] of String(source || "").matchAll(ABSOLUTE_URL)) {
    try {
      const { origin } = new URL(url);
      // 보안 정책에 쓸 수 있는 모양만 (본보기 주소 https://{s}.example.com 같은 것은 뺀다)
      if (origin !== selfOrigin && VALID_ORIGIN.test(origin)) origins.add(origin);
    } catch {
      // 주소가 아니다
    }
  }
  // Google Fonts 서식은 글꼴을 다른 주소(fonts.gstatic.com)에서 받는다
  if (origins.has("https://fonts.googleapis.com")) origins.add("https://fonts.gstatic.com");
  return [...origins];
};

/**
 * @param {string} source 사용자 문서 HTML
 * @param {{ selfOrigin: string, assetPath?: string|null }} options assetPath: 서비스 워커가 문서 옆 파일을 주는 경로 (/__wenote/번호/)
 * @returns {string} Content-Security-Policy 값
 */
export const documentFramePolicy = (source, { selfOrigin, assetPath = null }) => {
  const remote = documentOrigins(source, selfOrigin);
  const local = assetPath ? [`${selfOrigin}${assetPath}`] : [];
  const join = (...parts) => [...new Set(parts.flat())].join(" ");
  return [
    "default-src 'none'",
    `img-src ${join("data:", "blob:", local, remote)}`,
    `style-src ${join("'unsafe-inline'", local, remote)}`,
    `font-src ${join("data:", `${selfOrigin}/assets/`, local, remote)}`,
    `media-src ${join("data:", "blob:", local, remote)}`,
  ].join("; ");
};

/** <meta> 한 줄 (head 맨 앞에 넣는다) */
export const documentPolicyMeta = (source, options) =>
  `<meta data-wenote-editor="" http-equiv="Content-Security-Policy" content="${documentFramePolicy(source, options).replace(/"/g, "&quot;")}">`;

/**
 * 문서 맨 앞(첫 <!doctype> 바로 뒤)에 넣는다. <head> 태그 앞에 글이 있는 문서(템플릿 등)는 파서가 <head>를 무시해
 * <head> 안에 넣은 정책이 <body>로 가고 무시된다. 맨 앞의 <meta>는 파서가 늘 <head>에 둔다.
 */
export const prependToDocument = (html, snippet) => {
  const match = /^\uFEFF?(?:\s|<!--[^]*?-->)*<!doctype[^>]*>/i.exec(html);
  return match ? html.slice(0, match[0].length) + snippet + html.slice(match[0].length) : snippet + html;
};
