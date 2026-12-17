# wenote

**AI 연결:** Claude Desktop·Claude Code 터미널·ChatGPT Desktop·Codex 터미널을 지원합니다. 메뉴 **AI → Codex에 연결…**로 연결하고 **Codex 열기**로 지금 문서의 폴더에서 시작합니다. ChatGPT Desktop과 Codex는 같은 MCP 설정을 쓰므로 연결·해제가 함께 적용됩니다.

보이는 대로 편집하고, 저장하면 마크다운 원문이 그대로 남는 React 편집기입니다.
Tiptap v3(ProseMirror) 위에 MIT 확장만 써서 만들었습니다.

- **마크다운 무손실 왕복**: 불러온 원고를 고치지 않고 저장하면 한 글자도 바뀌지 않습니다. 고친 블록만 다시 마크다운으로 쓰고, 나머지 블록은 원래 표기(줄바꿈·목록 기호·표 정렬)를 그대로 둡니다. 고친 블록 안에서도 사용자가 고친 곳만 바꾸고 원래 표기(괄호·물결표 앞에 `\`를 붙이지 않음, 목록 기호, 표 칸 맞춤)를 지킵니다(`editor/lib/spellingMerge.js`). 편집기로 옮길 수 없는 문법은 "원문 블록"으로 보존합니다.
- **블록 조작**: `/` 슬래시 메뉴, 블록 핸들(끌어 옮기기: 파란 막대와 하위·병렬·바깥 이름표, `editor/lib/blockMove.js`), 선택 서식 메뉴, 표 행·열 핸들(추가·삭제·끌어 옮기기·복사 붙여넣기), 코드 언어 선택, Mermaid 다이어그램·그래프 블록(막대·선·원 등, CSV 자료)
- **찾기·바꾸기** (Ctrl+F, Ctrl+H): 편집 화면과 마크다운 원문 모두. 대소문자 구분, 단어 단위, 정규식(`$1`로 바꾸기), 원문 블록 안 글, 모두 바꾸기(되돌리기 한 번으로 돌아감)
- **그림 크기**(본문 폭의 %, 손잡이·25/50/75% 단추, `editor/lib/imageSize.js`), **코드 블록 Tab 들여쓰기**(`codeIndent.js`), **표 열 정렬**, **키보드 키·위/아래 첨자**(`<kbd>`·`<sub>`·`<sup>`, `inlineTags.js`), README 배지(`linkedImages.js`)
- **할 일 목록**: `- [ ] `를 치면 할 일 항목, 할 일·보통 항목이 섞인 목록도 하나로 편집, 목록에 여러 줄 붙이면 줄마다 항목(`markdownInput.js`, `markdownClipboard.js`)
- **그림 캡션·대체 글**(그림 속성 창, 캡션은 `![설명](주소 "캡션")`, 미리보기용 `rehypeImageCaptions`), 슬래시 메뉴 한글 낱자·초성 찾기(`hangulSearch.js`)
- **링크 말풍선**(커서가 링크 안에 있으면 주소·열기·복사·고치기·지우기), **px 폭 HTML 그림 줄**을 그림으로 편집(`<img src width="300" />`, 고치지 않으면 그 줄 그대로)
- **편집 / 마크다운 원문 / 미리보기** 세 가지 보기, 이미지 붙여넣기·끌어놓기 업로드, 브라우저 자동 보관(다시 열면 불러오기)
- **데스크톱 앱** (Windows·Mac): 인터넷 없이 쓰는 마크다운·HTML 편집기. 위니버시티에서 무료로 내려받게 한다. → [데스크톱 앱](#데스크톱-앱)
- **웹판** (Chrome·Edge): 설치 없이 데스크톱 앱과 같은 화면으로 쓴다. 문서는 서버로 보내지 않고 고른 폴더에 바로 저장한다(문서 글자·파일 이름이 어떤 요청에도 실리지 않음을 `npm run web:privacy`가 세 브라우저에서 확인한다). https://wenote.weniv.co.kr → [웹판](#웹판)

## 폴더 구성

```
editor/                  ← 다른 프로젝트에 복사하는 폴더 (편집기 본체)
  components/            React 화면 (ContentEditor.jsx가 입구)
    host.js              프로젝트별 기능 — 화면 쪽 (알림, 업로드, 미리보기 HTML, Mermaid)
  lib/                   마크다운 변환·확장 (DOM·React 없이 동작)
    host.js              프로젝트별 기능 — 변환기 쪽 (이미지 주소 바꾸기)
  styles/                기본 본문 서식(MDRenderer.scss)과 테마 변수(theme.css)
playground/              편집기를 혼자 띄워 보는 화면 (npm run dev)
desktop/                 데스크톱 앱 (Electron)
  main/                  메인 프로세스: 창·메뉴·파일 읽고 쓰기·이미지 저장·자동 보관
  mcp/                   Claude Desktop·Claude Code·ChatGPT 연결 (MCP 서버: 노트 읽기·찾기·고치기·하위 문서 만들기·폴더 허락 받기)
  preload.cjs            화면에 열어 주는 통로 (window.wenote)
  renderer/              앱 화면 (React). host/에 데스크톱용 host.js 두 파일
    html/                HTML 편집·내보내기 (DOM·Electron 없이 동작: 블록 변환, 원문 끼워 넣기, 내보내기 HTML)
  build/                 앱 아이콘 (임시)
web/                     웹판 (데스크톱 화면을 그대로 쓰고, Electron 메인 프로세스 일을 브라우저가 한다) → web/README.md
  src/shell/             바깥 틀: 메뉴 막대·탭·사이드바·파일 열고 저장 (desktop/main/main.cjs를 옮긴 것)
  src/node/              node:fs·node:path 대용 (File System Access API). desktop/main/*.cjs를 그대로 쓰게 한다
  src/frames/            문서·탭 줄·사이드바 화면을 바깥 틀에 잇는 다리 (데스크톱 preload 자리)
  public/sw.js           문서 옆 그림·서식 파일을 화면에 보여 주는 서비스 워커
  Dockerfile, docker-compose.yml, nginx.conf   웹판 올리기
tests/                   변환 왕복·표 조작·경계 검사·데스크톱 파일 처리 (npm test)
scripts/sync-editor.mjs  쓰는 프로젝트에 넣는 복사 스크립트
scripts/desktop-dev.mjs  데스크톱 앱 개발 실행
```

본체는 `editor/` 밖을 부르지 않습니다. 프로젝트마다 다른 기능은 `host.js` 두 파일에만 둡니다.

## 다른 프로젝트에서 쓰기

### 1. 복사하기

방법은 두 가지입니다.

- **손으로 복사**: `editor/` 폴더를 프로젝트의 `src/editor`에 그대로 복사합니다.
- **복사 스크립트** (계속 wenote를 따라갈 프로젝트): `scripts/sync-editor.mjs`를 프로젝트의 `scripts/`에 복사하고, 파일 위쪽 "설정"(wenote 위치, 둘 폴더, 복사할 폴더)을 고칩니다. `package.json`에 `"sync:editor": "node scripts/sync-editor.mjs"`를 넣습니다.
  - `npm run sync:editor`: wenote에서 가져옵니다. 복사본 첫 줄에 원본 경로가 표시됩니다.
  - `npm run sync:editor -- --check`: 원본과 같은지만 확인합니다 (다르면 종료 코드 1).
  - `host.js`는 덮어쓰지 않습니다. 프로젝트에 없을 때만 기본값을 한 번 넣습니다.

복사본은 직접 고치지 않습니다. 편집기를 고칠 때는 wenote에서 고치고 다시 가져옵니다.

`htmlPreview`를 켠 HTML 코드 블록은 `sandbox="allow-scripts"`와 nonce CSP로 높이 측정·링크 이동 차단용 고정 스크립트만 실행합니다. `allow-same-origin`은 주지 않습니다. HTTPS 그림·CSS·폰트·미디어는 연결 전에 설정한 `credentialless`가 지원될 때만 허용하고, 미지원에서는 추가 CSP로 외부 자산을 막습니다. 공통 정책은 `editor/lib/htmlPreviewPolicy.js`에 있습니다. 원문과 보기 방식·높이(80~640px)는 그대로이며, 별도 렌더러도 `createHtmlPreview`를 재사용할 수 있습니다.

`npm run test:html-preview-security`는 로컬 TLS 서버가 실제 받은 Cookie 헤더, 미지원 대체 동작, 실행·이동 차단, 높이와 기존 화면의 픽셀 일치를 검사합니다. Python의 `cryptography`와 Playwright Chromium이 필요하며, 결과는 `.html-preview-check/`에 남깁니다.

### 2. 패키지 설치

`package.json`의 `dependencies`가 본체와 기본 host가 쓰는 목록입니다 (`npm test`의 경계 검사가 이 목록을 확인합니다).
SCSS를 쓰므로 `sass`도 필요합니다.

```bash
npm install @tiptap/core @tiptap/extension-code @tiptap/extension-code-block @tiptap/extension-hard-break \
  @tiptap/extension-heading @tiptap/extension-image @tiptap/extension-list @tiptap/extension-paragraph @tiptap/extension-table \
  @tiptap/extensions @tiptap/markdown @tiptap/pm @tiptap/react @tiptap/starter-kit \
  @uiw/react-markdown-preview@5.1.5 classnames marked mermaid unified remark-parse remark-gfm remark-directive \
  remark-frontmatter remark-rehype rehype-sanitize rehype-stringify
npm install -D sass
```

### 3. host.js 고치기

기본 `host.js`는 서버 없이 동작합니다. 실제 프로젝트에서는 최소한 이미지 업로드를 바꿔야 합니다.

| 파일 | 내보내는 것 | 기본값 |
| --- | --- | --- |
| `lib/host.js` | `resolveAssetUrl(src)` | 그대로 둔다 |
| `components/host.js` | `useEditorNotify()` | 콘솔에 남긴다 |
| | `useEditorDarkMode()` | `false` |
| | `codeFontClass` | `""` |
| | `renderMermaidSvg(source, theme)` | mermaid로 그린다 |
| | `renderRawPreview(source)` | remark → 정화된 HTML |
| | `uploadEditorImage(file, domain)` | 임시 주소(`blob:`) — **서버 업로드로 바꿀 것** |
| `lib/host.js` | `draftStorage` | `null` (자동 보관에 `localStorage`를 쓴다) |

`draftStorage`는 나중에 더한 것이라 예전 `host.js`에는 없어도 된다.

### 4. 쓰기

```jsx
import ContentEditor from "./editor/components/ContentEditor";
import MarkdownPreview from "@uiw/react-markdown-preview";

<div className="wenote-theme">
  <ContentEditor
    value={markdown}
    onChange={setMarkdown}
    uploadDomain="board"
    renderPreview={(source) => (
      <div className="mdRenderer">
        <MarkdownPreview source={source} />
      </div>
    )}
    draftKey="post-123"
  />
</div>
```

- `uploadDomain="book"`이면 교재 모드입니다. 위니북스 문법(`:::상자`, `::버튼[글자]{속성}`, `<highlight>`, 한글에 붙은 `**굵게**`)을 켭니다. Mermaid 코드 블록 미리보기는 늘 켜집니다.
- **그래프 블록 켜기**(기본 꺼짐): `chartTools`(`{ upload?, listFiles? }`)를 주면 슬래시 '그래프'와 ```` ```chart ```` 블록 그리기·도구 줄이 켜집니다. `upload`가 없으면 CSV 올리기 대신 'CSV 가져오기'로 자료를 블록 글 안에 적습니다(wenote 앱은 이 방식: 문서 하나에 자료까지 들어 있어 옮겨도 그대로). 슬래시 '다이어그램'(Mermaid 예시)은 늘 있습니다.
- `memoAuthor`는 새 메모를 쓴 사람 이름, `memoMargin`을 켜면 본문 오른쪽 여백에 메모 상자를 세웁니다(`MemoMargin.jsx`, 쓰는 곳의 CSS가 `[data-memo-margin]`일 때 여백 자리를 냅니다).
- `resetKey`를 바꾸면 `value`를 다시 불러옵니다 (예: 이력 복원). `uploadFile`로 업로드 함수를 직접 넘길 수도 있습니다.
- `controllerRef`로 바깥에서 조작합니다: `flush()`(입력 중인 변경까지 반영한 마크다운, Ctrl+S 저장 직전에 부른다), `setMode()`, `openFind(replace)`(찾기·바꾸기 막대).
- **데스크톱·문서용 기능 끄기**: `fontStyles`(글꼴·크기 메뉴), `memos`(메모), `floatingImages`(도장·서명 — `position: absolute`로 저장), `arrows`(치는 대로 바뀌는 화살표), `tableWidths`(표 칸 너비 메모)를 `false`로 주면 그 기능을 새로 쓰는 메뉴·슬래시 항목·입력 규칙만 숨깁니다. 기본은 모두 켜짐.
  문서에 이미 든 것은 그대로 읽고 저장하므로 원문이 바뀌지 않습니다. 공개 화면 렌더러가 이 표기를 그리지 않는 곳(위니버시티 등)에서 끕니다. 놀이터의 "데스크톱 기능 끄기"로 확인합니다.
- `ariaLabel`: 화면 읽기 프로그램이 읽는 편집 영역 이름 (기본 "본문").
- `onOpenLink(href)`: 링크 말풍선의 "열기"와 Ctrl+클릭이 부른다. 주지 않으면 말풍선의 "열기"는 http(s) 주소만 새 탭으로 연다.
- 키보드: 그림을 고르고 Alt+Enter(그림 속성·교재 그림 대체 글), 원문 블록을 고르고 Enter(원문 입력란, Esc로 돌아옴), 할 일 항목에서 Ctrl+Enter(체크).
- **글 편집기 키 켜기**(기본 꺼짐, 주지 않으면 전과 같다): `editorShortcuts`(취소선 Ctrl+Shift+X, ```` ```js ```` + Enter로 코드 언어, 원문 보기의 Tab 들여쓰기·Enter 목록 잇기·Ctrl+B/I/K·Alt+↑↓), `tabStop`(문단 Tab이 편집기 밖으로 나가지 않음, Esc 다음 Tab은 나감), `noteLinkTrigger`(`[[`로 `onLinkPage`를 불러 글 안에 링크). wenote 앱과 놀이터는 켭니다.
- 그 밖의 props는 `editor/components/ContentEditor.jsx` 위쪽 주석에 있습니다.

### 글자 크기 기준

편집기 스타일의 `rem`은 **1rem = 10px**(`html { font-size: 62.5% }`) 기준입니다.
html 글자 크기가 16px인 프로젝트는 편집기 스타일의 rem만 px로 바꿉니다. Vite 예시:

```js
// vite.config.js
const editorDir = `${path.sep}src${path.sep}editor${path.sep}`;
const editorRemToPx = {
  postcssPlugin: "editor-rem-to-px",
  Declaration(declaration) {
    const file = declaration.source?.input?.file || "";
    if (!path.normalize(file).includes(editorDir) || !declaration.value.includes("rem")) return;
    declaration.value = declaration.value.replace(/(-?\d*\.?\d+)rem\b/g, (_, v) => `${Math.round(parseFloat(v) * 1000) / 100}px`);
  },
};
// css: { postcss: { plugins: [editorRemToPx] } }
```

### 테마 변수

편집기 스타일은 `--primary`, `--background`, `--grayLv1~4` 같은 CSS 변수를 읽습니다. 목록은 `editor/styles/theme.css`에 있습니다.
편집기를 감싼 요소에 `wenote-theme` 클래스를 붙이거나, 사이트에 같은 이름의 변수를 정의합니다.
Next.js에서는 컴포넌트 파일의 `"use client"`가 그대로 쓰이고, Vite에서는 빌드 경고만 숨기면 됩니다 (`vite.config.js` 참고).

## wenote에서 개발하기

Node 22(22.12 이상)가 필요합니다. Electron 설치(`npm ci`)와 시험(`npm test`의 글롭)이 Node 20에서는 되지 않습니다.

```bash
npm install
npm run dev     # 놀이터 (http://localhost:5173) — 오른쪽에 마크다운 출력, 위에 "불러온 원문과 같음" 표시
npm test        # 변환 왕복·표 조작·경계 검사
npm run editor:smoke  # 놀이터를 Chromium으로 눌러 보기 (링크 말풍선·그림 메뉴·찾기·할 일 Ctrl+Enter·한글 조합 중 Enter)
npm run build   # 놀이터 빌드 확인
```

고친 뒤에는 쓰는 프로젝트에서 `npm run sync:editor`로 가져오고, 그 프로젝트의 검사도 돌립니다.

## 데스크톱 앱

인터넷 없이 쓰는 마크다운·HTML 편집기입니다. 편집기 본체(`editor/`)를 그대로 쓰고, 프로젝트별 기능(`host.js`)만 데스크톱용으로 바꿔 끼웁니다
(`vite.desktop.config.js`). 본체에 고친 내용은 데스크톱 앱과 다른 프로젝트가 함께 받습니다.

- 파일: 새 탭·새 창·열기·저장·다른 이름으로 저장·최근 파일, `.md` 파일 연결(더블 클릭으로 열기), 창에 끌어놓아 열기.
  탭 줄의 +와 새 탭(Ctrl+N)은 마크다운이고, **파일 → 새 HTML 문서·새 SVG 그림**으로 HTML·SVG를 새로 만듭니다.
- 사이드바: 창 왼쪽에 작업 폴더(파일 → 폴더 열기)의 문서를 나무 모양으로 보여 줍니다. 눌러 열고, 오른쪽 클릭으로 새 문서·새 폴더·이름 바꾸기·복제·경로 복사·지우기를 합니다.
  이름 바꾸기(F2)와 끌어 옮기기는 그 문서(하위 문서 폴더 함께)를 가리키는 링크도 고칩니다. 문서를 자기 하위 문서 폴더 안으로 옮기거나, 상관없는 폴더가 문서의 하위 문서 폴더로 묶이게 되는 이름·자리는 막습니다.
  웹판은 브라우저가 폴더를 옮겨 주지 못해 폴더를 끝까지 복사하고 개수를 맞춘 뒤에만 원래 폴더를 지웁니다(중간에 실패하면 사본을 걷어 내고 원래 폴더를 그대로 둡니다). 지우기(Delete)는 무엇이 사라지는지 보여 주고 휴지통으로 보냅니다(웹판은 되돌릴 수 없다고 알립니다).
  저장하지 않은 문서는 지우거나 옮기지 않고, 하위 문서가 딸린 문서를 지우면 하위 문서 폴더는 남깁니다. ↑↓로 다니고 →·←로 폴더를 펴고 접습니다. 폴더에서 찾기도 합니다.
  Ctrl+\로 숨기고 열며, 숨기면 탭 줄 왼쪽 끝에 다시 여는 폴더 아이콘이 뜹니다. 열고 닫을 때 왼쪽에서 밀려 나옵니다. 오른쪽 끝을 끌어 폭을 바꿉니다. 창이 좁으면 열 때만 문서 위에 뜹니다.
- 탭: 문서마다 탭으로 엽니다(메모장·VS Code처럼). 저장하지 않은 탭은 ●, 저장한 탭은 ×. 끌어서 순서를 바꾸고, 가운데 단추로 닫습니다. 마지막 창에 열려 있던 파일은 다음에 켤 때 다시 엽니다.
  오른쪽 클릭으로 다른 탭·오른쪽 탭 닫기, 경로 복사, 파일 위치 열기를 하고, 닫은 탭은 Ctrl+Shift+T(웹판은 파일 메뉴)로 다시 엽니다.
- 빠르게 열기(파일 → 빠르게 열기, Ctrl+Shift+P): 작업 폴더의 문서를 이름·경로로 찾아 엽니다(한글 초성도 됩니다). Ctrl+P는 인쇄, Ctrl+Shift+O는 목차라 그 옆 키를 씁니다.
  웹판은 Firefox가 Ctrl+Shift+P(새 사생활 보호 창)를 먼저 가져가서 파일 메뉴로만 엽니다.
- 다른 노트 링크: 본문에서 `[[`를 치거나 빈 줄에서 `/페이지 링크`를 고르면 같은 창으로 노트를 골라 상대 경로 링크(`[제목](폴더/문서.md)`)를 넣습니다. 고르지 않고 닫으면 친 `[[`는 그대로 남습니다.
- 오른쪽 클릭(데스크톱): 잘라내기·복사·붙여넣기·서식 없이 붙여넣기·모두 선택, 링크 위에서는 링크 열기·주소 복사·지우기, 표 안에서는 행·열 넣기와 지우기. 웹판은 브라우저 메뉴를 그대로 씁니다.
  서식 없이 붙여넣기(편집 메뉴·오른쪽 클릭·Ctrl+Shift+V)는 글자판의 마크다운 기호를 서식으로 되살리지 않고 글자 그대로 넣습니다.
- 원문 보기(Ctrl+2)도 글 편집기처럼: Tab·Shift+Tab 들여쓰기, Enter로 목록·할 일·인용 잇기(빈 항목에서 Enter는 끝내기), Ctrl+B·I·K로 감싸기, Alt+↑↓로 줄 옮기기. 한글 조합 중에는 끼어들지 않습니다.
  보기를 바꿔도 커서 자리와 화면 높이가 이어집니다.
- 편집 보기: 취소선 Ctrl+Shift+X, ```` ```js ````를 치고 Enter면 그 언어의 코드 블록. 문단에서 Tab을 눌러도 초점이 편집기 밖으로 나가지 않고, Esc 다음 Tab으로 나갑니다.
- 원문 보존: 고치지 않은 블록은 그대로, 줄바꿈(CRLF/LF)·BOM·인코딩(UTF-8, UTF-16)도 원래대로 저장합니다.
  예전 한국어 인코딩(EUC-KR·CP949) 파일은 읽을 수 있고, 저장하면 UTF-8이 된다고 열 때 알립니다. 글자 파일이 아니면 열지 않습니다.
- 이미지: 붙여넣거나 끌어놓으면 문서 옆 `images/` 폴더에 저장하고 상대 경로(`images/…png`)로 넣습니다. 새 문서는 먼저 저장합니다.
- 자동 보관: 작성 중인 글을 사용자 데이터 폴더(`drafts/`)에 바로 씁니다. 앱이 강제로 꺼져도 다시 열면 불러올지 묻습니다.
  저장하지 않은 새 문서도 다음에 앱을 켜면 그 탭을 다시 열어 묻습니다.
- 닫을 때 저장하지 않은 내용이 있으면 저장 / 저장 안 함 / 취소를 묻습니다. 방금 친 글자(입력을 모으는 중)까지 확인한 뒤에 묻습니다.
- 다른 프로그램(AI 연결, 동기화 폴더, 다른 편집기)이 연 파일을 고치면, 고친 내용이 없을 때는 바뀐 블록만 바꿔 끼우고(Ctrl+Z로 그 변경을 되돌리고, 앞서 고친 이력도 남습니다) 있을 때는 알립니다.
  빈 줄·기호 같은 표기만 바뀌어 화면의 내용이 같으면 되돌릴 단계가 없으므로 그렇다고만 알립니다.
  저장할 때 그 사이 파일이 바뀌었으면 덮어쓸지 묻습니다. 다른 창에서 연 파일로는 다른 이름으로 저장하지 않습니다.
- 다른 이름으로 저장해 폴더가 바뀌면 문서가 가리키는 옆 폴더 그림(`images/…`)을 새 폴더로 함께 복사합니다.
- 찾기·바꾸기(Ctrl+F, Ctrl+H)는 HTML 문서 편집 화면에서도 됩니다. 목차(보기 → 목차, Ctrl+Shift+O)로 제목을 눌러 그 자리로 갑니다.
  단축키 목록은 도움말 → 단축키(Ctrl+/)에 있습니다. 밑줄(Ctrl+U)은 마크다운에 없어 쓰지 않습니다.
- 미리보기는 원고의 HTML을 그리되 페이지를 옮기는 요소(`<meta refresh>`, `<iframe>` 등)·스크립트·다른 컴퓨터의 공유 폴더 주소(`\\서버\…`, `//서버/…`)는 뺍니다
- 보기 메뉴: 편집(Ctrl+1)·마크다운 원문(Ctrl+2)·미리보기(Ctrl+3), 위니북스 문법(교재 모드), 확대·축소(Ctrl+=·Ctrl+-, Ctrl+휠)
- 메모: 글자를 골라 메모를 달면 쓴 사람(파일 → 사용자 이름…, 비우면 컴퓨터 사용자 이름)과 날짜가 함께 남고, 한글처럼 종이 오른쪽 여백에 상자로 보입니다. 상자를 누르면 고치거나 지웁니다.
- 처음 켜면 예제 문서를 사용자 데이터 폴더(`samples/`)에 풀어 엽니다. 견본 도장(`desktop/samples/images/견본-도장.png`)을 끌어 보고 저장·PDF까지 해 볼 수 있습니다. 도움말 → 마크다운 문법 예제로 다시 엽니다.
- 미리보기의 인터넷 링크는 기본 브라우저로, 다른 `.md` 링크는 wenote로 엽니다
- 글꼴(Pretendard, Source Code Pro)을 앱에 넣어 인터넷 없이도 같은 모양입니다
- 내보내기(파일 → 내보내기): **HTML**은 서식·이미지를 모두 넣은 파일 하나로, **PDF**(Ctrl+P)는 편집 용지(F7)의 크기·방향·여백으로 만듭니다.
  표·코드·그림이 쪽 중간에서 끊기지 않고, 인쇄 머리글·바닥글이 없습니다. Mermaid와 그래프 블록(블록 안에 자료를 적은 것)은 그림으로 넣습니다. 미리보기(Ctrl+3)도 그래프를 그립니다.

#### 하위 문서 (문서 안의 문서)

- 빈 줄에서 `/하위` → **하위 문서**: 제목을 물은 뒤 이 문서 옆 "문서 이름" 폴더에 새 문서(`# 제목`)를 만들고,
  이 자리에 그 문서로 가는 링크 한 줄을 넣고 저장한 뒤 새 탭으로 엽니다. 하위 문서의 하위 문서는 그 안에 다시 폴더를 만듭니다.

  ```
  프로젝트.md                 ← [회의록](프로젝트/회의록.md)
  프로젝트/회의록.md          ← [10월](회의록/10월.md)
  프로젝트/회의록/10월.md
  ```

  Notion을 마크다운으로 내보낸 모양과 같아 GitHub·다른 편집기에서도 그대로 읽힙니다 (`desktop/main/subpages.cjs`).
- 다른 `.md` 문서로 가는 링크 하나만 있는 줄은 **문서 링크 블록**으로 보입니다(문서 그림, 본문 글자색). 누르면 그 문서를 탭으로 엽니다.
  다른 링크는 Ctrl(Mac은 Cmd)을 누른 채 누르면 엽니다 (`editor/lib/pageLinks.js`, 편집기에 `onOpenLink`를 준 곳에서만 켜진다).
- 새 문서는 먼저 저장해야 하위 문서를 만들 수 있습니다(하위 문서 폴더를 둘 자리가 있어야 한다). HTML 문서에서는 만들지 않습니다.

#### 도장·서명 (떠 있는 그림)

- 한글처럼 씁니다. 그림을 **두 번 누르면 그림 속성**이 열립니다(그림 메뉴의 **속성**도 같다).
  **본문과의 배치**를 **글자처럼 취급**(보통 그림)에서 **글 앞으로**(글 위에 겹침) 또는 **글 뒤로**(글 아래에 깔림)로 바꾸고 설정하면,
  그림이 보이던 자리에 그대로 떠서 마우스로 끌어 원하는 곳에 놓을 수 있습니다. 떠 있는 그림은 속성에서 너비와 가로·세로 위치(mm)도 숫자로 맞춥니다.
  빈 줄에서 `/도장`(도장·서명)으로 그림을 고르면 처음부터 글 앞에 띄워 넣습니다.
- 그림을 한 번 누르면 그림 메뉴가 뜹니다: **글 앞** · **글 뒤** · **속성** · **글과 함께**(띄우기 해제) · 지우기.
- 떠 있는 그림은 끌어서 옮기고, 방향키로 1mm(Shift 5mm)씩 옮기고, 오른쪽 아래 손잡이로 크기를 바꿉니다. 글 뒤 그림은 Alt(Option)+클릭으로 고릅니다.
- 투명 배경 PNG는 빈 곳으로 아래 글자가 보입니다(글 앞으로 둔 도장 아래의 `(인)` 등). 흰 바탕이 있는 그림(JPG 등)은 바탕이 글자를 가립니다.
- 마크다운에는 그림 한 줄(HTML)로 남습니다. 글 흐름에서 자리를 차지하지 않고 **기준 블록**(바로 앞 블록) 아래에서 지정한 mm 거리만큼 옮겨 그립니다.
  끌어 놓으면 그림 가운데가 걸친(없으면 가장 가까운) 블록이 기준이 됩니다(한글의 "문단 기준"). 그래서 위에 글을 더 쓰면 도장이 그 문단과 함께 내려가고,
  다른 쪽으로 옮겨도 편집 화면·미리보기·HTML·PDF의 자리가 같습니다. `(인)` 글자 자체를 따라가지는 않으므로 기준 문단의 글꼴·줄바꿈을 바꾸면 자리를 다시 확인하세요.
- 쪽 윤곽에서는 그림이 한 쪽의 본문 영역(위·아래 여백 안쪽)을 넘지 않게 맞춥니다(한글의 "쪽 영역 안으로 제한").
  여백에 걸친 그림은 PDF에서 앞·뒤 쪽 끝에도 겹쳐 찍히기 때문입니다. 쪽 윤곽을 끄면 맞추지 않습니다.
  GitHub처럼 서식을 지우는 곳에서는 평범한 그림으로 보입니다.

  ```html
  <img src="images/직인.png" alt="직인" data-wenote-float="front" style="position: absolute; z-index: 2; width: 25mm; margin-left: 120mm; margin-top: -15mm;">
  ```

  wenote가 쓴 모양 그대로인 줄만 떠 있는 그림으로 읽고, 손으로 바꾼 HTML은 원문 블록으로 지킵니다 (`editor/lib/floatingImages.js`).

  **겹친 그림의 차례**: 그림을 고르면 그림 메뉴에 맨 앞으로·앞으로·뒤로·맨 뒤로가 나옵니다(같은 층, 곧 글 위끼리·글 뒤끼리). 차례는 `z-index` 값이 정합니다: 글 위는 1 이상(기본 2), 글 뒤는 -1 이하(기본 -1)이고, 값이 같으면 문서에서 뒤에 있는 그림이 위입니다. 차례를 바꾸면 같은 층 그림들의 값이 1씩 다르게(2, 3, 4…) 다시 매겨집니다(바뀌는 그림의 줄만 다시 쓰고, 되돌리기 한 번으로 돌아갑니다). 옛 문서의 `z-index: 2`·`-1`은 그대로 읽습니다 (`editor/lib/floatOrder.js`). 블록 그림(글 사이에 놓인 보통 그림)은 ⋮⋮ 손잡이를 끌어 위아래 순서를 옮기고, 그림 메뉴의 '위에 띄우기'로 떠 있는 그림으로, '글과 함께'로 다시 보통 그림으로 바꿉니다.
- "문서 모양 그대로" 편집하는 HTML 문서에서는 아직 쓸 수 없습니다.

#### Claude Desktop · Claude Code · ChatGPT Desktop 연결 (MCP)

Claude Desktop이 wenote 노트를 읽고 고칠 수 있게 MCP 서버를 함께 넣었습니다. 따로 Node를 설치하지 않아도 됩니다:
Claude Desktop이 wenote 실행 파일을 Node 모드(`ELECTRON_RUN_AS_NODE=1`)로 띄워 `desktop/mcp/server.cjs`를 돌립니다.

- **AI → Claude Desktop에 연결…**: Claude가 볼 노트 폴더를 고르면 Claude Desktop 설정(`claude_desktop_config.json`)에 `wenote`를 더합니다.
  다른 설정은 그대로 두고, 고치기 전 파일을 `.wenote-backup`으로 남깁니다. Claude Desktop을 완전히 껐다 켜면 도구가 보입니다.
  설치판을 옮기거나 다시 설치해 실행 파일 자리가 바뀌면 앱을 켤 때 설정을 따라 고칩니다. 포터블판은 실행 파일 자리가 매번 바뀌어 연결하지 않습니다.
- **AI → ChatGPT Desktop에 연결…**: 로컬 MCP를 지원하는 ChatGPT Desktop 설정(`~/.codex/config.toml`, `CODEX_HOME` 지정 시 해당 폴더)에 `wenote`를 추가합니다.
  기존 설정·주석을 보존하고 `.wenote-backup`으로 백업합니다. ChatGPT Desktop의 설정 → MCP servers에서 wenote를 확인하고 Restart를 누르거나 앱을 완전히 다시 켭니다.
  Codex CLI·IDE도 같은 설정을 사용합니다. 웹 대화에는 적용되지 않습니다. 연결 메뉴는 설정 저장을 의미하며 실제 서버 상태를 조회하지는 않습니다.
  공식 지원 범위: https://learn.chatgpt.com/docs/extend/mcp
- **AI → Claude Code에 연결…**: Claude Code(터미널)에 `wenote`를 사용자 범위로 넣습니다(`claude mcp add-json --scope user wenote …`, 이미 있으면 빼고 다시 넣음).
  어느 폴더에서 Claude Code를 켜도 쓸 수 있고, Claude Code를 새로 열거나 `/mcp`를 치면 도구가 보입니다. **AI → Claude Code 연결 끊기**는 `claude mcp remove --scope user wenote`.
  PATH와 `~/.local/bin`에서 `claude.exe`(Mac·리눅스는 `claude`)를 찾아 부릅니다. Windows에서 npm으로 깐 `claude.cmd`만 있거나 명령이 실패하면
  **등록 요청 복사**를 누릅니다. 복사한 글(한국어 부탁 + `add-json` 명령과 JSON)을 Claude Code 대화창에 붙여 넣으면 Claude가 셸에 맞게 등록합니다 (`desktop/main/claudeCode.cjs`).
- **AI → Claude Code 열기**: 새 터미널 창(Windows 새 콘솔·Windows Terminal, Mac 터미널 앱)에 Claude Code를 지금 보는 문서의 폴더에서 엽니다.
  연결하지 않았으면 먼저 연결하고, 첫 부탁으로 wenote에 열린 문서를 확인합니다. 그 창에서는 읽기 도구를 묻지 않습니다(`--allowedTools`).
  연결 코드는 wenote 가족 다섯 앱이 같은 파일을 씁니다. 고치는 절차와 출시 전 점검(`npm run check:claude-code -- --call`)은 [docs/claude-code-연결.md](docs/claude-code-연결.md).
- **AI → AI가 볼 노트 폴더…**: 세 연결이 공통으로 사용할 폴더를 보여 주고, **폴더 더하기**(지금 폴더는 그대로) 또는 **모두 다시 고르기**를 합니다(서버 재시작 불필요). 각 **연결 끊기·빼기** 메뉴는 해당 앱의 wenote 설정만 제거합니다.
- **폴더 허락 받기**: AI가 노트 폴더 밖 문서를 열려고 하면 오류에 등록 방법(위 메뉴)과 `request_folder_access` 도구를 알려 줍니다.
  AI가 `request_folder_access`를 부르면 켜져 있는 wenote 창에 "AI가 이 폴더를 보려고 해요 [허락] [거절]"이 뜨고(기본은 거절), 허락할 때만 노트 폴더에 더합니다
  (파일 경로를 주면 그 파일이 든 폴더). 앱이 꺼져 있으면 켜 달라고 안내합니다. 앱과 MCP 서버는 이름 있는 통로(Windows 파이프·Mac 소켓)와
  앱이 켤 때마다 새로 만드는 열쇠로 이어집니다 (`desktop/main/aiBridge.cjs`, `desktop/mcp/appBridge.cjs`, `desktop/main/folderAccess.cjs`).
- 세 연결 모두 설치판에서 사용합니다. 실행 파일 위치가 바뀌면 앱 시작 시 기존 연결의 경로를 갱신합니다. 이때 ChatGPT에서 설정한 활성화 여부는 유지합니다.
- 도구: `list_notes`(목록), `get_open_notes`(wenote에 열린 문서·지금 보는 문서), `read_note`, `search_notes`, `edit_note`(한 곳 바꾸기),
  `write_note`(전체 쓰기·새 문서), `create_subpage`(하위 문서 + 위 문서에 링크), `add_image`(그림을 문서 옆 `images/`에 저장해 넣기: `image_path` 또는 `image_base64`, `alt`, `after_text`, `width`. `layer`(front·behind)·`x_mm`·`y_mm`·`width_mm`를 주면 떠 있는 그림), `set_image`(있는 그림을 띄우기·풀기·mm 자리·크기·겹침 차례 `order`(front·back·forward·backward)·`move_after_text`로 옮기기), `request_folder_access`(폴더 보기 허락 받기), `open_in_wenote`(탭으로 열기)
- 닿는 곳: 고른 노트 폴더 안, 그리고 지금 wenote에 열린 문서와 그 하위 문서 폴더. 그 밖의 경로와 문서가 아닌 파일은 거절합니다.
- wenote에서 고치는 중이고 저장하지 않은 문서는 고치지 않습니다(Claude가 "먼저 저장해 달라"고 합니다). 앱은 열린 문서 목록을
  사용자 데이터 폴더의 `ai-session.json`에 적어 두고, 서버가 그것을 봅니다. Claude가 고친 문서는 앱이 알아채고 다시 불러옵니다.
- 쓰기는 앱과 같은 방법으로 원래 줄바꿈·BOM·인코딩을 지킵니다.
- 설치판에서는 서버 파일을 `app.asar` 밖(`resources/app.asar.unpacked/desktop/mcp`)에 둡니다 (`electron-builder.yml`의 `asarUnpack`).

#### 글꼴

- 앱에 **Pretendard, Noto Sans KR(본고딕), 나눔고딕, 나눔바른고딕, 나눔스퀘어 네오, 페이퍼로지, 나눔명조, 리디바탕, 나눔손글씨 펜, Source Code Pro, D2Coding**을 포함합니다. 인터넷 없이 선택·표시할 수 있고 PDF에도 같은 글꼴을 사용합니다.
- 서식 도구의 **글꼴 → 컴퓨터 글꼴 불러오기…**, 또는 **문서 서식(F6) → 컴퓨터 글꼴 불러오기…**로 설치된 글꼴 목록을 불러옵니다. 글꼴 메뉴에서는 이름을 검색할 수 있습니다.
- 컴퓨터 글꼴은 파일을 복사하거나 서버로 보내지 않고 이름만 저장합니다. 다른 컴퓨터에서 같은 모양으로 보려면 해당 글꼴이 설치되어 있어야 합니다. 설치·임베딩 가능 여부는 해당 글꼴의 라이선스를 따릅니다.
- 기본 글꼴은 SIL OFL 1.1로 배포되며, 저작권·라이선스 원문은 **도움말 → 제3자 라이선스 고지**에 있습니다. 추가 글꼴은 공식 배포본(또는 설치된 원본)을 변경 없이 포함했습니다. 출처·버전·SHA-256은 `desktop/licenses/fonts.json`에 기록합니다.
- HTML 내보내기는 글꼴 파일을 포함하지 않습니다. PDF를 사용하면 설치되지 않은 컴퓨터에서도 모양을 유지할 수 있습니다.

#### 쪽 윤곽과 편집 용지 (한글처럼)

- **보기 → 쪽 윤곽** (상태 막대 단추로도 켜고 끈다, 처음에는 켜져 있음): 한글처럼 종이를 한 장씩 그린다. 쪽 끝은 아래쪽 여백을 두고 끝나고,
  다음 쪽은 위쪽 여백부터 시작한다. 쪽이 나뉘는 자리는 인쇄(PDF)와 같다. 상태 막대에 전체 쪽 수가 나온다.
  - 종이 사이 간격은 화면에만 있다. 편집기는 화면 장식(ProseMirror decoration)으로, HTML 편집 화면은 표시한 요소로 넣고
    저장할 때 걷어 내므로 파일에는 들어가지 않는다 (`desktop/renderer/page/pageGaps.js`).
- **파일 → 편집 용지… (F7)**: 용지 종류(A4·A3·A5·B4·B5·Letter·Legal·사용자 정의), 방향(세로·가로), 위·아래·왼쪽·오른쪽 여백(mm).
- **파일 → 문서 서식… (F6)**: 제목 1~3과 본문의 글꼴·크기(pt)·굵기·색·위아래 간격. 마크다운 원문은 그대로 두고 편집 용지처럼 이 컴퓨터에 파일별로 기억합니다("새 문서에도 이 서식 쓰기"로 기본값). 편집 화면·쪽 윤곽·HTML·PDF 내보내기에 같은 서식이 쓰입니다.
  기본값은 A4 세로, 위 20·아래 15·왼쪽 20·오른쪽 20mm. "새 문서에도 이 설정 쓰기"로 기본값을 바꾼다.
- 마크다운에는 용지를 적을 자리가 없어 이 컴퓨터에 파일별로 기억한다. HTML 문서는 문서 안 인쇄 서식(`@page`)에 적는다(저장해야 남는다).
- 쪽 윤곽 화면과 PDF는 같은 서식·같은 본문 폭을 쓴다. 쪽 나눔은 브라우저 인쇄 규칙(표·코드·그림은 통째로 넘김, 제목은 다음 블록과 함께,
  문단은 앞뒤로 두 줄 이상)을 따라 계산한 것이라, 대부분 PDF와 같은 자리에서 나뉘지만 드물게 한두 줄 다를 수 있다.
- 쪽 윤곽과 내보내기에서는 제목 크기를 고정하고(웹 서식은 창 폭에 따라 바뀐다) 표를 본문 폭에 맞춘다(`desktop/renderer/page/printTypography.css`).

#### HTML 파일 편집

`.html` 파일 **하나**를 편집합니다. 열 때 내용을 보고 편집 방식을 고릅니다 (상태 막대에 표시).

| 편집 방식 | 이런 HTML | 저장 |
| --- | --- | --- |
| 블록 편집 | 제목·문단·목록·표·코드·이미지만 있는 단순한 HTML, wenote가 내보낸 HTML | 고친 블록만 다시 HTML로 쓴다 |
| 문서 모양 그대로 | CSS·스크립트가 있거나 클래스·레이아웃이 있는 HTML (보고서·제안서 등) | `<body>`에서 고친 부분만 바꾼다 |

- 두 방식 모두 고치지 않으면 파일이 한 글자도 바뀌지 않고, `<head>`(CSS·스크립트)는 건드리지 않습니다.
- 문서 모양 그대로: 문서의 CSS로 그린 화면에서 글자·표 칸을 고치고, 굵게·목록·링크·이미지·표 행/열을 바꿉니다.
  HTML 원문(Ctrl+2)과 미리보기(Ctrl+3)도 있습니다. 붙여넣기는 글자만 들어갑니다(문서 서식을 지키려고).
- 새로 넣는 이미지는 HTML 안(data: 주소)에 들어가 파일 하나로 완결됩니다. 옆 폴더의 이미지·CSS를 가리키는 문서는 보이기만 하고, 그 파일은 고치지 않습니다.
- 문서의 스크립트는 실행하지 않습니다. 그래서 스크립트로 그리는 문서(슬라이드 넘기기, 차트)는 대상이 아닙니다.
- `.html`은 설치할 때 wenote에 연결하지 않습니다 (브라우저로 여는 기본 동작을 바꾸지 않으려고). 열기 메뉴·끌어놓기·"연결 프로그램"으로 엽니다.
- 문서 모양 그대로 편집에서 표 행/열 바꾸기는 되돌리기(Ctrl+Z)로 돌아가지 않습니다. 병합한 칸이 있는 표는 행/열을 바꾸지 않습니다.

#### SVG 그림 편집

`.svg` 파일을 열면 왼쪽에 SVG 원문, 오른쪽에 그림이 나란히 보입니다. 원문을 고치면 그림이 바로 바뀝니다(보기: 원문과 그림 · SVG 원문 · 그림만, Ctrl+1~3).

- 저장은 원문 그대로입니다. 고치지 않은 곳은 한 글자도 바뀌지 않습니다(줄바꿈·BOM 포함).
- 그림은 `<img>`로 그립니다. SVG 속 스크립트는 실행하지 않고, 바깥 파일·인터넷 주소도 읽지 않습니다(옆 폴더 그림을 `<image href>`로 가리키는 SVG는 그 부분이 비어 보입니다).
- 원문에 잘못 쓴 곳이 있으면 그림 자리에 몇 번째 줄인지 알려 줍니다.
- 마크다운 편집기 본문에 `.svg` 파일을 끌어놓으면 지금처럼 그림으로 들어가고, 그 밖의 자리(탭 줄·HTML·SVG 화면 등)에 끌어놓으면 SVG 문서로 엽니다.
- `.svg`는 설치할 때 기본 연결을 바꾸지 않고 "연결 프로그램" 목록에만 올립니다(Windows: `desktop/build/installer.nsh`, Mac: rank Alternate).

```bash
npm run desktop            # 개발 실행 (화면 코드는 고치면 바로 반영, desktop/main을 고치면 다시 실행)
npm run desktop:start      # 빌드한 화면으로 실행
npm run desktop:dist:win   # Windows 설치 파일·포터블 실행 파일 → release/ (Windows에서)
npm run desktop:dist:mac   # Mac dmg → release/ (Mac에서)
npm run desktop:smoke      # 빌드한 화면으로 Electron 실행·저장·AI 연결·PDF 검사 (임시 사용자 폴더)
```

Windows는 두 가지를 만듭니다.

| 파일 | 쓰는 법 | 차이 |
| --- | --- | --- |
| `wenote-…-setup.exe` | 누르면 바로 설치 (관리자 권한 없이 사용자 폴더에) | 시작 메뉴·바탕화면 바로가기, `.md` 더블 클릭으로 열기, 설정 → 앱에서 제거 |
| `wenote-…-portable.exe` | 설치 없이 바로 실행 | 실행할 때마다 임시 폴더에 풀어서 켜므로 조금 늦게 뜬다. `.md` 연결·바로가기 없음 |

두 판 모두 설정·자동 보관본은 사용자 데이터 폴더(`%APPDATA%\wenote`)에 둡니다. Mac dmg는 설치 프로그램 없이 응용 프로그램 폴더로 끌어 놓아 씁니다.
배포판은 Developer ID로 서명하고 Apple 공증을 받아 처음 열 때 경고 없이 열립니다(아래 "Mac 서명·공증").

GitHub Actions의 `desktop` 워크플로(직접 실행 또는 `desktop-v*` 태그)는 Windows 설치 파일과 Mac dmg를 함께 만듭니다.

### 설치 파일 공개 배포 (위니버시티 스토어)

`desktop-v*` 태그를 올리면 빌드가 끝난 뒤 공개 저장소 [weniv/wenote-releases](https://github.com/weniv/wenote-releases)에
릴리스 `wenote-v<버전>`을 만들고 설치 파일을 올립니다. 위니버시티 스토어 wenote 상품 화면은 이 릴리스를 그대로 보여 주고,
사용자는 로그인 없이 GitHub에서 받습니다(상품 편집의 'GitHub 릴리스 저장소' `weniv/wenote-releases`, 태그 앞부분 `wenote-v`).
버전마다 S3에 파일을 따로 올릴 필요가 없습니다.

1. `package.json` 버전을 올리고 `CHANGELOG.md`에 `## <버전>` 판을 적습니다.
2. 스토어에 보일 짧은 노트를 `release-notes/<버전>.md`에 씁니다(없으면 CHANGELOG의 그 판을 씁니다).
3. `git tag desktop-v<버전>` → `git push origin desktop-v<버전>`

처음 한 번, 저장소 Secrets에 `WENOTE_RELEASES_TOKEN`을 넣어야 합니다: GitHub → Settings → Developer settings →
Fine-grained tokens에서 Resource owner `weniv`, 저장소 `weniv/wenote-releases`만, Permissions → Contents **Read and write**.
이미 올린 태그를 다시 올리려면 Actions → desktop → Run workflow에 태그(예: `desktop-v0.2.0`)를 넣어 실행합니다.
같은 버전 릴리스가 있으면 파일과 노트를 바꿔 올립니다.

### 배포 전에 정할 것

- **Mac 서명·공증**: 2026-10-17부터 저장소 Secrets의 Developer ID 인증서로 서명하고 Apple 공증을 받습니다. 인증서가 없는 빌드는 워크플로가 **ad-hoc 서명**(`-c.mac.identity=-`, Hardened Runtime 끔)으로 만듭니다.
  서명하지 않은 앱은 "손상되었기 때문에 열 수 없습니다"로 막히지만, ad-hoc 서명 앱은 "확인되지 않은 개발자"로 뜨고 사용자가 직접 열 수 있습니다.
  ad-hoc판 사용자 안내: dmg에서 wenote를 응용 프로그램 폴더로 끌어 놓고 엽니다. 막히면 알림을 닫고
  **시스템 설정 → 개인정보 보호 및 보안**의 아래쪽 "wenote이(가) 차단되었습니다" 옆 **그래도 열기**를 누른 뒤 한 번 더 엽니다(처음 한 번만).
  워크플로의 "서명 확인 (Mac)" 단계가 dmg 안 앱을 `codesign --verify --deep --strict`로 확인하고, 실패하면 릴리스에 올리지 않습니다.
  경고 없이 열리게 하려면 Apple Developer Program 인증서로 서명·공증해야 합니다. 저장소 Secrets에 `MAC_CERTIFICATE_P12_BASE64`, `MAC_CERTIFICATE_PASSWORD`,
  `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`를 넣으면 워크플로가 ad-hoc 대신 그 인증서로 서명·공증합니다.
- **Windows 서명**: 워크플로가 Azure Artifact Signing으로 설치 파일·포터블·앱 실행 파일에 **WENIV Corp.** 코드 서명(타임스탬프 포함)을 합니다
  (Secrets `AZURE_TENANT_ID`·`AZURE_CLIENT_ID`·`AZURE_CLIENT_SECRET`, "서명 확인 (Windows)" 단계가 확인). 인증 정보가 없는 로컬 빌드는 서명 없이 만들어지고,
  서명하지 않은 파일은 설치할 때 SmartScreen("Windows의 PC 보호") 경고가 뜹니다("추가 정보 → 실행"으로 넘어갈 수 있습니다).
- **아이콘**: `desktop/build/icon.png`(1024×1024)는 임시입니다. 디자인 아이콘으로 바꿉니다.
- **라이선스**: MIT입니다(`LICENSE`). 제3자 고지 원문도 설치 파일에 포함합니다.

## 웹판

Chrome·Edge에서 설치 없이 쓰는 판입니다. 데스크톱 앱의 화면(`desktop/renderer`)과 파일 처리 모듈(`desktop/main/*.cjs`)을
고치지 않고 그대로 쓰고, Electron이 하던 일만 `web/`이 브라우저에서 합니다. 자세한 구조와 배포는 [`web/README.md`](web/README.md).

```bash
npm run web          # 개발 서버 (http://localhost:5175)
npm run web:build    # dist-web/ 만들기
npm run web:smoke    # 세 브라우저(Chromium·Firefox·WebKit): 열기·한글 입력·저장이 고친 글자 말고 한 바이트도 같은지
npm run web:privacy  # 세 브라우저: 문서 글자·파일 이름이 어떤 요청에도 없는지 (npx playwright install chromium firefox webkit 먼저)
```

- 웹판: https://wenote.weniv.co.kr ([web/README.md](web/README.md))
- 문서는 서버로 보내지 않습니다. 사용자가 고른 폴더·파일에 브라우저가 바로 읽고 씁니다 (File System Access API, https 필요).
  보안 정책(CSP)으로 데이터를 보낼 수 있는 곳을 이 사이트와 접속 통계(페이지 주소만)로 묶었습니다 → [web/README.md](web/README.md#문서가-서버로-가지-않는다는-것).
- 데스크톱과 다른 점: PDF는 브라우저 인쇄 창(대상: PDF로 저장)으로, 새 탭·탭 닫기·탭 넘기기는 Alt+N·Alt+W·Alt+PageDown/PageUp.
  GitHub 저장소·AI 연결은 메뉴에 그대로 두고, 누르면 "PC 설치형에서만 제공"을 알립니다. 메뉴 막대 "다운로드"는 https://weniversity.co.kr/store/wenote/ 로 갑니다.

## 출발점

위니버시티 공통 편집기(2026-10-03 운영 배포본, 서비스 FE `src/features/editor`)를 2026-10-04에 옮겨 와 시작했습니다.
위니버시티는 자기 복사본을 따로 유지하며, wenote의 변경을 자동으로 따라가지 않습니다.
기본 본문 서식(`editor/styles/MDRenderer.scss` 등)도 그때의 위니버시티 공개 화면 서식입니다.

## 고도화 후보

- 터치 기기 지원 (블록 핸들은 지금 마우스 전용)
- 교재 모드 callout 아이콘(공개 화면의 그림), 상자 이름표 더 늘리기(지금은 callout·box·tip 등 9가지)
- rem 기준(1rem = 10px)에서 벗어나기
- IME 입력 중 Enter, 실제 끌어 옮기기 자동 검사
- 번들 크기 (미리보기 라이브러리·mermaid 지연 로딩)
- 원문 블록으로 남는 흔한 문법 줄이기: CRLF 원고의 여러 줄 문단·코드·인용 (데스크톱은 열 때 \n으로 바꾸므로 해당 없음), class·style이 든 HTML 그림, 홀로 선 `<br>`, HTML 주석
- 줄을 바꿔 쓴 인라인 코드(`` `가\n나` ``)가 든 문단, 빈 첫 줄로 시작하는 목록 항목("1) " 다음 줄에 코드), 굵게 안 코드에 `**`가 든 문장: marked와 CommonMark(공개 화면)가 다르게 읽어 지금은 원문 블록
- 데스크톱: 어두운 화면(지금은 밝은 화면 고정), 폴더(사이드바) 열기, 자동 업데이트, HTML 원문 보기의 찾기, HTML 문서 편집의 표 조작 되돌리기·제목 단계 바꾸기, 내보내기 코드 색 입히기

## 데이터는 어디로 가나

설치판은 문서를 위니브 서버로 보내지 않고, 사용 통계나 오류 보고도 보내지 않습니다. 인터넷을 쓰는 때는 다음뿐입니다.

- GitHub 저장소에 올리거나 내려받을 때 (직접 연결한 경우에만)
- 문서에 적힌 바깥 그림이나 자료를 불러올 때
- 링크를 눌러 브라우저로 열 때

Claude나 ChatGPT 같은 AI를 연결하면, AI가 읽은 내용은 그 AI 회사로 전달됩니다. 연결하지 않으면 가지 않습니다.

웹판은 방문 수를 세려고 페이지 주소만 위니브로 보냅니다. 문서 내용과 파일 이름은 보내지 않습니다.

## 라이선스

[MIT](LICENSE)입니다. 개인과 회사 모두 무료로 쓰고, 고치고, 나눠 줄 수 있습니다.

함께 들어간 라이브러리·글꼴·프로그램에는 각자의 라이선스가 적용됩니다: [THIRD-PARTY-NOTICES.txt](THIRD-PARTY-NOTICES.txt).
`wenote`·`WENIV` 이름과 로고는 MIT에 포함되지 않습니다. 고친 판을 나눠 줄 때는 다른 이름을 써 주세요.

제3자 라이브러리·글꼴에는 각자의 라이선스가 적용됩니다. `npm run desktop:build`는 설치된 의존성의 원문 고지를
`THIRD-PARTY-NOTICES.txt`에 모아 배포물에 포함합니다. 앱의 **도움말 → 사용 라이선스 / 제3자 라이선스 고지**에서도 확인할 수 있습니다.
