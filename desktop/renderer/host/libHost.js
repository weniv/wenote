// 데스크톱 앱의 editor/lib/host.js 대신 쓰는 파일 (vite.desktop.config.js가 바꿔 끼운다)
import { toAssetUrl } from "../assetPaths";

/** 문서 기준 상대 경로 이미지를 화면에서 보일 주소(wenote-asset://)로 바꾼다 */
export const resolveAssetUrl = (src) => toAssetUrl(src);

/** 자동 보관본은 메인 프로세스가 디스크(사용자 데이터 폴더/drafts)에 바로 쓴다. 앱이 강제로 꺼져도 남는다. */
export const draftStorage = window.wenote?.drafts || null;
