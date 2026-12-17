// AI 통로(앱 쪽): MCP 서버(desktop/mcp)가 켜져 있는 앱에 부탁을 보내는 곳. 지금은 "이 폴더를 보게 해 달라"는 부탁 하나다.
//
// 앱이 켜지면 이름 있는 통로(Windows: \\.\pipe\…, Mac·리눅스: 사용자 데이터 폴더의 소켓)를 열고, 통로 이름과 매번 새로 만든
// 열쇠(token)를 ai-session.json에 함께 적는다(main.cjs의 writeAiSession). MCP 서버는 그 파일을 읽어 연결한다(mcp/appBridge.cjs).
// 한 줄에 JSON 하나: { id, token, method, params } → { id, result } 또는 { id, error: { message } }
// (wecut의 aiBridge.cjs와 같은 방식이다.)
const crypto = require("node:crypto");
const fs = require("node:fs");
const net = require("node:net");
const os = require("node:os");
const path = require("node:path");

// 부탁 한 줄이 이보다 길면 끊는다 (폴더 경로와 까닭 몇 줄이면 된다)
const MAX_LINE = 64 * 1024;

/**
 * 통로 이름. 사용자마다 다르게 (같은 컴퓨터의 다른 사용자와 섞이지 않게).
 * Windows 파이프는 같은 컴퓨터의 누구나 같은 이름으로 먼저 만들 수 있으므로, 켤 때마다 바뀌는 무작위 값을 붙여 미리 짐작할 수 없게 한다
 * (남이 먼저 만든 파이프로 MCP 서버가 열쇠·경로를 보내고 가짜 답을 믿지 않게). MCP 서버는 ai-session.json에서 이름을 읽는다.
 */
const pipePath = (userDataDir, platform = process.platform, nonce = crypto.randomBytes(8).toString("hex")) => {
  if (platform === "win32") {
    let user = "";
    try {
      user = os.userInfo().username;
    } catch {
      // 사용자 이름을 못 읽어도 폴더 경로로 나뉜다
    }
    const hash = crypto.createHash("sha1").update(`${user}|${userDataDir}`).digest("hex").slice(0, 12);
    return `\\\\.\\pipe\\wenote-${hash}-${nonce}`;
  }
  return path.join(userDataDir, "ai.sock");
};

/**
 * @param {{ userDataDir: string, handlers: Record<string, (params: object) => Promise<any>>, onReady?: () => void, pipe?: string }} options
 * @returns {{ pipe: string, token: string, listening: boolean, stop: () => void }}
 *   listening: 통로를 실제로 열었는가. 연 뒤에만 이름·열쇠를 ai-session.json에 적는다 (main.cjs writeAiSession).
 *   못 열었는데 적으면 MCP 서버가 남이 먼저 만든 같은 이름 통로로 열쇠를 보낼 수 있다.
 */
const startBridge = ({ userDataDir, handlers, onReady, pipe = pipePath(userDataDir) }) => {
  const token = crypto.randomBytes(24).toString("hex");
  let listening = false;
  if (process.platform !== "win32") fs.rmSync(pipe, { force: true });

  const reply = (socket, message) => {
    if (!socket.destroyed) socket.write(`${JSON.stringify(message)}\n`);
  };

  const handleLine = async (socket, line) => {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }
    const { id, method, params } = message || {};
    // 열쇠는 사용자 데이터 폴더에만 적혀 있다. 같은 컴퓨터의 다른 프로그램이 함부로 부탁하지 못하게 한다.
    if (typeof message?.token !== "string" || message.token.length !== token.length ||
        !crypto.timingSafeEqual(Buffer.from(message.token), Buffer.from(token))) {
      reply(socket, { id, error: { message: "열쇠가 맞지 않아요.", code: "AUTH" } });
      return;
    }
    if (method === "ping") {
      reply(socket, { id, result: { ok: true } });
      return;
    }
    const handler = typeof method === "string" && Object.hasOwn(handlers, method) ? handlers[method] : null;
    if (!handler) {
      reply(socket, { id, error: { message: `알 수 없는 부탁: ${method}`, code: "METHOD" } });
      return;
    }
    try {
      reply(socket, { id, result: await handler(params && typeof params === "object" ? params : {}) });
    } catch (error) {
      reply(socket, { id, error: { message: error.message || String(error), code: error.code || "APP" } });
    }
  };

  const server = net.createServer((socket) => {
    socket.setEncoding("utf8");
    let buffer = "";
    socket.on("data", (chunk) => {
      buffer += chunk;
      if (buffer.length > MAX_LINE) {
        socket.destroy();
        return;
      }
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
        handleLine(socket, line);
      }
    });
    socket.on("error", () => {});
  });

  server.on("error", (error) => {
    // 통로를 못 열어도 앱은 쓸 수 있다 (AI가 폴더 허락을 부탁하지 못할 뿐). 이름·열쇠는 적지 않는다.
    listening = false;
    console.error("[wenote] AI 통로를 열지 못했어요.", error.message);
  });
  server.listen(pipe, () => {
    if (process.platform !== "win32") fs.chmodSync(pipe, 0o600);
    listening = true;
    onReady?.();
  });

  return {
    pipe,
    token,
    get listening() {
      return listening;
    },
    stop() {
      listening = false;
      server.close();
      if (process.platform !== "win32") fs.rmSync(pipe, { force: true });
    },
  };
};

module.exports = { pipePath, startBridge };
