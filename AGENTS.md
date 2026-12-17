# wenote 작업 안내

코드를 읽으면 알 수 있는 것(폴더 구성, 함수 설명)은 README와 각 파일 머리 주석에 있다. 여기에는 코드만 봐서는 알기 어려운 의도·약속·확인법·함정을 적는다.

## 무엇을 위한 앱인가

- 위니브 "위노트 가족"(wenote 마크다운 · wedocs HWPX/DOCX · wesheet · wepdf · wecut 영상)의 마크다운 편집기다. 앱 안에 LLM은 없다. 사용자가 이미 쓰는 AI(Claude Desktop·Claude Code·ChatGPT·Codex)를 MCP로 연결하면, AI가 열린 문서를 그 자리에서 고치고 사람은 그것을 보며 함께 쓴다.
- 문서는 사용자 컴퓨터에만 있다(웹판도 서버로 보내지 않는다). 무료로 나눠 준다.
- 잘 만든 것의 기준: 편집 보기는 블록 편집기, 원문 보기는 글 편집기, 파일·폴더·탭은 노트 앱에서 손에 익은 대로 된다. 사용자가 "AI 없이 쓰기에는 편집 기능이 너무 안 좋다"고 한 뒤(0.10.0) 세운 원칙:
  - 문서 편집 기능은 사람이 화면에서 손으로(메뉴·단축키·오른쪽 클릭·마우스) 할 수 있고, AI가 MCP 도구로도 할 수 있어야 끝난 것이다. 한쪽만 되는 기능은 구멍으로 본다. 남은 구멍: 0.10.0에서 손으로 하게 된 파일 다루기(새 폴더·복제·옮기기·폴더 이름 바꾸기·지우기)에 맞는 MCP 도구는 아직 없다(`desktop/mcp/server.cjs`). 지우기처럼 되돌리기 어려운 것을 AI에게 줄지는 사람과 정한다.
  - AI 연결은 덤이지 전제가 아니다. AI를 연결하지 않은 사람이 평소 편집기에서 하던 일을 막힘 없이 해야 한다.
  - AI가 고친 것은 사람이 Ctrl+Z로 되돌릴 수 있어야 한다. 사람이 앞서 고친 이력도 지워지면 안 된다.

## 지켜야 할 것

- **마크다운 무손실 왕복.** 고치지 않고 저장하면 한 글자도 바뀌지 않고, 고치면 고친 블록만 다시 쓴다. 사용자의 원고(목록 기호, 표 칸 맞춤, CRLF, BOM)가 앱을 거치며 바뀌면 신뢰를 잃는다. 대응표(`markdownBlocks.js`의 baseline)가 이를 맡으므로, 문서를 바꿔 끼우는 길을 새로 만들면 대응표도 함께 맞추고 바이트 비교 시험을 더한다(예: `tests/external-changes.test.mjs`). 확인: 시험 전체, `web:smoke`(세 브라우저에서 내려받은 파일을 바이트로 견준다).
- **문서는 밖으로 나가지 않는다.** 웹판에서 문서 글자·파일 이름이 어떤 요청에도 실리지 않아야 한다. 확인: `npm run web:build && npm run web:privacy`.
- **`editor/`는 호스트에 묶이지 않는다.** 위룸 등 다른 제품이 `scripts/sync-editor.mjs`로 복사해 쓰는 본체다. 프로젝트별 기능은 `editor/components/host.js`·`editor/lib/host.js`나 ContentEditor prop으로 받는다(예: `onLinkPage`, `editorShortcuts`, `tabStop`, `noteLinkTrigger`). 파일·탭·메뉴·빠르게 열기 같은 앱의 일은 `desktop/`·`web/`에 둔다. 확인: 시험의 경계 검사(`tests/boundary.test.mjs`).
- **위룸용 동작은 위룸에서만, wenote용 동작은 wenote에서만.** 새 편집기 동작은 기본값을 지금 동작으로 두고 prop으로 켠다(wenote 앱은 `desktop/renderer/MarkdownView.jsx`에서 켠다). 결함 고침(예: 원문 보기 되돌리기 단위)은 모든 곳에 그대로 둔다. 위룸은 `siteBlocks`(directives)로 알아본다. 확인: `tests/room-*.test.mjs`, `tests/hand-editing-261110.test.mjs`(prop 없이는 새 키가 없다).
- **가족 AI 연결 파일의 원본은 여기다.** `desktop/main/claudeCode.cjs`·`aiConfig.cjs`·`codex.cjs` 등(`scripts/sync-claude-code.mjs`의 FILES)은 여기서 고치고 `npm run sync:claude-code`로 형제 저장소에 나눠 준다. 형제 저장소에서 따로 고친 것은 sync가 덮어쓰므로, 돌리기 전에 `npm run check:ai-sync`(읽기만 한다)로 차이를 보고 사람과 정한다(2026-11 기준 wedocs의 `aiConfig.cjs`·`ai-connection-check.mjs`에 wedocs만의 쓰기 잠금·`--package` 옵션이 있다).

## 구조에서 헷갈리기 쉬운 것

- **손 길과 AI 길.** 손은 편집기(ProseMirror) 거래로 고친다. AI는 `desktop/mcp/notes.cjs`가 디스크 파일의 글을 바꾼다(앱을 거치지 않는다). 둘은 파일 지켜보기에서 만난다: 메인(`main.cjs` checkExternalChange, 웹판 `shell/main.js`)이 바뀐 파일을 `doc:load`(`external: true`)로 보내면, 화면이 바뀐 블록만 바꿔 끼우는 거래로 들인다(`editor/lib/externalChanges.js`). 확인이 안 되면 전처럼 통째로 다시 불러온다. 들인 뒤에는 새 파일의 대응표를 쓰고, 되돌리기·다시 실행으로 들이기 앞뒤 모양이 될 때만 그때의 대응표로 바꾼다(대응표를 문서 내용으로 고르면 손으로 고친 뒤 손대지 않은 표기가 AI 이전으로 돌아갔다). 저장하지 않은 고친 내용이 있는 문서는 MCP가 고치지 않는다(사람의 글을 덮지 않게).
- **데스크톱과 웹판은 화면을 나눠 쓴다.** 문서·사이드바·탭 줄 화면(`desktop/renderer`)을 웹판도 그대로 쓴다. 데스크톱의 메인 프로세스(`desktop/main/main.cjs`)와 preload가 하던 일을 웹판은 `web/src/shell/main.js`와 `web/src/frames/*Bridge.js`가 한다. 그래서 새 통로(IPC)를 만들면 두 곳 모두에 넣는다. 파일 다루는 로직은 `desktop/main/*.cjs`에 두면 웹판이 `node:fs` 대용(File System Access)으로 같은 파일을 쓴다(`renameDocument.cjs`·`fileOps.cjs`).
- **데스크톱 탭 줄은 문서 화면 뒤에 있다.** 탭 줄 화면 안에 그린 메뉴는 문서 화면에 가린다. 그래서 탭 오른쪽 클릭은 메인이 네이티브 메뉴로 띄운다(웹판은 바깥 틀이 띄운다). 사이드바는 높아서 화면 안 메뉴를 쓴다.
- **사이드바의 묻는 창은 고른 탭의 문서 화면이 띄운다.** 사이드바가 좁아서다. 사이드바 → 메인(`sidebar:*`) → 문서 화면(`folder:ask-*`) → 문서 화면의 대화 상자 → 메인(`folder:*-plan`/`-apply`). 계획은 메인이 쥐고 화면에는 표(token)만 준다.

## 확인하는 법

Node 22.12 이상이 필요하다(CI는 22). Node 20에서는 `npm ci`가 Electron 실행 파일을 받지 못하고(@electron/get이 22.12 이상), `npm test`의 `tests/*.test.mjs` 글롭이 Windows에서 펼쳐지지 않으며, `navigator` 전역을 쓰는 시험 19개가 떨어진다. Node 22를 깔 수 없으면 `npx -y node@22 …`로 돌린다.

| 바꾼 곳 | 돌릴 것 (이 컴퓨터에서 걸린 시간) |
|---|---|
| 무엇이든 | `npm test` (약 50초, 시험 700여 개) |
| `editor/` | `npm run build` (약 2분), `npm run editor:smoke` (약 70~90초, 놀이터를 Chromium으로 누른다) |
| `desktop/` | `npm run desktop:build` (약 2분), `npm run desktop:smoke` (약 15초, 임시 사용자 폴더·창 없이 Electron) |
| `web/`, 공유 화면 | `npm run web:build` (약 2분), `npm run web:smoke` (약 45초, 세 브라우저), `npm run web:check` (약 15초), `npm run web:privacy` (약 80초) |
| 미리보기 HTML 보안 | `npm run test:html-preview-security` (Python `cryptography` 필요) |
| 저절로 불러오는 바깥 주소(Mermaid·HTML 미리보기 `remote: "ask"`·`lib/assetTrust.js`) | `npm run test:remote-assets` (약 3분, Chromium에서 "바깥 요청 0건"을 본다. 글자만 보는 시험으로는 빠져나가는 표기를 못 잡는다) |

- Playwright 브라우저가 없으면 `npx playwright install chromium chromium-headless-shell firefox webkit` (약 1분 반, 1.3GB). 저장소 밖에 두기 싫으면 `PLAYWRIGHT_BROWSERS_PATH`를 `claude/` 아래로 준다.
- 포트: `web:smoke`는 `WENOTE_SMOKE_PORT`, `web:privacy`는 `WENOTE_PRIVACY_PORT`(기본 5158)로 정한다. `editor:smoke`·`web:check`는 빈 포트(0)를 잡는다.
- 화면을 직접 눌러 볼 때: 웹판은 `npm run web:build` 뒤 `npx vite preview -c vite.web.config.js --port <포트>`를 띄우고 headless Chromium으로 연다. 폴더 열기는 `showDirectoryPicker`를 브라우저 안 저장소(OPFS) 폴더로 바꿔 끼운다(`scripts/web-privacy.mjs`의 방식). 데스크톱은 `scripts/desktop-smoke.cjs`처럼 사용자 데이터·APPDATA·LOCALAPPDATA·USERPROFILE·PATH를 임시로 돌리고 창을 숨긴 Electron으로 메뉴(`Menu.getApplicationMenu()`)와 MCP 서버(`createServer`)를 직접 부른다. 지우기를 볼 때는 `shell.trashItem`을 가짜로 바꿔 실제 휴지통을 건드리지 않는다.
- `npm run web`(개발 서버)은 headless Chromium에서 문서·사이드바 화면이 그려지지 않았다. 웹판 확인은 빌드한 미리보기로 한다.

## 일하는 관례

- 브랜치는 `종류/내용-YYMMDD`(예: `fix/md-not-domain-261110`, `feat/block-select-mark-261107`), PR로 main에 합친다.
- 커밋 메시지는 우리말로 무엇을 왜 했는지: `feat(editor): …`, `fix(editor): …`. 출시 커밋은 `0.9.0: 한 줄 요약`.
- 출시할 때 `package.json`·`package-lock.json`의 버전, `CHANGELOG.md`, `release-notes/<버전>.md`(사용자에게 보이는 말), README를 함께 고친다. 위룸 등에만 보이는 변경은 CHANGELOG에서 그렇다고 밝힌다.
- 화면 글은 메뉴가 쓰는 쉬운 우리말이다. 알림·대화 상자는 해요체("옮겼어요"), 주석·문서는 해라체. 새 단축키는 메뉴·말풍선·단축키 목록(`desktop/renderer/ShortcutsDialog.jsx`, 웹판은 `web/src/renderer/ShortcutsDialog.jsx`)에 함께 적는다.
- 새 의존성은 꼭 필요할 때만, MIT 계열만(무료 배포와 제3자 고지 때문).
- 임시 작업물(조사 스크립트, 로그, 브라우저)은 `claude/`(gitignore됨)에 둔다.

## 사람에게 먼저 물을 일

- commit 뒤의 push·PR·태그·릴리스·배포·코드 서명. 밖으로 나가거나 되돌리기 어렵다.
- 사용자의 실제 AI 앱 설정을 바꾸는 실행: 앱의 AI → 연결·끊기, `npm run check:ai`(실제 claude·codex 명령을 부른다), `npm run check:claude-code -- --call`, `npm run sync:claude-code`(형제 저장소를 덮어쓴다).
- 문서 형식을 바꾸는 결정(예: 빈 문단이 `&nbsp;`로 저장되는 것), 단축키를 옮기는 결정(Ctrl+P 인쇄, Ctrl+Shift+O 목차, Ctrl+Shift+P 빠르게 열기).

## 알려진 함정

- Chromium의 되돌리기 이력은 문서 하나에 하나다. React 제어 컴포넌트 textarea는 칠 때마다 `defaultValue`를 다시 써서 친 글이 한 단계로 묶이지 않았다(원문 보기 Ctrl+Z가 한 글자씩). 그래서 원문 입력란은 비제어로 두고 값은 `useLayoutEffect`로 넣는다. 같은 문서의 다른 입력란 값을 칠 때마다 바꿔도 묶음이 깨진다(놀이터의 원문 미리보기 칸) — 놀이터에서는 친 글의 되돌리기 묶음을 시험하지 않는다.
- 입력란 편집은 `document.execCommand("insertText")`로 해야 그 입력란의 되돌리기에 남는다(`setRangeText`·`value` 대입은 남지 않는다).
- Electron은 오른쪽 클릭 메뉴를 스스로 띄우지 않는다. 화면마다 `context-menu` 처리기를 붙인다(`desktop/main/contextMenu.cjs`). 확인: `desktop:smoke`.
- 막 연 탭은 화면(React)이 뜨기 전에 온 `contents.send`를 받지 못한다. 자동 점검에서 탭을 연 바로 뒤에 묻는 창을 띄우려면 편집기가 그려질 때까지 기다린다.
- Playwright로 사이드바 iframe 안의 HTML5 끌어놓기를 `dragTo`로 흉내 내면 drop이 일어나지 않았다. 그 화면 안에서 `DragEvent`를 차례로 보내 확인한다.
- `editor:smoke`의 "파일 첨부"(슬래시 '파일' + Enter 뒤 `filechooser` 기다리기)가 가끔 30초 시간 초과로 떨어진다. 2026-11-11까지 본 것: 빌드·다른 smoke를 잇달아 돌린 순서 안에서만 떨어졌고(6번 중 4번), 혼자 돌리면 7번 모두 통과했다. vite 개발 서버가 의존성을 다시 묶으며 새로 고친다는 짐작은 확인되지 않았다(`node_modules/.vite`를 지우고 돌려도, 옆에서 빌드를 돌려도 새로 고침 없이 통과. 진단을 넣은 사본: `claude/probe/editor-smoke-diag.mjs`). 떨어지면 혼자 다시 돌려 보고 판단한다.
- Chromium의 File System Access에는 디렉터리 `move`가 없다. 웹판의 폴더 이름 바꾸기·옮기기는 복사하고 지우기다(`web/src/node/fs.js`). 받는 폴더는 이번에 새로 만든 때만 걷어 내고, 대소문자만 바꾸는 이름은 숨은 `.wenote-moving-<번호>-<이름>`을 거친다(실패하면 원래 이름으로 되돌리고, 그것도 안 되면 그 자리를 알리며, 사이드바가 그 폴더를 열 때 남은 것을 알린다). 폴더를 자기 안으로 복사하면 방금 만든 사본을 다시 읽어 끝없이 복사했다. 그래서 계획 단계(`renameDocument.cjs`)와 `fs.js` 두 곳에서 막는다. 확인: `tests/web-fs-opfs.test.mjs`(Playwright Chromium이 없으면 건너뛴다. `PLAYWRIGHT_BROWSERS_PATH`를 주고 돌린다).
- Chromium의 '서식 없이 붙여넣기'(Electron role `pasteAndMatchStyle`)는 글자판의 글만 보낸다. 편집기에서 복사한 글은 마크다운이라 편집기가 서식으로 되살린다. 편집기의 붙여넣기(`pasteText`)도 마크다운 글을 읽어 서식을 만든다. 그래서 데스크톱은 편집기가 글자판을 직접 받아(`doc:paste-plain`) 거래로 글자 그대로 넣는다(ContentEditor `pastePlain`). 웹판의 브라우저 메뉴는 고칠 수 없다.
