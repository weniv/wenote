// AI가 볼 폴더 밖 파일: 오류 안내와 request_folder_access(앱에 묻고 허락하면 더하기). 실제 통로(이름 있는 파이프)로 검사하고 묻는 창만 가짜다.
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { createNotes } = require("../desktop/mcp/notes.cjs");
const { TOOLS, createServer } = require("../desktop/mcp/server.cjs");
const { startBridge } = require("../desktop/main/aiBridge.cjs");
const { askApp, callApp, readSession } = require("../desktop/mcp/appBridge.cjs");
const { cleanReason, createFolderAccess, isCovered } = require("../desktop/main/folderAccess.cjs");

const setup = () => {
  const root = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), "wenote-access-")));
  const notesDir = path.join(root, "노트");
  const otherDir = path.join(root, "다른 폴더");
  const userDataDir = path.join(root, "userData");
  for (const dir of [notesDir, otherDir, userDataDir]) fs.mkdirSync(dir);
  fs.writeFileSync(path.join(otherDir, "보고서.md"), "# 보고서\n");
  const settingsFile = path.join(userDataDir, "settings.json");
  fs.writeFileSync(settingsFile, JSON.stringify({ aiFolders: [notesDir] }));
  const settings = {
    get: () => JSON.parse(fs.readFileSync(settingsFile, "utf8")).aiFolders,
    set: (folders) => fs.writeFileSync(settingsFile, JSON.stringify({ aiFolders: folders })),
  };
  return { root, notesDir, otherDir, userDataDir, settings };
};

/** MCP 서버를 만들고 도구 하나씩 부른다 */
const makeServer = (userDataDir, ask) => {
  const replies = [];
  const server = createServer({ userDataDir, write: (message) => replies.push(message), ...(ask ? { ask } : {}) });
  return {
    call: async (name, args) => {
      replies.length = 0;
      await server.handle({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } });
      return replies[0].result;
    },
  };
};

test("폴더 밖 파일 오류: 등록하는 메뉴 자리와 request_folder_access 도구를 함께 알린다", async () => {
  const { otherDir, userDataDir } = setup();
  const notes = createNotes({ userDataDir });
  await assert.rejects(notes.tools.read_note({ path: path.join(otherDir, "보고서.md") }), (error) => {
    assert.match(error.message, /노트 폴더 밖/);
    assert.match(error.message, /request_folder_access/);
    assert.match(error.message, /AI → AI가 볼 노트 폴더…/);
    assert.match(error.message, /settings\.json을 직접 고치지 마세요/);
    return true;
  });
});

test("MCP 도구 목록에 request_folder_access가 있고, 경로는 꼭, 까닭은 골라서 준다", () => {
  const tool = TOOLS.find((item) => item.name === "request_folder_access");
  assert.ok(tool);
  assert.deepEqual(tool.inputSchema.required, ["path"]);
  assert.ok(tool.inputSchema.properties.reason);
});

test("폴더 허락(앱 쪽): 허락할 때만 더하고, 거절하면 그대로, 이미 있는 폴더는 묻지 않는다", async () => {
  const { notesDir, otherDir, settings } = setup();
  const asked = [];
  let answer = false;
  const access = createFolderAccess({
    getFolders: settings.get,
    setFolders: settings.set,
    confirm: async (request) => {
      asked.push(request);
      return answer;
    },
  });
  assert.deepEqual(await access.request({ folder: otherDir, reason: "보고서를 읽으려고\u0007" }), { status: "denied", folder: otherDir });
  assert.deepEqual(settings.get(), [notesDir]);
  assert.equal(asked[0].reason, "보고서를 읽으려고");

  answer = true;
  assert.deepEqual(await access.request({ folder: otherDir }), { status: "granted", folder: otherDir });
  assert.deepEqual(settings.get(), [notesDir, otherDir]);

  // 이미 있는 폴더·그 안 폴더는 묻지 않는다
  fs.mkdirSync(path.join(otherDir, "안"));
  assert.equal((await access.request({ folder: path.join(otherDir, "안") })).status, "already");
  assert.equal(asked.length, 2);

  // 상대 경로·없는 폴더·드라이브 전체는 묻지 않고 거절
  await assert.rejects(access.request({ folder: "노트" }), /절대 경로/);
  await assert.rejects(access.request({ folder: path.join(otherDir, "없음") }), /없어요/);
  await assert.rejects(access.request({ folder: path.parse(otherDir).root }), /드라이브 전체/);
  assert.equal(asked.length, 2);
});

test("폴더 허락(앱 쪽): 동시에 온 부탁은 묻는 창을 하나씩 띄운다", async () => {
  const { otherDir, root, settings } = setup();
  const third = path.join(root, "셋째");
  fs.mkdirSync(third);
  let open = 0;
  let maxOpen = 0;
  const access = createFolderAccess({
    getFolders: settings.get,
    setFolders: settings.set,
    confirm: async () => {
      open += 1;
      maxOpen = Math.max(maxOpen, open);
      await new Promise((resolve) => setTimeout(resolve, 20));
      open -= 1;
      return true;
    },
  });
  await Promise.all([access.request({ folder: otherDir }), access.request({ folder: third })]);
  assert.equal(maxOpen, 1);
  assert.equal(settings.get().length, 3);
});

test("request_folder_access: 켜진 앱에 통로로 묻고, 허락하면 그 폴더 문서를 읽는다 (파일 경로를 주면 그 폴더)", async (t) => {
  const { otherDir, userDataDir, settings } = setup();
  const answers = [true];
  const asked = [];
  const access = createFolderAccess({
    getFolders: settings.get,
    setFolders: settings.set,
    confirm: async (request) => {
      asked.push(request);
      return answers.shift() ?? false;
    },
  });
  const pipe = process.platform === "win32" ? `\\\\.\\pipe\\wenote-test-${process.pid}-${Date.now()}` : path.join(userDataDir, "ai.sock");
  const bridge = await new Promise((resolve) => {
    const started = startBridge({ userDataDir, pipe, handlers: { requestFolderAccess: (params) => access.request(params) }, onReady: () => resolve(started) });
  });
  t.after(() => bridge.stop());
  fs.writeFileSync(path.join(userDataDir, "ai-session.json"), JSON.stringify({ pid: process.pid, pipe: bridge.pipe, token: bridge.token, documents: [] }));
  assert.ok(readSession(userDataDir));

  const server = makeServer(userDataDir);
  const granted = await server.call("request_folder_access", { path: path.join(otherDir, "보고서.md"), reason: "보고서를 요약하려고" });
  assert.equal(granted.isError, undefined);
  assert.match(granted.content[0].text, /허락해서/);
  assert.deepEqual(asked, [{ folder: otherDir, reason: "보고서를 요약하려고" }]);
  const read = await server.call("read_note", { path: path.join(otherDir, "보고서.md") });
  assert.equal(read.content[0].text, "# 보고서\n");

  // 이미 볼 수 있으면 앱에 묻지 않는다
  const already = await server.call("request_folder_access", { path: otherDir });
  assert.match(already.content[0].text, /이미 볼 수 있어요/);
  assert.equal(asked.length, 1);

  // 거절
  const denyDir = path.join(path.dirname(otherDir), "비밀");
  fs.mkdirSync(denyDir);
  const denied = await server.call("request_folder_access", { path: denyDir });
  assert.equal(denied.isError, true);
  assert.match(denied.content[0].text, /거절/);
  assert.ok(!settings.get().includes(denyDir));

  // 열쇠가 틀리면 앱이 받지 않는다 (묻는 창도 뜨지 않는다)
  const before = asked.length;
  await assert.rejects(callApp({ pipe: bridge.pipe, token: "x".repeat(48) }, "requestFolderAccess", { folder: denyDir }), /열쇠가 맞지 않아요/);
  await assert.rejects(callApp({ pipe: bridge.pipe, token: "짧음" }, "requestFolderAccess", { folder: denyDir }), /열쇠가 맞지 않아요/);
  assert.equal(asked.length, before);
  assert.deepEqual(await askApp(userDataDir, "ping"), { ok: true });
});

test("request_folder_access: 앱이 꺼져 있으면 켜 달라고 안내하고 아무것도 더하지 않는다", async () => {
  const { otherDir, userDataDir, settings, notesDir } = setup();
  const server = makeServer(userDataDir);
  const result = await server.call("request_folder_access", { path: otherDir });
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /꺼져 있어/);
  assert.match(result.content[0].text, /AI → AI가 볼 노트 폴더…/);
  assert.deepEqual(settings.get(), [notesDir]);

  // 꺼진 앱이 남긴 세션 파일(죽은 pid)도 꺼진 것으로 본다
  fs.writeFileSync(path.join(userDataDir, "ai-session.json"), JSON.stringify({ pid: 2 ** 22 + 12345, pipe: "x", token: "y" }));
  assert.equal(readSession(userDataDir), null);

  // 사용자가 답하지 않아 기다리다 끝나면 다시 해 보라고 한다
  const slow = makeServer(userDataDir, async () => {
    throw Object.assign(new Error("늦음"), { code: "TIMEOUT" });
  });
  assert.match((await slow.call("request_folder_access", { path: otherDir })).content[0].text, /아직 답하지 않았어요/);
});

test("폴더 허락 도우미: 안쪽 폴더 판정과 까닭 다듬기", () => {
  const base = path.resolve(os.tmpdir(), "a");
  assert.ok(isCovered(path.join(base, "b"), [base]));
  assert.ok(isCovered(base, [base]));
  assert.ok(!isCovered(`${base}b`, [base]));
  assert.equal(cleanReason("가".repeat(400)).length, 301);
  assert.equal(cleanReason(null), "");
});

test("AI 통로 이름은 켤 때마다 바뀌고(Windows), 통로를 연 뒤에만 listening이 된다 (남이 먼저 연 같은 이름이면 false)", async (t) => {
  const { pipePath } = require("../desktop/main/aiBridge.cjs");
  const dir = "C:\\Users\\me\\AppData\\Roaming\\wenote";
  const first = pipePath(dir, "win32");
  const second = pipePath(dir, "win32");
  assert.match(first, /^\\\\\.\\pipe\\wenote-[0-9a-f]{12}-[0-9a-f]{16}$/);
  assert.notEqual(first, second);
  assert.equal(pipePath(dir, "win32", "abc").endsWith("-abc"), true);

  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), "wenote-bridge-"));
  t.after(() => fs.rmSync(userDataDir, { recursive: true, force: true }));
  const pipe = process.platform === "win32" ? `\\\\.\\pipe\\wenote-test-taken-${process.pid}-${Date.now()}` : path.join(userDataDir, "ai.sock");
  const bridge = await new Promise((resolve) => {
    const started = startBridge({ userDataDir, pipe, handlers: {}, onReady: () => resolve(started) });
    assert.equal(started.listening, false);
  });
  assert.equal(bridge.listening, true);
  // 같은 이름 통로를 이미 누가 열었으면 열지 못하고 listening은 false로 남는다 (세션 파일에 적지 않는다)
  if (process.platform === "win32") {
    const errors = [];
    const original = console.error;
    console.error = (...args) => errors.push(args.join(" "));
    try {
      const second = startBridge({ userDataDir, pipe, handlers: {} });
      await new Promise((resolve) => setTimeout(resolve, 300));
      assert.equal(second.listening, false);
      assert.ok(errors.some((line) => line.includes("AI 통로를 열지 못했어요")));
      second.stop();
    } finally {
      console.error = original;
    }
  }
  bridge.stop();
  assert.equal(bridge.listening, false);
});
