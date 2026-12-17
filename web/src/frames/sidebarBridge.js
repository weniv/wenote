// 사이드바 화면의 통로 (데스크톱 sidebarPreload.cjs의 window.wenoteSidebar)
import { forwardKeys, openDroppedDocuments, shell } from "./bridge.js";

window.wenoteSidebar = shell?.connectSidebar(window) || null;
forwardKeys(window);
openDroppedDocuments(window, { blockOthers: true });
// 폭 바꾸기: 데스크톱은 메인이 화면의 마우스 자리를 읽는다. 웹판은 사이드바가 마우스 자리를 알려 준다.
window.addEventListener("pointermove", (event) => shell?.sidebarPointer(event.clientX), true);
