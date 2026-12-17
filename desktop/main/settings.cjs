// 앱 설정(최근 파일, 창 크기, 보기 설정)을 사용자 데이터 폴더의 settings.json에 둔다.
const fs = require("node:fs");
const path = require("node:path");

const MAX_RECENT = 10;
const MAX_RECENT_WORKSPACES = 6;
// 마크다운 문서별 편집 용지는 최근에 고친 것부터 이만큼만 기억한다
const MAX_DOCUMENT_PAGES = 300;
const DEFAULTS = {
  recentFiles: [],
  windowBounds: null,
  bookMode: false,
  // 쪽 윤곽 (한글처럼 용지 모양으로 보기)
  pageView: true,
  // 메모장 모드 (보기 → 메모장 모드): 쪽 윤곽(회색 바탕)과 서식 도구 없이 글만 본다. 탭 줄은 그대로 둔다.
  memoMode: false,
  // 문서 화면 확대 단계 (Chromium 단계: 1단계 = 1.2배). null이면 화면 크기에 맞춘 기본 단계 (main.cjs defaultZoomLevel)
  zoomLevel: null,
  // 자동 저장: 파일로 저장한 문서를 치기를 멈추면 저장한다 (파일 → 자동 저장)
  autoSave: false,
  // 새 문서의 편집 용지. null이면 화면의 기본값(A4 세로)
  pageSetup: null,
  // 마크다운 파일 경로 → 편집 용지
  documentPages: {},
  // 새 문서의 문서 서식(제목·본문 글꼴 등). null이면 원래 서식
  docStyle: null,
  // 마크다운 파일 경로 → 문서 서식
  documentStyles: {},
  // 마지막 창에 열려 있던 파일 (다음에 켤 때 탭으로 다시 연다)
  openFiles: [],
  // Claude Desktop(MCP)이 읽고 고칠 수 있는 노트 폴더 (mcp/notes.cjs가 이 파일에서 바로 읽는다)
  aiFolders: [],
  // 메모를 쓴 사람으로 보이는 이름 (한글의 사용자 정보). 빈 값이면 컴퓨터 사용자 이름을 쓴다
  userName: "",
  // 창 왼쪽 사이드바(작업 폴더의 문서 목록). 처음에는 열어 둔다 (닫으면 닫힌 채로 기억한다)
  sidebarOpen: true,
  sidebarWidth: 260,
  // 작업 폴더 (사이드바에 보이는 폴더, 새 창도 이 폴더로 연다)와 최근에 연 작업 폴더
  workspace: null,
  recentWorkspaces: [],
  // 처음 켰을 때 예제 문서를 열었는지, 풀어 둔 예제의 판 (main.cjs prepareGuide)
  guideShown: false,
  guideVersion: "",
};

const createSettings = (dir) => {
  const file = path.join(dir, "settings.json");
  let data = { ...DEFAULTS };
  try {
    data = { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file, "utf8")) };
  } catch {
    // 처음 실행했거나 파일이 깨졌으면 기본값으로 시작한다
  }

  const persist = () => {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(file, JSON.stringify(data, null, 2));
    } catch (error) {
      console.error("[wenote] 설정을 저장하지 못했어요.", error);
    }
  };

  return {
    get: (key) => data[key],
    set: (key, value) => {
      data[key] = value;
      persist();
    },
    addRecent: (filePath) => {
      const same = (item) => (process.platform === "darwin" ? item === filePath : item.toLowerCase() === filePath.toLowerCase());
      data.recentFiles = [filePath, ...data.recentFiles.filter((item) => !same(item))].slice(0, MAX_RECENT);
      persist();
    },
    /** 작업 폴더를 연다: 다음에 켤 때도 이 폴더, 최근 작업 폴더의 맨 앞 */
    setWorkspace: (dir) => {
      const same = (item) => (process.platform === "darwin" ? item === dir : item.toLowerCase() === dir.toLowerCase());
      data.workspace = dir || null;
      if (dir) data.recentWorkspaces = [dir, ...(data.recentWorkspaces || []).filter((item) => !same(item))].slice(0, MAX_RECENT_WORKSPACES);
      persist();
    },
    removeRecentWorkspace: (dir) => {
      data.recentWorkspaces = (data.recentWorkspaces || []).filter((item) => item !== dir);
      persist();
    },
    removeRecent: (filePath) => {
      data.recentFiles = data.recentFiles.filter((item) => item !== filePath);
      persist();
    },
    /** 마크다운 문서의 편집 용지 (없으면 null) */
    documentPage: (filePath) => (filePath && data.documentPages[filePath]) || null,
    setDocumentPage: (filePath, setup) => {
      const rest = Object.entries(data.documentPages).filter(([key]) => key !== filePath);
      data.documentPages = Object.fromEntries([[filePath, setup], ...rest].slice(0, MAX_DOCUMENT_PAGES));
      persist();
    },
    /** 마크다운 문서의 문서 서식 (없으면 null) */
    documentStyle: (filePath) => (filePath && data.documentStyles?.[filePath]) || null,
    setDocumentStyle: (filePath, style) => {
      const rest = Object.entries(data.documentStyles || {}).filter(([key]) => key !== filePath);
      data.documentStyles = Object.fromEntries([[filePath, style], ...rest].slice(0, MAX_DOCUMENT_PAGES));
      persist();
    },
    clearRecent: () => {
      data.recentFiles = [];
      persist();
    },
  };
};

module.exports = { createSettings };
