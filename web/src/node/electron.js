// 웹판에는 Electron이 없다. desktop/main/exporter.cjs의 HTML 내보내기만 쓰므로 불러오기만 되게 둔다.
export const BrowserWindow = null;
export default { BrowserWindow };
