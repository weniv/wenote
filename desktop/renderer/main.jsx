import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App";
import ErrorBoundary from "./ErrorBoundary";
import { FONT_CSS } from "./bundledFonts";
import "./desktop.css";
import "./page/printTypography.css";
import { PAGE_GAP_CSS } from "./page/pageGaps";

// 쪽 윤곽 간격 서식 (HTML 편집 화면 iframe에도 같은 서식을 넣는다)
const gapStyle = document.createElement("style");
gapStyle.textContent = FONT_CSS + PAGE_GAP_CSS;
document.head.appendChild(gapStyle);

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>
);
