// 빌드한 화면과 실제 Electron 프로세스를 임시 사용자 폴더로 검증한다.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../", import.meta.url));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), "wenote-smoke-"));
const env = { ...process.env, WENOTE_SMOKE_ROOT: temp, WENOTE_SMOKE_APP: process.argv.includes("--packaged") ? path.join(root, "release/win-unpacked/resources/app.asar") : root };
delete env.ELECTRON_RUN_AS_NODE;
delete env.WENOTE_DEV_URL;
const child = spawn(require("electron"), [path.join(root, "scripts/desktop-smoke.cjs")], { env, stdio: "inherit", windowsHide: true });
const result = await new Promise((resolve) => {
  child.on("error", (error) => { console.error(error); resolve(1); });
  child.on("exit", (code) => resolve(code ?? 1));
});
// Electron의 백그라운드 프로세스가 파일을 닫을 시간을 준다.
await new Promise((resolve) => setTimeout(resolve, 500));
fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 });
process.exitCode = result;
