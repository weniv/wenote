# AI 연결 — wenote 가족 공통 절차

wenote·wesheet·wepdf·wedocs·wecut 다섯 앱은 **Claude Desktop·Claude Code 터미널·ChatGPT Desktop·Codex 터미널**에 붙는다.
이 문서는 다섯 앱이 같은 모양으로 붙도록 지키는 약속과, 고치거나 새 앱을 붙이거나 출시할 때의 절차다.

(wecam은 0.2에서 AI 연결을 뺐으므로 대상이 아니다. 녹화 편집 AI는 wecut이 맡는다.)

## 2026-10-16 점검과 개선 순서

기존 여섯 앱의 테스트 1,007개가 통과한 상태에서 다음 문제를 우선순위대로 수정했다.

| 우선순위 | 발견한 문제 | 반영한 개선 |
| --- | --- | --- |
| P0 | PDF.js와 수식 렌더러의 배포 의존성에 공개된 취약점이 포함됨 | PDF.js 6.4.299·Mermaid 12.2.0으로 갱신. PDF.js의 새 자원 해제 API에 맞춰 화면·MCP·검증 코드도 갱신하고 CI에서 배포 의존성 감사를 실행 |
| P1 | 네 클라이언트 중 Codex 터미널의 연결·열기·해제가 없음 | 다섯 AI 앱의 메뉴·패널·웹판 안내에 Codex 추가. ChatGPT Desktop과 설정 공유 및 해제 영향을 안내 |
| P1 | 등록 여부와 실제 연결 상태를 혼동하고, 서버 경로만 바뀌면 갱신을 놓침 | Claude Code의 상태·서버 인자·환경 변수까지 확인. 등록 갱신 실패 시 이전 항목 전체 복원 |
| P1 | Windows npm 실행 파일 탐색과 특수문자 인자 전달에 제약이 있음 | 네이티브 실행 파일 탐색·셸을 거치지 않는 Windows 인자 전달·Mac 터미널 실패 확인을 공통화 |
| P1 | 꺼 둔 OpenAI 연결을 연결됨으로 표시하고 설치별 옵션을 덮어쓸 수 있음 | 비활성 상태 구분·명시적 재연결·Windows Store 설정 조회·정책/환경 변수 보존·동시 저장 잠금 |
| P2 | Claude Desktop·OpenAI 설정 코드가 앱별 복사본으로 관리됨 | 공통 설정 팩토리·Codex 화면 흐름·회귀 검증을 동기화 대상에 포함. 실제 CLI/MCP를 임시 설정으로 확인하는 `check:ai` 추가 |
| P2 | 인쇄 관련 로컬 수정이 미커밋 상태로 남아 있음 | 기존 인쇄·PDF 변경을 보존해 새 버전에 포함하고 글꼴·그림 준비, 출력 화면 유지, 페이지별 미리보기를 검증 |

PDF.js 갱신은 [공식 보안 권고](https://github.com/mozilla/pdf.js/security/advisories/GHSA-hq66-cqwq-w95j), KaTeX 의존성 갱신은 [보안 권고](https://github.com/KaTeX/KaTeX/security/advisories/GHSA-238p-pmpm-9mq7)를 따른다. 취약점의 실제 악용 조건과 의존성 감사 결과는 구분한다.

출시 검증은 앱별 단위 테스트, 데스크톱·웹 빌드, 실제 Electron 메뉴, 브라우저 세 엔진의 웹 동작·파일 보존·인쇄, `check:ai`를 사용한다. 검증에서 사용자 AI 설정이나 모델 사용량을 변경하지 않는다.

## ChatGPT Desktop·Codex 터미널

두 클라이언트는 같은 호스트의 `CODEX_HOME/config.toml`(기본 `~/.codex/config.toml`)을 공유한다. 연결·해제가 양쪽에 함께 적용되므로 앱 화면에서도 이 점을 안내한다. [공식 MCP 문서](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)를 기준으로 한다.

- **AI → Codex에 연결…**: 기존 허락 폴더를 유지하며 stdio 서버를 등록한다. 꺼진 서버를 사용자가 명시적으로 다시 연결하면 켠다.
- **AI → Codex 열기**: 연결 여부를 확인한 뒤 현재 문서의 폴더에서 Codex CLI를 연다. 첫 부탁은 열린 문서 확인이다. 사용자의 Codex 승인·실행 정책을 바꾸는 플래그를 추가하지 않는다.
- **AI → Codex 연결 끊기 / ChatGPT Desktop 연결 끊기**: 공유 설정에서 이 앱의 항목만 제거한다. 사용자에게 양쪽 연결이 함께 해제됨을 알리고 다른 앱·폴더 허락은 보존한다.
- 설치 경로 갱신은 `enabled`, 도구 정책, 시간 제한, 사용자 환경 변수를 보존한다. `enabled = false`를 연결됨으로 표시하거나 자동으로 다시 켜지 않는다.
- Windows npm 설치는 `.cmd`나 `.ps1`을 실행하지 않고 패키지의 네이티브 실행 파일을 찾는다. Windows 터미널은 새 PowerShell 콘솔에서 셸을 거치지 않고 인자를 전달한다. Mac은 터미널 앱의 실행 결과까지 확인한다.

## 사용자가 보는 흐름

| 하는 일 | 어디서 | 일어나는 일 |
| --- | --- | --- |
| 연결 | AI → **Claude Code에 연결…** (AI 패널 단추) | AI가 볼 폴더를 고른 뒤 `claude mcp add-json --scope user <서버> '<JSON>'`. 이미 있으면 빼고 다시 넣는다. 끝나면 **Claude Code 열기**를 권한다 |
| 열기 | AI → **Claude Code 열기** (AI 패널 단추) | 연결이 안 돼 있으면 먼저 연결한다. 새 터미널 창에 지금 보는 문서의 폴더에서 `claude`가 열리고, 첫 부탁으로 지금 앱에 열린 문서를 확인한다. 그 창에서는 읽기 도구를 묻지 않는다(`--allowedTools`). 고치는 도구는 Claude Code가 그대로 묻는다 |
| 끊기 | AI → **Claude Code 연결 끊기** | `claude mcp remove --scope user <서버>` |
| claude를 못 찾음 | 위 어디서나 | **등록 요청 복사**(Claude Code 대화창에 붙여 넣으면 Claude가 대신 등록) · **설치 안내 열기** |
| 앱을 옮기거나 새로 설치 | 앱을 켤 때 | `claude mcp get`으로 등록된 실행 파일이 지금 것과 다르면 다시 넣는다 |

터미널에서 이미 Claude Code를 쓰고 있다면 연결만 하면 된다. 사용자 범위라 어느 폴더에서 `claude`를 켜도 도구가 보인다(켜 둔 창은 `/mcp`로 다시 읽는다).

## 파일 구성

공통 파일(다섯 앱이 **글자 하나 다르지 않게** 같다. 원본은 wenote):

| 파일 | 하는 일 |
| --- | --- |
| `desktop/main/claudeCode.cjs` | Claude Code 넣기·빼기·연결 상태 확인, 등록 요청, 갱신 실패 시 이전 등록 복원 |
| `desktop/main/terminal.cjs` | CLI 탐색, 시작 폴더, Windows PowerShell·Mac 터미널 실행과 인자 보존 |
| `desktop/main/aiConfig.cjs` | Claude Desktop JSON·ChatGPT/Codex TOML 처리, 백업·잠금·옵션 보존 |
| `desktop/main/codex.cjs`, `codexConnection.cjs` | Codex CLI와 앱의 연결·열기·해제 흐름 |
| `tests/ai-connection.test.mjs`, `scripts/ai-smoke.cjs` | 설정·실패 복구·실제 Windows 인자 전달·Electron 메뉴 회귀 검증 |
| `scripts/ai-connection-check.mjs` | 임시 설정으로 설치된 Claude Code·Codex와 MCP를 직접 점검 (`npm run check:ai`) |
| `tests/claude-code.test.mjs` | 위 모듈 시험. 서버 이름은 앱 몫 파일에서 읽는다 |
| `scripts/claude-code-check.mjs` | 실제 Claude Code로 점검 (`npm run check:claude-code`) |

앱 몫(앱마다 다르다):

| 파일 | 담는 것 |
| --- | --- |
| `desktop/main/claudeCodeConfig.cjs` | 한 줄: `module.exports = require("./claudeCode.cjs").createClaudeCode({ serverName, appName })` |
| `desktop/main/main.cjs` | 연결·열기·끊기 흐름(대화상자 문구, AI가 볼 폴더 고르기), 켤 때 상태 확인·다시 넣기, `READ_ONLY_TOOLS`, 첫 부탁 |
| `desktop/main/menu.cjs` | AI 메뉴 네 줄 |
| AI 패널·시작 화면 | 연결·열기 단추 (패널이 있는 앱) |
| 웹판 메뉴 | 같은 네 줄을 "PC판에서" 안내로 |

서버 이름: `wenote`, `wesheet`, `wepdf`, `wedocs`, `wecut`. Claude Code 안에서 도구 이름은 `mcp__<서버>__<도구>`가 된다.

## 앱마다 갖출 것 (점검표)

1. `claudeCodeConfig.cjs`·`codexConfig.cjs`·`claudeConfig.cjs`·`chatgptConfig.cjs`는 앱 이름·서버 이름을 공통 모듈에 전달한다. 공통 파일은 wenote와 같다 (`npm run check:ai-sync`가 본다).
2. AI 메뉴: `Claude Code에 연결…`(연결돼 있으면 `Claude Code에 연결됨 (다시 연결…)`) · `Claude Code 열기` · `Claude Code 연결 끊기`. 등록 요청 복사는 실패 대화상자에서.
3. AI 패널(있는 앱)에 `Claude Code에 연결`·`Claude Code 열기` 단추. 안내 문구에 Claude Code를 함께 적는다.
4. 켤 때 `getServer()`로 상태를 보고, 등록된 실행 파일이 지금 것과 다르면(`pointsTo`가 false) 설치판에서만 `connect()`로 다시 넣는다. 포터블판은 연결하지 않는다.
5. 열기: `findClaude()` → (연결 안 됨이면 `isConnected()`로 한 번 더 보고) 연결 흐름 → `startFolder({ activeFile, folders })` → `openTerminal({ claude, cwd, prompt, readOnlyTools })`.
   - `READ_ONLY_TOOLS`는 MCP 서버의 `TOOLS` 중 `annotations.readOnlyHint`가 참인 것. 서버 파일은 `module.exports = { TOOLS, … }`를 내보내고 `require.main === module`일 때만 서버를 돌린다.
     파일은 바꾸지 않아도 오래 걸리는 작업을 시작하거나 앱 상태를 적는 도구(예: wecut의 `transcribe`)는 `ASK_FIRST`로 빼서 묻게 둔다.
   - 첫 부탁은 앱에 열린 문서를 확인하는 읽기 도구 하나만 부르게 한다(내용 전체를 읽지 않는다).
6. MCP 서버 결과 글은 **24,000자**를 넘기지 않는다. Claude Code는 기본 25,000토큰을 넘는 결과를 통째로 버린다. 길면 줄 경계에서 자르고 이어 읽는 법(범위·from)을 알려 준다.
7. 서버 `instructions`와 도구 설명은 Claude Desktop만 가정하지 않는다. Claude Code는 도구가 많으면 도구를 검색(ToolSearch)해서 찾으므로, 도구 설명에 사용자가 쓸 말(문서·시트·영상·표 등)이 들어가야 한다.
8. 웹판 AI 메뉴에도 같은 줄을 두고 누르면 "PC판에서 쓸 수 있어요"로 안내한다.
9. CHANGELOG·README의 AI 연결 설명에 Claude Code 열기를 적는다.

## 고치는 절차

1. 공통 동작은 **wenote**의 `desktop/main/claudeCode.cjs`(·시험·점검)에서 고친다. 다른 앱의 복사본을 직접 고치지 않는다.
2. wenote에서 `npm test`.
3. `npm run sync:claude-code` → 네 앱에 복사. 각 앱에서 `npm test`.
4. `npm run check:ai-sync`가 통과하면 앱마다 커밋한다.

앱 몫(대화상자 문구, 첫 부탁, 메뉴 위치)을 바꾸면 다섯 앱을 함께 맞춘다. 맞출 기준은 wenote다.

## 새 앱을 붙일 때

1. MCP 서버(`desktop/mcp/server.cjs`)와 Claude Desktop 연결(`claudeConfig.cjs`의 `serverEntry`)이 먼저 있어야 한다. Claude Code는 같은 서버 항목을 쓴다.
2. wenote의 `scripts/sync-claude-code.mjs` 대상(`TARGETS`)에 새 앱 폴더를 더하고 `npm run sync:claude-code`.
3. `desktop/main/claudeCodeConfig.cjs` 한 줄을 만든다. 서버 이름은 `wenote-<이름>`.
4. 위 점검표 2~9를 갖춘다. wenote `main.cjs`의 `// ── Claude Code 연결` 부분이 본보기다.
5. `package.json`에 `"check:claude-code": "node scripts/claude-code-check.mjs"`.

## 출시 전 점검

1. wenote에서 `npm run check:ai-sync` — 다섯 앱 공통 파일이 같은지.
2. 출시할 앱에서 `npm test` (공통 시험 포함), 데스크톱 스모크(있으면 Claude Code 열기 줄 포함).
   `npm run check:ai`는 임시 설정에서 실제 CLI 등록과 MCP 도구 호출을 확인한다. 사용자 AI 설정과 모델 사용량을 변경하지 않는다. CLI가 둘 다 없으면 설치를 안내하고 실패한다.
3. 설치판을 깔고 앱에서 **AI → Claude Code에 연결…**.
4. `npm run check:claude-code -- --call` — 사용자 범위 등록, `claude mcp get`의 연결 상태, 실제 `claude -p`로 읽기 도구 하나를 부르는 것까지 본다.
   등록하지 않고 설치판만 보려면 `-- --call --exe <설치한 실행 파일> --user-data <앱 사용자 데이터 폴더>`. 이때는 사용자 Claude Code 설정을 바꾸지 않는다(임시 `--mcp-config`).
5. 손으로 한 번: **AI → Claude Code 열기** → 새 터미널 창이 문서 폴더에서 열리고, Claude가 앱에 열린 문서를 묻지 않고 확인하는지.
