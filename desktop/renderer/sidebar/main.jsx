// 창 왼쪽 사이드바 화면 (main.cjs createSidebar). 작업 폴더의 문서 목록을 보여 준다.
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "../fonts.css";
import "./sidebar.css";
import Sidebar from "./Sidebar";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <Sidebar />
  </StrictMode>
);
