// 탭 줄 화면의 통로 (데스크톱 tabsPreload.cjs의 window.wenoteTabs)
import { forwardKeys, openDroppedDocuments, shell } from "./bridge.js";

window.wenoteTabs = shell?.connectTabs(window) || null;
forwardKeys(window);
openDroppedDocuments(window, { blockOthers: true });
