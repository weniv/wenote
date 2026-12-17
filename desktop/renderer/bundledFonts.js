import pretendardUrl from "../../node_modules/pretendard/dist/web/variable/woff2/PretendardVariable.woff2?url";
import codeRegularUrl from "../../node_modules/@fontsource/source-code-pro/files/source-code-pro-latin-400-normal.woff2?url";
import codeBoldUrl from "../../node_modules/@fontsource/source-code-pro/files/source-code-pro-latin-600-normal.woff2?url";
import notoUrl from "./assets/fonts/NotoSansKR-VF.ttf?url";
import nanumUrl from "./assets/fonts/NanumGothic.otf?url";
import nanumBoldUrl from "./assets/fonts/NanumGothicBold.otf?url";
import barunUrl from "./assets/fonts/NanumBarunGothic.otf?url";
import barunBoldUrl from "./assets/fonts/NanumBarunGothicBold.otf?url";
import myeongjoUrl from "./assets/fonts/NanumMyeongjo-Regular.ttf?url";
import myeongjoBoldUrl from "./assets/fonts/NanumMyeongjo-Bold.ttf?url";
import ridiUrl from "./assets/fonts/RIDIBatang.otf?url";
import squareNeoUrl from "./assets/fonts/NanumSquareNeo-bRg.ttf?url";
import squareNeoBoldUrl from "./assets/fonts/NanumSquareNeo-cBd.ttf?url";
import paperlogyUrl from "./assets/fonts/Paperlogy-4Regular.ttf?url";
import paperlogyBoldUrl from "./assets/fonts/Paperlogy-7Bold.ttf?url";
import penUrl from "./assets/fonts/NanumPenScript-Regular.ttf?url";
import d2codingUrl from "./assets/fonts/D2Coding-Regular.ttf?url";

// 같은 목록을 편집 화면·HTML 편집 iframe·PDF 인쇄 창에 사용한다.
// 글꼴 파일은 문서에서 그 글꼴을 쓸 때만 내려받는다. 이름은 컴퓨터에 설치된 글꼴 이름과 같게 둔다 (내보낸 HTML이 받는 쪽 글꼴로도 보이게).
const faces = [
  ["Pretendard", pretendardUrl, "45 920", "woff2"],
  ["Source Code Pro", codeRegularUrl, "400", "woff2"],
  ["Source Code Pro", codeBoldUrl, "600", "woff2"],
  ["Noto Sans KR", notoUrl, "100 900", "truetype"],
  ["NanumGothic", nanumUrl, "400", "opentype"],
  ["NanumGothic", nanumBoldUrl, "700", "opentype"],
  ["NanumBarunGothic", barunUrl, "400", "opentype"],
  ["NanumBarunGothic", barunBoldUrl, "700", "opentype"],
  ["NanumMyeongjo", myeongjoUrl, "400", "truetype"],
  ["NanumMyeongjo", myeongjoBoldUrl, "700", "truetype"],
  // 리디바탕은 굵은 글꼴이 없다 (굵게는 브라우저가 흉내 낸다)
  ["RIDIBatang", ridiUrl, "400", "opentype"],
  // 공식 가변 글꼴(Variable.ttf)은 Chromium이 읽지 못해(OTS 오류) 보통·굵게 두 파일을 쓴다
  ["NanumSquare Neo", squareNeoUrl, "400", "truetype"],
  ["NanumSquare Neo", squareNeoBoldUrl, "700", "truetype"],
  ["Paperlogy", paperlogyUrl, "400", "truetype"],
  ["Paperlogy", paperlogyBoldUrl, "700", "truetype"],
  ["Nanum Pen Script", penUrl, "400", "truetype"],
  ["D2Coding", d2codingUrl, "400", "truetype"],
];
export const FONT_CSS = faces.map(([family, url, weight, format]) =>
  `@font-face{font-family:"${family}";font-weight:${weight};font-style:normal;font-display:swap;src:url("${new URL(url, window.location.href).href}") format("${format}")}`
).join("\n");
