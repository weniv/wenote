// 편집기 본체(lib·components)가 쓰는 프로젝트별 기능 — 변환기 쪽 (DOM·React 없이 동작)
//
// 이 파일과 components/host.js는 편집기를 가져다 쓰는 프로젝트마다 자기 것으로 고쳐 쓰는 파일이다.
// wenote에 있는 것은 기본값이고, 복사 스크립트(scripts/sync-editor.mjs)는 프로젝트의 host.js를 덮어쓰지 않는다.
// 본체는 프로젝트의 다른 모듈을 직접 부르지 않고 이 두 파일만 부른다.

/** 원고의 이미지 주소를 편집 화면에서 보일 주소로 바꾼다 (예: 상대 경로 → 자산 서버 주소). 기본은 그대로 둔다. */
export const resolveAssetUrl = (src) => src;

/**
 * 작성 중인 글 자동 보관 저장소 (lib/localDrafts.js). getItem·setItem·removeItem이 있는 동기 저장소.
 * null이면 브라우저 localStorage를 쓴다.
 */
export const draftStorage = null;

/**
 * 데스크톱 앱에만 넣은 글꼴(lib/fontChoices.js의 bundled)을 글꼴 목록에 보일지.
 * 글꼴 파일을 싣지 않는 웹(위니버시티 등)은 false로 둔다. 없으면 보인다.
 */
export const bundledFonts = true;

/**
 * 화면이 사람 손을 거치지 않고 저절로 불러오는 바깥 주소(그래프 블록의 data:, Mermaid 노드의 img, 첨부 파일 크기 조회)를
 * 받아도 되는지 (lib/assetTrust.js). null이면 https 주소를 모두 받는다.
 * 함께 쓰는 문서를 여는 제품은 자기 저장소 주소만 받게 (url: string) => boolean 을 둔다.
 */
export const isTrustedAssetUrl = null;
