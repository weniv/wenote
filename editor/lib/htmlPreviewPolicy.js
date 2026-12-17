// HTML 페이지와 코드 블록 미리보기의 공통 정책. 외부 자산은 credentialless 프레임에서만 연다.
export const HTML_PREVIEW_CSP = "default-src 'none'; style-src 'unsafe-inline' https:; img-src https: data: blob:; font-src https: data:; media-src https:; script-src 'none'; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'";
export const HTML_PREVIEW_LOCAL_CSP = "style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src 'none'";

// CSP에 넣어도 되는 호스트 꼴만 (구문을 끼워 넣을 수 없게: 글자·숫자·점·붙임표, 포트)
const HOST = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::\d{1,5})?$/;

/**
 * 사람이 허락한 호스트의 https 자산만 여는 정책. 허락한 호스트가 없으면 바깥을 모두 막는 정책과 같다.
 * 바깥 주소를 세는 쪽(components/htmlPreview.js)이 놓친 주소가 있어도 여기서 닫힌다.
 */
export const htmlPreviewHostPolicy = (hosts) => {
  const sources = [...new Set((hosts || []).map((host) => String(host).toLowerCase()))]
    .filter((host) => HOST.test(host))
    .map((host) => `https://${host}`)
    .join(" ");
  if (!sources) return HTML_PREVIEW_LOCAL_CSP;
  return `style-src 'unsafe-inline' ${sources}; img-src ${sources} data: blob:; font-src ${sources} data:; media-src ${sources}`;
};

/**
 * 기본은 외부 자산 차단. nonce는 코드 블록의 고정된 높이 측정 스크립트에만 쓴다.
 * hosts(배열)를 주면 외부 자산을 그 호스트의 것만 연다(allowRemote일 때). 주지 않으면 지금까지처럼 https 모두.
 */
export const htmlPreviewPolicies = ({ allowRemote = false, nonce = null, hosts = null } = {}) => {
  // CSP 구문을 넣을 수 없는, 내부에서 생성한 nonce만 허용한다.
  if (nonce !== null && !/^[\w-]+$/.test(nonce)) throw new Error("Invalid HTML preview nonce");
  const policy = nonce === null ? HTML_PREVIEW_CSP : HTML_PREVIEW_CSP.replace("script-src 'none'", `script-src 'nonce-${nonce}'`);
  if (!allowRemote) return [policy, HTML_PREVIEW_LOCAL_CSP];
  return Array.isArray(hosts) ? [policy, htmlPreviewHostPolicy(hosts)] : [policy];
};
