// 앱 메뉴. 단축키는 Windows에서 Ctrl, Mac에서 Cmd다 (CmdOrCtrl).
const { Menu, app } = require("electron");
const path = require("node:path");

const isMac = process.platform === "darwin";

/**
 * @param {object} options
 * @param {string[]} options.recentFiles
 * @param {boolean} options.bookMode
 * @param {boolean} [options.memoMode] 보기 → 메모장 모드
 * @param {boolean} [options.autoSave] 파일 → 자동 저장
 * @param {boolean} [options.claudeConnected] Claude Desktop 설정에 wenote가 들어 있는지
 * @param {boolean} [options.claudeCodeConnected] Claude Code(터미널)에 wenote가 들어 있는지 (claude mcp get)
 * @param {object} options.actions 메뉴에서 부르는 함수 (main.cjs)
 */
const buildMenu = ({ recentFiles, bookMode, pageView, memoMode = false, autoSave = false, claudeConnected = false, chatgptConnected = false, codexConnected = false, openaiConfigured = false, claudeCodeConnected = false, actions }) => {
  const recentItems = recentFiles.length
    ? [
        ...recentFiles.map((filePath) => ({
          label: `${path.basename(filePath)}  —  ${path.dirname(filePath)}`,
          click: () => actions.openPaths([filePath]),
        })),
        { type: "separator" },
        { label: "목록 지우기", click: actions.clearRecent },
      ]
    : [{ label: "최근 파일 없음", enabled: false }];

  const template = [
    ...(isMac
      ? [
          {
            label: app.name,
            submenu: [
              { label: "wenote 정보", click: actions.about },
              { type: "separator" },
              { role: "services", label: "서비스" },
              { type: "separator" },
              { role: "hide", label: "wenote 가리기" },
              { role: "hideOthers", label: "기타 가리기" },
              { role: "unhide", label: "모두 보기" },
              { type: "separator" },
              { role: "quit", label: "wenote 종료" },
            ],
          },
        ]
      : []),
    {
      label: "파일",
      submenu: [
        { label: "새 탭", accelerator: "CmdOrCtrl+N", click: actions.newDocument },
        // 탭 줄의 +와 새 탭은 마크다운이다. HTML·SVG는 여기서 만든다
        { label: "새 HTML 문서", click: actions.newHtmlDocument },
        { label: "새 SVG 그림", click: actions.newSvgDocument },
        { label: "새 창", accelerator: "CmdOrCtrl+Shift+N", click: actions.newWindow },
        { label: "열기…", accelerator: "CmdOrCtrl+O", click: actions.openDialog },
        { label: "폴더 열기…", click: actions.openFolder },
        // 열기(Ctrl+O)의 짝인 Ctrl+Shift+O는 목차 보기에 쓰므로 바로 옆 P (VS Code의 명령 찾기 자리)
        { label: "빠르게 열기…", accelerator: "CmdOrCtrl+Shift+P", click: () => actions.send("quick-open") },
        { label: "최근 파일", submenu: recentItems },
        { type: "separator" },
        { label: "저장", accelerator: "CmdOrCtrl+S", click: () => actions.send("save") },
        { label: "다른 이름으로 저장…", accelerator: "CmdOrCtrl+Shift+S", click: () => actions.send("saveAs") },
        // 파일로 저장한 문서를 치기를 멈추면 저장한다 (모든 창)
        { label: "자동 저장", type: "checkbox", checked: autoSave, click: (item) => actions.setAutoSave(item.checked) },
        {
          label: "내보내기",
          submenu: [
            { label: "HTML (파일 하나로)…", click: () => actions.send("export:html") },
            { label: "PDF…", click: () => actions.send("export:pdf") },
          ],
        },
        { label: "인쇄…", accelerator: "CmdOrCtrl+P", click: () => actions.send("export:print") },
        // 쓰는 사람만 찾아 쓰도록 하위 메뉴에 둔다. 연결하지 않은 폴더에서 올리기·내려받기를 누르면 연결 창이 뜬다
        {
          label: "GitHub 저장소",
          submenu: [
            { label: "올리기", click: () => actions.send("github:upload") },
            { label: "내려받기", click: () => actions.send("github:download") },
            { type: "separator" },
            { label: "폴더 연결…", click: () => actions.send("github:setup") },
            { label: "연결 안내", click: actions.openGitHubGuide },
          ],
        },
        { type: "separator" },
        { label: "편집 용지…", accelerator: "F7", click: () => actions.send("page:setup") },
        { label: "문서 서식…", accelerator: "F6", click: () => actions.send("style:setup") },
        { label: "사용자 이름…", click: () => actions.send("user:name") },
        { type: "separator" },
        { label: isMac ? "Finder에서 보기" : "파일 위치 열기", click: actions.showInFolder },
        { type: "separator" },
        { label: "탭 닫기", accelerator: "CmdOrCtrl+W", click: actions.closeTab },
        { label: "닫은 탭 다시 열기", accelerator: "CmdOrCtrl+Shift+T", click: actions.reopenClosedTab },
        { label: "창 닫기", accelerator: "CmdOrCtrl+Shift+W", click: actions.closeWindow },
        ...(isMac ? [] : [{ role: "quit", label: "끝내기" }]),
      ],
    },
    {
      label: "편집",
      submenu: [
        // 편집기는 자기 실행 취소 이력을 쓴다. 브라우저 기본 동작(role)은 그 이력을 모른다 (화면이 나눠 부른다, App.jsx).
        { label: "실행 취소", accelerator: "CmdOrCtrl+Z", click: () => actions.send("edit:undo") },
        { label: "다시 실행", accelerator: isMac ? "Shift+CmdOrCtrl+Z" : "CmdOrCtrl+Y", click: () => actions.send("edit:redo") },
        { type: "separator" },
        { role: "cut", label: "잘라내기" },
        { role: "copy", label: "복사" },
        { role: "paste", label: "붙여넣기" },
        // 편집기는 기호 없는 글로 넣는다 (Chromium의 '서식 없이'는 글자판의 마크다운 글로 서식을 되살렸다, contextMenu.cjs)
        { label: "서식 없이 붙여넣기", accelerator: isMac ? "Alt+Shift+CmdOrCtrl+V" : "CmdOrCtrl+Shift+V", click: actions.pastePlain },
        { role: "selectAll", label: "모두 선택" },
        { type: "separator" },
        { label: "찾기…", accelerator: "CmdOrCtrl+F", click: () => actions.send("edit:find") },
        { label: "바꾸기…", accelerator: isMac ? "Alt+CmdOrCtrl+F" : "Ctrl+H", click: () => actions.send("edit:replace") },
      ],
    },
    {
      label: "보기",
      submenu: [
        { label: "편집", accelerator: "CmdOrCtrl+1", click: () => actions.send("mode:wysiwyg") },
        { label: "원문 (마크다운·HTML)", accelerator: "CmdOrCtrl+2", click: () => actions.send("mode:markdown") },
        { label: "미리보기", accelerator: "CmdOrCtrl+3", click: () => actions.send("mode:preview") },
        { type: "separator" },
        { label: "목차 보기·숨기기", accelerator: "CmdOrCtrl+Shift+O", click: () => actions.send("view:outline") },
        // 본문 옆 메모장 모드 단추 (숨겨도 Ctrl+Shift+H·아래 메모장 모드·상태 표시줄로 켜고 끈다)
        { label: "메모장 단추 보기·숨기기", click: () => actions.send("view:memo-button") },
        // Ctrl+B는 굵게라서 VS Code처럼 쓰지 않는다
        { label: "사이드바 보기·숨기기", accelerator: "CmdOrCtrl+\\", click: actions.toggleSidebar },
        // 메모장처럼 글만: 쪽 윤곽(회색 바탕)과 서식 도구를 걷는다. 노트를 오가는 탭 줄은 남긴다
        {
          label: "메모장 모드",
          type: "checkbox",
          checked: memoMode,
          accelerator: "CmdOrCtrl+Shift+H",
          click: (item) => actions.setMemoMode(item.checked),
        },
        {
          label: "쪽 윤곽",
          type: "checkbox",
          checked: pageView && !memoMode,
          click: (item) => actions.setPageView(item.checked),
        },
        {
          label: "위니북스 문법 (교재 모드)",
          type: "checkbox",
          checked: bookMode,
          click: (item) => actions.setBookMode(item.checked),
        },
        { type: "separator" },
        { label: "다음 탭", accelerator: "Ctrl+Tab", click: () => actions.nextTab(1) },
        { label: "이전 탭", accelerator: "Ctrl+Shift+Tab", click: () => actions.nextTab(-1) },
        { type: "separator" },
        // 확대·축소는 고른 탭의 문서 화면에 한다 (role은 창 위쪽 탭 줄에 걸린다)
        { label: "기본 크기", accelerator: "CmdOrCtrl+0", click: () => actions.zoom(0) },
        { label: "확대", accelerator: "CmdOrCtrl+=", click: () => actions.zoom(1) },
        { label: "축소", accelerator: "CmdOrCtrl+-", click: () => actions.zoom(-1) },
        { type: "separator" },
        { role: "togglefullscreen", label: "전체 화면" },
        // 설치한 앱에는 넣지 않는다 (개발 실행·빌드한 화면 실행에서만)
        ...(app.isPackaged ? [] : [{ label: "개발자 도구", accelerator: isMac ? "Alt+Cmd+I" : "Ctrl+Shift+I", click: actions.toggleDevTools }]),
        // 개발 실행(npm run desktop)에서만: 편집기 확장 설정은 HMR로 바뀌지 않아 화면을 다시 불러야 한다
        ...(process.env.WENOTE_DEV_URL ? [{ label: "화면 다시 불러오기", accelerator: "CmdOrCtrl+R", click: actions.reload }] : []),
      ],
    },
    ...(isMac
      ? [
          {
            label: "윈도우",
            role: "window",
            submenu: [
              { role: "minimize", label: "최소화" },
              { role: "zoom", label: "확대/축소" },
              { type: "separator" },
              { role: "front", label: "모두 앞으로 가져오기" },
            ],
          },
        ]
      : []),
    {
      label: "AI",
      submenu: [
        {
          label: claudeConnected ? "Claude Desktop에 연결됨 (다시 연결…)" : "Claude Desktop에 연결…",
          click: actions.connectClaude,
        },
        {
          label: claudeCodeConnected ? "Claude Code에 연결됨 (다시 연결…)" : "Claude Code에 연결…",
          click: actions.connectClaudeCode,
        },
        { label: "Claude Code 열기", click: actions.openClaudeCode },
        {
          label: chatgptConnected ? "ChatGPT Desktop 연결 설정됨 (다시 연결…)" : openaiConfigured ? "ChatGPT Desktop 연결 꺼짐 (다시 연결…)" : "ChatGPT Desktop에 연결…",
          click: actions.connectChatGPT,
        },
        { label: codexConnected ? "Codex 연결 설정됨 (다시 연결…)" : openaiConfigured ? "Codex 연결 꺼짐 (다시 연결…)" : "Codex에 연결…", click: actions.connectCodex },
        { label: "Codex 열기", click: actions.openCodex },
        { label: "AI가 볼 노트 폴더…", click: actions.chooseAiFolders },
        { type: "separator" },
        { label: "Claude Desktop 연결 끊기", enabled: claudeConnected, click: actions.disconnectClaude },
        { label: "Claude Code 연결 끊기", enabled: claudeCodeConnected, click: actions.disconnectClaudeCode },
        { label: "ChatGPT Desktop 연결 끊기", enabled: openaiConfigured, click: actions.disconnectChatGPT },
        { label: "Codex 연결 끊기", enabled: openaiConfigured, click: actions.disconnectCodex },
      ],
    },
    {
      label: "도움말",
      role: "help",
      submenu: [
        { label: "마크다운 문법 예제 열기", click: actions.openGuide },
        { label: "단축키", accelerator: "CmdOrCtrl+/", click: () => actions.send("help:shortcuts") },
        { label: "사용 라이선스", click: actions.showLicense },
        { label: "제3자 라이선스 고지", click: actions.showNotices },
        ...(isMac ? [] : [{ type: "separator" }, { label: "wenote 정보", click: actions.about }]),
      ],
    },
  ];

  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
};

module.exports = { buildMenu };
