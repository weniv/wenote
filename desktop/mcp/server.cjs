// wenote MCP 서버: Claude Desktop이 wenote 노트를 읽고 고치는 통로 (Model Context Protocol, 표준 입출력).
//
// Claude Desktop이 wenote 실행 파일을 Node 모드(ELECTRON_RUN_AS_NODE=1)로 이 파일과 함께 띄운다. 따로 Node를 설치하지 않아도 된다.
// 설정은 앱 메뉴 AI → Claude Desktop에 연결…이 claude_desktop_config.json에 넣는다 (main/claudeConfig.cjs).
//   wenote.exe <이 파일> --user-data <앱 사용자 데이터 폴더> [--app <개발 실행의 앱 폴더>]
// 표준 출력에는 프로토콜 메시지(한 줄에 JSON 하나)만 쓴다. 기록은 표준 오류로 남긴다.
const path = require("node:path");
const { spawn } = require("node:child_process");
const readline = require("node:readline");
const { NoteError, createNotes } = require("./notes.cjs");
const { askApp } = require("./appBridge.cjs");

/** 앱 판 번호. 설치판에서는 이 파일이 app.asar 밖에 있고 package.json은 app.asar 안에 있다. */
const appVersion = () => {
  for (const dir of [path.join(__dirname, "../.."), path.join(__dirname.replace(/app\.asar\.unpacked(?=[\\/]|$)/, "app.asar"), "../..")]) {
    try {
      return require(path.join(dir, "package.json")).version;
    } catch {
      // 다음 자리를 본다
    }
  }
  return "0.0.0";
};

const SERVER_INFO = { name: "wenote", title: "wenote 노트", version: appVersion() };
const PROTOCOL_VERSIONS = ["2025-06-18", "2025-03-26", "2024-11-05"];

const INSTRUCTIONS = `wenote는 마크다운(.md) 노트 앱이다. 노트는 이 컴퓨터의 평범한 마크다운 파일이다.
- 하위 문서(문서 안의 문서): '노트.md'의 하위 문서는 '노트/' 폴더 안에 두고, 위 문서에는 [제목](노트/제목.md) 링크 한 줄을 둔다. 새로 만들 때는 create_subpage를 쓴다.
- 사용자가 "이 문서", "지금 보는 문서"라고 하면 get_open_notes로 wenote에서 지금 보는 문서를 찾는다.
- 고칠 때는 read_note로 읽은 뒤 edit_note로 필요한 곳만 바꾼다. 문서 전체를 다시 쓸 때만 write_note를 쓴다.
- 저장하지 않은 고친 내용이 있는 문서는 고칠 수 없다. 그러면 사용자에게 wenote에서 먼저 저장해 달라고 한다.
- 그림·그래프·도표도 넣을 수 있다(사람이 화면에서 하는 것과 같은 글이 된다):
  · 그림: add_image(image_path 또는 image_base64, alt, after_text, width). 문서 옆 images/에 저장하고 문서에 그림 줄을 넣는다. 마크다운에 ![설명](주소)를 직접 쓰지 않는다.
  · 떠 있는 그림(도장·서명·워터마크): add_image에 layer("front" 글 위, "behind" 글 뒤)와 x_mm·y_mm(앞 블록 바로 아래에서 오른쪽·아래로 mm, 음수 가능)·width_mm를 주면 글 흐름 밖에 mm 자리로 놓인다(after_text는 기준 블록). 이미 있는 그림은 set_image로 띄우기·풀기(layer "inline")·자리 옮기기·크기·겹침 차례(order: front 맨 앞·back 맨 뒤·forward·backward)·다른 블록 뒤로 옮기기(move_after_text)를 한다. 그림 줄 HTML을 직접 쓰지 않는다.
  · 그래프: 언어가 chart인 코드 블록. 첫 줄들에 type(bar·hbar·stack·line·area·scatter·pie·donut)·title·x(가로축 칸)·y(값 칸, 쉼표로 여러 개), 빈 줄 하나, 그 아래 CSV(첫 줄은 칸 이름). 줄 모양 예(각 줄을 실제 줄바꿈으로 적는다): "type: bar", "title: 월별 매출", "x: 월", "y: 매출, 비용", 빈 줄, "월,매출,비용", "1월,120,80". 자료는 블록 안에 적고, 그림은 wenote가 그린다(그림 파일을 만들지 않는다).
  · 다이어그램: 언어가 mermaid인 코드 블록(flowchart·sequenceDiagram 등). wenote가 그림으로 그린다.
  · 표: 마크다운 표(| 칸 | 칸 | 와 |---|---| 줄).
- 마크다운 원문을 그대로 지키는 앱이다. 바꾸라고 하지 않은 줄의 표기(목록 기호, 표 정렬, 빈 줄)는 건드리지 않는다.
- AI가 볼 수 있는 노트 폴더 밖 문서가 필요하면 request_folder_access로 사용자에게 허락을 받는다. 앱 설정 파일(settings.json)을 직접 고치지 않는다.`;

const pathProperty = (description) => ({ type: "string", description });

const TOOLS = [
  {
    name: "list_notes",
    title: "노트 목록",
    description: "노트 폴더의 문서(.md·HTML·SVG) 목록과 wenote에 열린 문서. 하위 문서는 '문서 이름' 폴더 안에 있다.",
    inputSchema: {
      type: "object",
      properties: { folder: pathProperty("이 폴더만 본다 (선택). 노트 폴더 안이어야 한다.") },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "get_open_notes",
    title: "wenote에 열린 문서",
    description: "지금 wenote 탭에 열린 문서들. 지금 보는 문서와 저장하지 않은 고친 내용이 있는지 알려 준다.",
    inputSchema: { type: "object", properties: {} },
    annotations: { readOnlyHint: true },
  },
  {
    name: "read_note",
    title: "노트 읽기",
    description: "문서의 마크다운 원문을 읽는다. 긴 문서는 줄 단위로 나눠 주고 이어 읽을 from_line을 알려 준다.",
    inputSchema: {
      type: "object",
      properties: {
        path: pathProperty("문서 경로. 절대 경로 또는 첫 번째 노트 폴더 기준 상대 경로"),
        from_line: { type: "integer", minimum: 1, description: "이 줄부터 읽는다 (선택, 1부터). 긴 문서를 이어 읽을 때 쓴다." },
        from_char: { type: "integer", minimum: 0, description: "from_line 줄 안에서 이 글자 위치부터 읽는다 (선택, 0부터). 한 줄이 아주 길어 앞부분만 받았을 때, 안내된 값으로 이어 읽는다." },
      },
      required: ["path"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "search_notes",
    title: "노트에서 찾기",
    description: "노트 폴더의 문서에서 글을 찾는다 (대소문자 구분 없음). 경로:줄: 내용으로 돌려준다.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string", description: "찾을 말" }, folder: pathProperty("이 폴더에서만 찾는다 (선택)") },
      required: ["query"],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "edit_note",
    title: "노트 고치기",
    description: "문서에서 old_text를 글자 그대로 찾아 new_text로 바꾼다. old_text는 한 곳만 가리켜야 한다 (replace_all이면 모두).",
    inputSchema: {
      type: "object",
      properties: {
        path: pathProperty("문서 경로"),
        old_text: { type: "string", description: "바꿀 글 (read_note로 읽은 원문 그대로)" },
        new_text: { type: "string", description: "새 글" },
        replace_all: { type: "boolean", description: "모두 바꾸기 (기본 false)" },
      },
      required: ["path", "old_text", "new_text"],
    },
    annotations: { destructiveHint: false },
  },
  {
    name: "write_note",
    title: "노트 쓰기",
    description: "문서 전체를 이 내용으로 저장한다. 없으면 새로 만들고, 있으면 덮어쓴다. 일부만 고칠 때는 edit_note를 쓴다.",
    inputSchema: {
      type: "object",
      properties: { path: pathProperty("문서 경로 (.md 권장)"), content: { type: "string", description: "마크다운 전체" } },
      required: ["path", "content"],
    },
    annotations: { destructiveHint: true },
  },
  {
    name: "add_image",
    title: "그림 넣기",
    description:
      "마크다운 문서에 그림을 넣는다. 그림 파일(image_path)이나 base64(image_base64)를 문서 옆 images/ 폴더에 저장하고, 넣을 자리에 그림 줄을 더한다. " +
      "after_text를 주면 그 글이 든 블록(문단·목록·표) 바로 뒤에, 안 주면 문서 끝에 넣는다. width(%)를 주면 그 폭으로 넣는다. 그래프·다이어그램은 그림 파일이 아니라 chart·mermaid 코드 블록으로 쓴다(안내 참고).",
    inputSchema: {
      type: "object",
      properties: {
        path: pathProperty("문서(.md) 경로"),
        image_path: pathProperty("넣을 그림 파일 경로 (AI가 볼 수 있는 폴더 안). image_base64와 둘 중 하나"),
        image_base64: { type: "string", description: "그림 바이트의 base64 (png·jpg·gif·webp). image_path와 둘 중 하나" },
        file_name: { type: "string", description: "저장할 파일 이름 (선택, 확장자는 그림 종류로 정한다)" },
        alt: { type: "string", description: "그림 설명 (대체 글). 꼭 쓰는 것이 좋다" },
        after_text: { type: "string", description: "이 글이 든 블록 바로 뒤에 넣는다 (선택, 문서에서 한 곳만 가리켜야 한다). 없으면 문서 끝" },
        width: { type: "integer", minimum: 10, maximum: 100, description: "본문 폭에 대한 % (선택, 없으면 원래 크기). layer로 띄울 때는 width_mm를 쓴다" },
        layer: { type: "string", enum: ["front", "behind"], description: "주면 글 흐름 밖에 떠 있는 그림(도장·서명)으로 넣는다: front 글 위 | behind 글 뒤" },
        x_mm: { type: "number", description: "띄울 때 가로 자리 (앞 블록의 왼쪽에서 오른쪽으로 mm, 기본 0)" },
        y_mm: { type: "number", description: "띄울 때 세로 자리 (앞 블록 바로 아래에서 아래로 mm, 음수면 위로, 기본 0)" },
        width_mm: { type: "number", description: "띄울 때 폭 mm (3~400, 기본 30)" },
      },
      required: ["path"],
    },
    annotations: { destructiveHint: false },
  },
  {
    name: "set_image",
    title: "그림 옮기기·띄우기·차례 바꾸기",
    description:
      "문서에 있는 그림 하나를 고른다(image: 주소나 설명 글, 또는 index: 문서의 그림 순서 1부터). 고를 수 있는 것: " +
      "layer로 글 위에 띄우기(front)·글 뒤에 깔기(behind)·띄우기 풀기(inline, 글 사이 보통 그림으로). " +
      "x_mm·y_mm(앞 블록 바로 아래에서 오른쪽·아래로 mm)·width_mm로 띄운 그림의 자리·크기. " +
      "order로 겹친 떠 있는 그림의 차례(front 맨 앞으로·back 맨 뒤로·forward 한 칸 앞으로·backward 한 칸 뒤로, 같은 층 안에서). " +
      "move_after_text로 그 글이 든 블록 뒤로 그림을 옮긴다(보통 그림의 위아래 순서·띄운 그림의 기준 블록). 줄 수는 바꾸지 않고 그림 줄만 고친다.",
    inputSchema: {
      type: "object",
      properties: {
        path: pathProperty("문서(.md) 경로"),
        image: { type: "string", description: "고칠 그림의 주소(images/…)나 설명 글의 일부 (한 그림만 가리켜야 한다)" },
        index: { type: "integer", minimum: 1, description: "문서에서 위에서부터 센 그림 순서 (image 대신, 1부터)" },
        layer: { type: "string", enum: ["front", "behind", "inline"], description: "front 글 위에 띄우기 | behind 글 뒤에 깔기 | inline 띄우기 풀기" },
        x_mm: { type: "number", description: "띄운 그림의 가로 자리 (앞 블록의 왼쪽에서 오른쪽으로 mm). 보통 그림에는 layer와 함께" },
        y_mm: { type: "number", description: "띄운 그림의 세로 자리 (앞 블록 바로 아래에서 아래로 mm, 음수면 위로)" },
        width_mm: { type: "number", description: "띄운 그림의 폭 mm (3~400, 처음 띄우면 30)" },
        order: { type: "string", enum: ["front", "back", "forward", "backward"], description: "겹친 떠 있는 그림의 차례: 맨 앞으로·맨 뒤로·한 칸 앞으로·한 칸 뒤로" },
        move_after_text: { type: "string", description: "이 글이 든 블록 바로 뒤로 그림을 옮긴다 (문서에서 한 곳만 가리켜야 한다)" },
      },
      required: ["path"],
    },
    annotations: { destructiveHint: false },
  },
  {
    name: "create_subpage",
    title: "하위 문서 만들기",
    description: "마크다운 문서 아래에 하위 문서를 만든다: '문서 이름' 폴더에 '제목.md'를 만들고(첫 줄 # 제목), 위 문서 끝에 그 문서 링크를 넣는다.",
    inputSchema: {
      type: "object",
      properties: {
        parent_path: pathProperty("위 문서(.md) 경로"),
        title: { type: "string", description: "하위 문서 제목 (파일 이름이 된다)" },
        content: { type: "string", description: "제목 아래 본문 마크다운 (선택)" },
      },
      required: ["parent_path", "title"],
    },
    annotations: { destructiveHint: false },
  },
  {
    name: "request_folder_access",
    title: "폴더 보기 허락 받기",
    description:
      "AI가 볼 수 있는 노트 폴더 밖의 문서가 필요할 때, wenote 창에 확인 창을 띄워 사용자에게 그 폴더를 보게 해 달라고 부탁한다. " +
      "사용자가 허락하면 그 폴더가 노트 폴더에 더해진다(파일 경로를 주면 그 파일이 든 폴더). wenote가 켜져 있어야 한다. 거절하면 다시 묻지 않는다.",
    inputSchema: {
      type: "object",
      properties: {
        path: pathProperty("보고 싶은 폴더나 파일의 절대 경로"),
        reason: { type: "string", description: "사용자에게 보여 줄 까닭 (한두 문장, 선택)" },
      },
      required: ["path"],
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "open_in_wenote",
    title: "wenote에서 열기",
    description: "문서를 wenote 탭으로 연다 (wenote가 꺼져 있으면 켠다). 사용자에게 결과를 보여 줄 때 쓴다.",
    inputSchema: { type: "object", properties: { path: pathProperty("문서 경로") }, required: ["path"] },
    annotations: { readOnlyHint: true },
  },
];

const parseArgs = (argv) => {
  const options = {};
  for (let index = 0; index < argv.length; index += 1) {
    if (argv[index] === "--user-data") options.userDataDir = argv[(index += 1)];
    else if (argv[index] === "--app") options.appDir = argv[(index += 1)];
  }
  return options;
};

/** 문서를 wenote에서 연다. 이미 켜져 있으면 켜진 앱이 받아 탭으로 연다 (second-instance). */
const openInApp = (filePath, { appDir }) => {
  if (!process.versions.electron) throw new NoteError("wenote 실행 파일로 띄운 연결에서만 열 수 있어요.");
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(process.execPath, appDir ? [appDir, filePath] : [filePath], { detached: true, stdio: "ignore", env });
  child.on("error", () => {});
  child.unref();
};

// 사용자가 확인 창에 답할 때까지 기다리는 시간. 넘기면 AI에게 나중에 다시 해 보라고 한다 (창은 그대로 남아 허락하면 더해진다).
const ACCESS_TIMEOUT = 110_000;

/**
 * @param {{ userDataDir: string, appDir?: string, write: (message: object) => void, ask?: typeof askApp }} options ask: 앱에 부탁하는 함수 (시험에서 바꿔 끼운다)
 */
const createServer = ({ userDataDir, appDir, write, ask = askApp }) => {
  const notes = createNotes({ userDataDir });
  const handlers = {
    ...notes.tools,
    request_folder_access: async ({ path: input, reason }) => {
      const folder = notes.folderOf(input);
      if (notes.isFolderAllowed(folder)) return `이미 볼 수 있어요: '${folder}'은(는) AI가 볼 수 있는 노트 폴더 안이에요.`;
      let result;
      try {
        result = await ask(userDataDir, "requestFolderAccess", { folder, reason: typeof reason === "string" ? reason : "" }, { timeout: ACCESS_TIMEOUT });
      } catch (error) {
        if (error.code === "UNREACHABLE" || error.code === "CLOSED") {
          throw new NoteError(
            `wenote가 꺼져 있어 허락을 받을 수 없어요. 사용자에게 wenote를 켜 달라고 한 뒤 다시 부르세요. ` +
              "또는 사용자에게 wenote 메뉴 AI → AI가 볼 노트 폴더… → 폴더 더하기에서 직접 더해 달라고 하세요."
          );
        }
        if (error.code === "TIMEOUT") {
          throw new NoteError("사용자가 아직 답하지 않았어요. wenote 창에 뜬 확인 창에서 허락하면 볼 수 있으니, 사용자에게 확인을 부탁한 뒤 다시 부르세요.");
        }
        throw new NoteError(error.message);
      }
      if (result?.status === "already") return `이미 볼 수 있어요: '${result.folder || folder}'`;
      if (result?.status === "granted") return `사용자가 허락해서 '${result.folder || folder}'을(를) AI가 볼 노트 폴더에 더했어요. 이제 이 폴더 안 문서를 다룰 수 있어요.`;
      throw new NoteError(`사용자가 '${folder}'을(를) 보는 것을 거절했어요. 이 폴더는 다룰 수 없어요. 다시 묻지 말고 사용자에게 어떻게 할지 물어보세요.`);
    },
    open_in_wenote: async ({ path: input }) => {
      const filePath = notes.resolve(input);
      openInApp(filePath, { appDir });
      return `wenote에서 '${path.basename(filePath)}'을(를) 열었어요.`;
    },
  };

  const callTool = async ({ name, arguments: args = {} }) => {
    const handler = Object.hasOwn(handlers, name) ? handlers[name] : null;
    if (!handler) return { content: [{ type: "text", text: `알 수 없는 도구: ${name}` }], isError: true };
    try {
      return { content: [{ type: "text", text: await handler(args || {}) }] };
    } catch (error) {
      // 사용자가 고칠 수 있는 문제(경로·권한·저장 안 함)는 Claude에게 그대로 알린다
      const message = error instanceof NoteError ? error.message : `처리하지 못했어요. ${error.message}`;
      return { content: [{ type: "text", text: message }], isError: true };
    }
  };

  const methods = {
    initialize: ({ protocolVersion } = {}) => ({
      protocolVersion: PROTOCOL_VERSIONS.includes(protocolVersion) ? protocolVersion : PROTOCOL_VERSIONS[0],
      capabilities: { tools: {} },
      serverInfo: SERVER_INFO,
      instructions: INSTRUCTIONS,
    }),
    ping: () => ({}),
    "tools/list": () => ({ tools: TOOLS }),
    "tools/call": callTool,
  };

  /** 메시지 하나를 처리한다. 요청이면 답을 쓰고, 알림(id 없음)은 답하지 않는다. */
  const handle = async (message) => {
    if (!message || typeof message !== "object" || message.jsonrpc !== "2.0") {
      write({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid Request" } });
      return;
    }
    const { id, method, params } = message;
    const isRequest = id !== undefined && id !== null;
    if (!method) return; // 클라이언트가 보낸 답 (이 서버는 요청을 보내지 않는다)
    const run = Object.hasOwn(methods, method) ? methods[method] : null;
    if (!run) {
      if (isRequest) write({ jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
      return;
    }
    try {
      const result = await run(params);
      if (isRequest) write({ jsonrpc: "2.0", id, result });
    } catch (error) {
      if (isRequest) write({ jsonrpc: "2.0", id, error: { code: -32603, message: error.message } });
    }
  };

  return { handle };
};

const main = () => {
  const options = parseArgs(process.argv.slice(2));
  if (!options.userDataDir) {
    process.stderr.write("[wenote-mcp] --user-data <폴더>가 필요해요.\n");
    process.exit(2);
  }
  const write = (message) => process.stdout.write(`${JSON.stringify(message)}\n`);
  const server = createServer({ ...options, userDataDir: path.resolve(options.userDataDir), write });
  // 동시에 도착한 편집이 같은 원문을 읽고 서로 덮어쓰지 않게 순서대로 처리한다.
  let pending = Promise.resolve();
  const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  lines.on("line", (line) => {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } });
      return;
    }
    // 예전 판의 묶음 요청도 받는다
    for (const item of Array.isArray(message) ? message : [message]) pending = pending.then(() => server.handle(item));
  });
  lines.on("close", () => pending.then(() => { process.exitCode = 0; }));
};

if (require.main === module) main();

module.exports = { TOOLS, createServer };
