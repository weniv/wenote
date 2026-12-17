// MCP 서버 → 켜져 있는 wenote 앱으로 가는 통로.
//
// 앱은 켜질 때 사용자 데이터 폴더의 ai-session.json에 통로 이름(pipe)과 열쇠(token)를 적는다 (main/aiBridge.cjs, main.cjs의 writeAiSession).
// 여기서는 그 통로로 한 줄에 JSON 하나씩 주고받는다: { id, token, method, params } → { id, result } 또는 { id, error }.
const fs = require("node:fs");
const net = require("node:net");
const path = require("node:path");

class BridgeError extends Error {
  constructor(message, code = "BRIDGE") {
    super(message);
    this.code = code;
  }
}

/** 켜져 있는 앱의 통로 정보. 앱이 꺼져 있거나 통로가 없는 예전 판이면 null */
const readSession = (userDataDir) => {
  let session;
  try {
    session = JSON.parse(fs.readFileSync(path.join(userDataDir, "ai-session.json"), "utf8"));
  } catch {
    return null;
  }
  if (!session || typeof session.pipe !== "string" || typeof session.token !== "string") return null;
  // 앱이 갑자기 꺼져 파일만 남은 경우
  try {
    process.kill(session.pid, 0);
  } catch (error) {
    if (error.code !== "EPERM") return null;
  }
  return session;
};

/**
 * 앱에 부탁 하나를 보내고 답을 기다린다.
 * @param {{ pipe: string, token: string }} session
 */
const callApp = (session, method, params = {}, { timeout = 120_000 } = {}) =>
  new Promise((resolve, reject) => {
    const socket = net.connect(session.pipe);
    const id = Math.random().toString(36).slice(2);
    let buffer = "";
    let settled = false;
    const finish = (error, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(error);
      else resolve(value);
    };
    const timer = setTimeout(() => finish(new BridgeError("wenote가 답하지 않아요.", "TIMEOUT")), timeout);
    socket.setEncoding("utf8");
    socket.on("connect", () => socket.write(`${JSON.stringify({ id, token: session.token, method, params })}\n`));
    socket.on("data", (chunk) => {
      buffer += chunk;
      let newline = buffer.indexOf("\n");
      while (newline >= 0) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        newline = buffer.indexOf("\n");
        let message;
        try {
          message = JSON.parse(line);
        } catch {
          continue;
        }
        if (message?.id !== id) continue;
        if (message.error) finish(new BridgeError(message.error.message || "앱에서 처리하지 못했어요.", message.error.code || "APP"));
        else finish(null, message.result);
      }
    });
    socket.on("error", (error) => finish(new BridgeError(`wenote에 닿지 못했어요 (${error.code || error.message}).`, "UNREACHABLE")));
    socket.on("close", () => finish(new BridgeError("wenote와의 연결이 끊겼어요.", "CLOSED")));
  });

/** 켜져 있는 앱에 부탁한다. 앱이 꺼져 있으면 UNREACHABLE */
const askApp = async (userDataDir, method, params, options) => {
  const session = readSession(userDataDir);
  if (!session) throw new BridgeError("wenote가 꺼져 있어요.", "UNREACHABLE");
  return callApp(session, method, params, options);
};

module.exports = { BridgeError, askApp, callApp, readSession };
