// 웹판의 보안 정책(Content-Security-Policy). 화면 파일 네 개(<meta>)와 nginx.conf(응답 헤더)가 같은 값을 쓴다
// (tests/web.test.mjs가 둘이 같은지 본다).
//
// 문서 내용은 어떤 형태로도 서버로 가지 않는다. 브라우저가 데이터를 보낼 수 있는 곳(connect-src)은 이 사이트와
// 접속 통계(페이지 주소만 보낸다, src/shell/analytics.js)뿐이다. 문서가 직접 가리키는 인터넷 그림·글꼴·서식(HTML 문서의
// <link>)은 사용자가 넣은 주소라 막지 않는다 (그 주소만 불러오고, 다른 사이트로는 Referer도 보내지 않는다).
// wenote-no-folder:는 폴더 없이 연 문서의 상대 주소를 서버에 묻지 않게 쓰는 주소다 (src/renderer/assetPaths.js).
export const ANALYTICS_ORIGIN = "https://dev.wenivops.co.kr";

export const WEB_CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https:",
  "img-src 'self' data: blob: https: http:",
  "font-src 'self' data: https:",
  "media-src 'self' data: blob: https: http:",
  `connect-src 'self' ${ANALYTICS_ORIGIN}`,
  "frame-src 'self'",
  "worker-src 'self'",
  "object-src 'none'",
  "base-uri 'self' https: wenote-no-folder:",
  "form-action 'none'",
].join("; ");

/** 다른 사이트(문서 안 인터넷 그림 등)로 가는 요청에는 이 사이트 주소(Referer)도 보내지 않는다 */
export const WEB_REFERRER_POLICY = "same-origin";
