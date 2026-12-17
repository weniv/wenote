# wenote 웹판

## 2026-10-16 웹 개선과 검증

- 확인창을 열면 편집기·메뉴의 초점과 단축키를 막고, Tab·Shift+Tab으로 창 안의 단추를 이동한다. 닫으면 원래 화면으로 돌아간다.
- `npm run web:check`: 세 브라우저에서 확인창 이름·초점·Tab 이동·배경 단축키 차단을 검증한다.
- 빌드 뒤 `WEB_PRIVACY_BASE=https://배포주소 node scripts/web-privacy.mjs`로 실제 웹판의 열기·편집·저장과 문서 유출 방지를 검증한다. 합성 문서만 사용하고 접속 통계는 시험 응답으로 바꾼다.
- `WEB_CHECK_BASE=https://배포주소 npm run web:check`로 운영 웹판의 키보드 동작을 확인한다.
- GitHub Actions의 `web` 작업은 웹 관련 변경마다 같은 검증을 자동 실행한다.

설치하지 않고 Chrome·Edge에서 쓰는 wenote입니다. 주소: https://wenote.weniv.co.kr

데스크톱 앱과 같은 화면(메뉴·사이드바·탭·편집기)이고, **문서는 서버로 보내지 않습니다.**
사용자가 고른 폴더·파일에 브라우저가 바로 읽고 씁니다(File System Access API). 서버에는 화면 파일만 있습니다.

## 쓰는 법

- 파일 → **폴더 열기**: 문서 폴더를 고르면 사이드바에 나옵니다. 브라우저가 "이 사이트가 파일을 수정하도록 허용할까요?"를 물으면 허용합니다.
  다음에 열면 사이드바의 최근 폴더를 눌러 다시 허용합니다(Chrome의 "방문할 때마다 허용"을 고르면 묻지 않습니다).
- 파일 → **열기**(Ctrl+O)·끌어놓기로 파일 하나만 열 수도 있습니다. 이때는 문서 옆 폴더가 없어 그림·하위 문서를 넣을 수 없으므로, 그 문서가 든 폴더를 열면 됩니다.
- **저장**(Ctrl+S)은 그 파일 자리에 바로 씁니다. 새 문서는 저장할 곳을 묻습니다.
- **PDF**(Ctrl+P): 브라우저 인쇄 창이 뜹니다. 대상을 "PDF로 저장"으로, "머리글과 바닥글"은 끕니다.
- 브라우저가 먼저 가져가는 키는 바꿨습니다: 새 탭 **Alt+N**, 탭 닫기 **Alt+W**, 다음·이전 탭 **Alt+PageDown·PageUp**. 확대·축소는 브라우저 확대(Ctrl+=·Ctrl+-)입니다.
- 쓰던 글은 브라우저(IndexedDB)에 자동 보관되어, 탭을 닫거나 브라우저가 꺼져도 다시 열면 불러올지 묻습니다.
- Safari·Firefox는 폴더를 열 수 없습니다. 파일을 불러와 고친 뒤 저장하면 내려받기로 저장됩니다.
- 데스크톱 앱에만 있는 것: GitHub 저장소 연결, Claude·ChatGPT Desktop 연결, 파일 탐색기에서 보기, `.md` 파일 연결.
  GitHub 저장소(파일 메뉴)·AI 메뉴는 데스크톱과 같은 자리에 두고, 누르면 PC 설치형에서만 제공한다고 알린 뒤 내려받는 곳을 열어 줍니다.
- 메뉴 막대 맨 오른쪽 **다운로드**: PC 설치형 wenote 페이지(https://weniversity.co.kr/store/wenote/)를 새 탭으로 엽니다.

## 구조

데스크톱 앱(`desktop/`)의 화면 코드와 파일 처리 모듈을 **고치지 않고 그대로** 쓰고, Electron이 하던 일만 브라우저로 옮겼습니다.

```
index.html               바깥 틀 (메뉴 막대 + 화면 자리)
doc.html, tabs.html, sidebar.html   데스크톱 화면 셋을 iframe으로 띄우는 입구
src/shell/main.js        바깥 틀 = 데스크톱 메인 프로세스(desktop/main/main.cjs)를 옮긴 것: 탭, 열기·저장·내보내기, 사이드바, 닫기 확인
src/shell/vfs.js         고른 폴더·파일의 손잡이(handle)를 "/폴더 이름/하위/문서.md" 경로로 부른다 (IndexedDB에 기억)
src/shell/menu.js        메뉴 막대 (desktop/main/menu.cjs와 같은 메뉴. GitHub·AI는 PC 설치형 안내, 맨 오른쪽 다운로드 링크)
src/shell/keys.js        메뉴 단축키
src/shell/drafts.js      자동 보관본 (IndexedDB)
src/node/                node:fs·node:path·Buffer 대용. desktop/main의 textFile·folderTree·subpages·images·renameDocument·settings를 그대로 쓰게 한다
src/frames/              문서·탭 줄·사이드바 화면에 통로(window.wenote 등)를 여는 다리 (데스크톱 preload 자리)
src/renderer/            웹판에서 바꿔 끼우는 화면 파일: assetPaths.js(그림 주소), ShortcutsDialog.jsx(단축키 목록)
public/sw.js             서비스 워커: /__wenote/… 주소의 그림·CSS·글꼴을 바깥 틀에 읽어 달라고 해서 보여 준다
```

- 바꿔 끼우기는 `vite.web.config.js`가 합니다: `editor/`의 `host.js` 두 파일은 데스크톱 것을, `desktop/renderer/assetPaths.js`·`ShortcutsDialog.jsx`는 웹판 것을 쓰고,
  `desktop/main/*.cjs`(CommonJS)는 ES 모듈로 바꿔 `node:fs` 등을 `src/node/`로 잇습니다.
- 파일 쓰기는 브라우저가 다 쓴 뒤 한 번에 바꿔 넣으므로, `textFile.cjs`가 만드는 임시 파일은 사용자 폴더에 만들지 않고 메모리에만 둡니다.
- 다른 프로그램이 고친 파일은 보고 있는 탭만 몇 초마다(그리고 브라우저 탭으로 돌아올 때) 수정 시각으로 확인합니다.
- 처음 켜면 예제 문서를 브라우저 안 저장소(OPFS)의 "wenote 예제" 폴더에 풀어 엽니다.
- https(또는 localhost)에서만 폴더 열기와 서비스 워커가 동작합니다.

## 문서가 서버로 가지 않는다는 것

문서 글자·파일 이름·폴더 이름은 어떤 형태로도 서버(이 사이트·다른 사이트)로 가지 않습니다. 브라우저가 내는 요청은 셋뿐입니다.

- 이 사이트: 화면 파일을 받는 GET (`/`, `*.html`, `/sw.js`, `/assets/…`, `/bundled/…`). 쿼리·본문이 없습니다.
- 접속 통계(`https://dev.wenivops.co.kr/api/weniv_analytics/…`): 페이지를 열 때 한 번 POST, 본문은 `{"url": 사이트 주소 + 경로}`뿐입니다 (`src/shell/analytics.js`).
- 문서가 직접 가리키는 인터넷 주소(`![](https://…)` 그림, HTML 문서의 인터넷 서식·글꼴): 사용자가 넣은 주소라 막지 않습니다. 그 주소만 불러오고, Referer(이 사이트 주소)도 보내지 않습니다.

지키는 방법:

- 문서 옆 파일(그림·서식)은 서비스 워커가 `/__wenote/…` 주소를 받아 브라우저 안에서 읽어 줍니다 (`public/sw.js`). 서비스 워커가 화면을 맡지 않았거나(처음 띄우는 중·막은 브라우저), 폴더 없이 연 문서의 상대 주소는 어디에도 묻지 않는 주소(`wenote-no-folder:`)로 바꿉니다 (`src/renderer/assetPaths.js`). 서비스 워커는 화면 파일이 아닌 이 사이트 주소(`/images/a.png` 등)를 서버에 묻지 않고 없다고 답합니다.
- Firefox는 HTML 문서 화면(srcdoc)을 미리 읽을 때 `<base>`를 보지 않으므로, 문서 화면과 인쇄 화면에 따로 보안 정책을 넣어 이 사이트에서는 앱 글꼴과 서비스 워커 주소만 읽게 합니다 (`src/renderer/documentPolicy.js`).
- 보안 정책(CSP, `csp.mjs`): 데이터를 보낼 수 있는 곳(`connect-src`)은 이 사이트와 접속 통계뿐입니다. 화면 파일의 `<meta>`와 `nginx.conf` 응답 헤더가 같은 값을 씁니다(`npm test`가 확인). nginx는 location에 `add_header`가 있으면 server의 것을 물려주지 않으므로 location마다 다시 적었습니다. 혹시 `/__wenote/`가 서버까지 오면 기록하지 않고 끊습니다.
- `npm run web:privacy`: Chromium(폴더 열기)·Firefox·WebKit(파일 열기·내려받기)에서 열기 → 입력 → 붙여넣기(글·그림) → 저장 → 미리보기 → HTML 내보내기 → 인쇄 → HTML 문서 열기·고치기·저장을 하며 브라우저의 모든 요청과 서버에 닿은 모든 요청을 적고, 위 셋 말고 다른 요청이 없고 어떤 요청의 주소·헤더·본문에도 문서 글자·이름이 없음을 단언합니다. 릴리스 빌드(GitHub Actions)에도 들어 있습니다.

## 개발

```bash
npm run web          # http://localhost:5175
npm run web:build    # dist-web/
npx playwright install chromium firefox webkit
npm run web:smoke    # 세 브라우저: 파일 열기·한글 입력(조합)·내려받기 저장이 한 바이트도 같은지·다시 열기
npm run web:privacy  # 세 브라우저: 문서 내용·파일 이름이 어떤 요청에도 없는지
npm test             # tests/web.test.mjs: path·Buffer 대용, 단축키, 그림 주소, 폴더 손잡이 위 파일 읽고 쓰기
```

## 웹판 올리기

`web/docker-compose.yml`로 띄웁니다. 앞단의 리버스 프록시(Traefik)가 https를 붙이는 것을 전제로 합니다. 주소와 네트워크 이름은 쓰는 환경에 맞게 바꿔 주세요.

```bash
cd web
docker compose up -d --build
```

컨테이너에는 사용자 파일이 남지 않습니다.

