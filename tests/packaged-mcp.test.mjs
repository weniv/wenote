// 설치판에서 MCP 서버가 뜨는지: 서버가 부르는 파일이 모두 app.asar 밖에 풀리는지 본다.
// 서버는 app.asar.unpacked 안에서 돌아 app.asar 안의 파일을 부르지 못한다. 개발 폴더에서는 모든 파일이 있어 이 빠짐이 드러나지 않는다
// (0.11.0: images.cjs를 asarUnpack에 넣지 않아 설치판의 AI 연결이 모두 실패했다).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));

/** electron-builder.yml의 asarUnpack 목록 */
const unpackList = () => {
  const lines = fs.readFileSync(path.join(root, "electron-builder.yml"), "utf8").split(/\r?\n/);
  const start = lines.indexOf("asarUnpack:");
  assert.ok(start >= 0, "electron-builder.yml에 asarUnpack이 없다");
  const list = [];
  for (const line of lines.slice(start + 1)) {
    const item = /^\s+- (.+)$/.exec(line);
    if (!item) break;
    list.push(item[1].replace(/^"|"$/g, ""));
  }
  return list;
};

test("설치판에 풀리는 파일만으로 MCP 서버가 떠서 도구 목록을 준다", (t) => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), "wenote-unpacked-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  // fs.cpSync는 한글 경로에서 Node가 죽어(Windows) 파일마다 옮긴다
  const copy = (name) => {
    const from = path.join(root, name);
    if (fs.statSync(from).isDirectory()) return fs.readdirSync(from).forEach((child) => copy(`${name}/${child}`));
    fs.mkdirSync(path.dirname(path.join(temp, name)), { recursive: true });
    return fs.copyFileSync(from, path.join(temp, name));
  };
  for (const item of unpackList()) copy(item.replace(/\/\*\*$/, ""));
  const ask = (id, method, params = {}) => JSON.stringify({ jsonrpc: "2.0", id, method, params });
  const output = execFileSync(process.execPath, [path.join(temp, "desktop/mcp/server.cjs"), "--user-data", path.join(temp, "user")], {
    input: `${ask(1, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" } })}\n${ask(2, "tools/list")}\n`,
    encoding: "utf8",
    timeout: 20000,
    env: { ...process.env, NODE_OPTIONS: "" },
  });
  const answers = output.trim().split("\n").map((line) => JSON.parse(line));
  const tools = answers.find((answer) => answer.id === 2)?.result?.tools.map((tool) => tool.name);
  assert.ok(tools?.includes("read_note"));
  assert.ok(tools.includes("add_image"));
});
