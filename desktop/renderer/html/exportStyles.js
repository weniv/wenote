// 내보내기(HTML·PDF)에 넣는 본문 서식. 편집 화면·미리보기와 같은 CSS를 글자로 묶어 둔다(Vite ?inline).
// 쪽 윤곽 서식(printTypography.css)까지 같아서, 쪽 윤곽 화면에서 본 줄바꿈·쪽 나눔이 PDF와 같다.
import themeCss from "../../../editor/styles/theme.css?inline";
import previewCss from "@uiw/react-markdown-preview/markdown.css?inline";
import rendererCss from "../../../editor/styles/MDRenderer.scss?inline";
import chartCss from "../../../editor/components/ChartBlock.scss?inline";
import printCss from "../page/printTypography.css?inline";

export const EDITOR_STYLES = [themeCss, previewCss, rendererCss, chartCss, printCss].join("\n");
