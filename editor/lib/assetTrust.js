// 화면이 사람 손을 거치지 않고 저절로 불러오는 바깥 주소를 받아도 되는지 (그래프 블록의 data:, Mermaid 노드의 img, 첨부 파일 크기 조회).
//
// 함께 쓰는 문서(위룸)는 남이 써 둔 주소가 든 페이지를 열기만 해도 읽는 사람의 접속 정보(IP·시각)가 그 주소의 서버에 남는다.
// 그래서 제품이 lib/host.js에 isTrustedAssetUrl(url) → boolean 을 두면 그 규칙에 맞는 주소만 저절로 불러온다.
// 규칙을 두지 않은 제품(wenote 앱 등)은 지금처럼 https 주소를 모두 받는다.
//
// host.js는 제품마다 따로 갖는 파일이라 이 이름이 아직 없을 수 있다. 그래서 이름으로 바로 가져오지 않고 통째로 가져와 본다.
import * as host from "./host";

// 시험에서 규칙을 바꿔 끼울 때만 쓴다 (undefined면 host.js의 규칙)
let override;

const rule = () => {
  const check = override === undefined ? host.isTrustedAssetUrl : override;
  return typeof check === "function" ? check : null;
};

/** 시험용: 규칙을 바꿔 끼운다. 함수 = 그 규칙, null = 규칙 없음, undefined = host.js의 규칙으로 되돌림 */
export const overrideAssetRule = (check) => {
  override = check;
};

/** 제품이 규칙을 두었는지 */
export const hasAssetRule = () => rule() !== null;

/** 저절로 불러와도 되는 주소인지 (규칙이 없으면 모두 된다. 규칙이 던지면 안 되는 것으로 본다) */
export const canAutoLoad = (url) => {
  const check = rule();
  if (!check) return true;
  try {
    return check(String(url ?? "")) === true;
  } catch {
    return false;
  }
};
