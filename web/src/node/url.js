// 브라우저에서 쓰는 node:url. 웹판의 경로는 "/폴더/문서.md" 모양이라 file: 주소와 그대로 오간다.
export const fileURLToPath = (value) => decodeURIComponent(new URL(String(value)).pathname);
export const pathToFileURL = (filePath) => new URL(`file://${String(filePath).split("/").map(encodeURIComponent).join("/")}`);
export default { fileURLToPath, pathToFileURL };
