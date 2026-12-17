import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import { parse as parseToml } from "smol-toml";
const parse = (text) => structuredClone(parseToml(text));
const require = createRequire(import.meta.url);
const config = require("../desktop/main/chatgptConfig.cjs");
const claude = require("../desktop/main/claudeConfig.cjs");
const entry = { command: 'C:\\Program Files\\wenote\\wenote.exe', args: ["C:\\노트 폴더\\server.cjs", "--user-data", "C:\\사용자"], env: { ELECTRON_RUN_AS_NODE: "1" }, enabled: true };

test("ChatGPT 연결은 다른 설정·주석·CRLF를 보존하고 백업하며 중복 추가하지 않는다", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wenote-chatgpt-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "config.toml");
  const original = '# 내 설정\r\nmodel = "example"\r\n[mcp_servers.other]\r\ncommand = "other"\r\n';
  fs.writeFileSync(file, original);
  assert.deepEqual(config.installServer(entry, file), [file]);
  const saved = fs.readFileSync(file, "utf8");
  assert.ok(saved.startsWith(original));
  assert.ok(!/(?<!\r)\n/.test(saved));
  assert.deepEqual(parse(saved).mcp_servers.wenote, entry);
  assert.equal(fs.readFileSync(`${file}.wenote-backup`, "utf8"), original);
  assert.deepEqual(config.installServer(entry, file), []);
  config.installServer({ ...entry, command: "moved.exe" }, file);
  assert.equal(config.readServerEntry(file).command, "moved.exe");
  config.uninstallServer(file);
  assert.deepEqual(parse(fs.readFileSync(file, "utf8")), parse(original));
  assert.equal(config.readServerEntry(file), null);
  assert.deepEqual(config.uninstallServer(file), []);
});

test("ChatGPT 설정: 새 파일·사용자 CODEX_HOME·따옴표 테이블과 중첩 환경 변수", () => {
  assert.equal(config.configPath({ CODEX_HOME: path.resolve("custom") }), path.resolve("custom", "config.toml"));
  assert.deepEqual(parse(config.updatedText("", entry)).mcp_servers.wenote, entry);
  const original = '[mcp_servers."wenote"]\ncommand = "old"\n[mcp_servers."wenote".env]\nOLD = "1"\n[features]\nx = true\n';
  const result = parse(config.updatedText(original, entry));
  assert.deepEqual(result, { mcp_servers: { wenote: entry }, features: { x: true } });
});

test("ChatGPT 설정: 깨진 TOML과 안전하게 수정할 수 없는 표기는 원본을 덮어쓰지 않는다", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wenote-chatgpt-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "config.toml");
  for (const original of ['broken = [', 'mcp_servers = { wenote = { command = "old" } }\n', 'description = """\n[mcp_servers.wenote]\nnot a real table\n"""\n']) {
    fs.writeFileSync(file, original);
    assert.throws(() => config.installServer(entry, file));
    assert.equal(fs.readFileSync(file, "utf8"), original);
    assert.ok(!fs.existsSync(`${file}.wenote-backup`));
  }
});

test("Claude 설정: 여러 설치 경로 중 잘못된 설정이 있으면 어떤 파일도 먼저 고치지 않는다", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wenote-claude-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const good = path.join(dir, "good.json");
  const bad = path.join(dir, "bad.json");
  const original = JSON.stringify({ mcpServers: { wenote: entry } });
  fs.writeFileSync(good, original);
  fs.writeFileSync(bad, JSON.stringify({ mcpServers: [] }));
  assert.throws(() => claude.installServer({ command: "moved" }, [good, bad]), /JSON 형식 오류/);
  assert.throws(() => claude.uninstallServer([good, bad]), /JSON 형식 오류/);
  assert.equal(fs.readFileSync(good, "utf8"), original);
});
