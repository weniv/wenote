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

// 키마다 받을 값의 모양. 파일이 손으로 고쳐졌거나 다른 판이 쓴 것이라 모양이 틀리면 그 키만 기본값으로 돌린다.
// string[]은 글자만 남기고, object는 배열이 아닌 객체, 뒤에 ?가 붙으면 null도 받는다.
const KINDS = {
  recentFiles: "string[]",
  windowBounds: "object?",
  bookMode: "boolean",
  pageView: "boolean",
  memoMode: "boolean",
  zoomLevel: "number?",
  autoSave: "boolean",
  pageSetup: "object?",
  documentPages: "object",
  docStyle: "object?",
  documentStyles: "object",
  openFiles: "string[]",
  aiFolders: "string[]",
  userName: "string",
  sidebarOpen: "boolean",
  sidebarWidth: "number",
  workspace: "string?",
  recentWorkspaces: "string[]",
  guideShown: "boolean",
  guideVersion: "string",
};
const isPlainObject = (value) => !!value && typeof value === "object" && !Array.isArray(value);
const fresh = (value) => (Array.isArray(value) ? [] : isPlainObject(value) ? { ...value } : value);
const sanitize = (raw) => {
  const data = { ...raw };
  for (const [key, kind] of Object.entries(KINDS)) {
    const value = data[key];
    const nullable = kind.endsWith("?");
    const base = nullable ? kind.slice(0, -1) : kind;
    if (value === null && nullable) continue;
    if (base === "string[]") {
      if (Array.isArray(value)) data[key] = value.filter((item) => typeof item === "string");
      else data[key] = fresh(DEFAULTS[key]);
    } else if (base === "object") {
      if (!isPlainObject(value)) data[key] = fresh(DEFAULTS[key]);
    } else if (typeof value !== base || (base === "number" && !Number.isFinite(value))) data[key] = fresh(DEFAULTS[key]);
  }
  return data;
};

/** 설정 파일을 읽는다. 없거나 깨졌으면 null */
const readSettingsFile = (file) => {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
};

const createSettings = (dir) => {
  const file = path.join(dir, "settings.json");
  const backup = `${file}.bak`;
  let data = { ...DEFAULTS };
  const loaded = readSettingsFile(file);
  if (loaded) data = { ...DEFAULTS, ...sanitize(loaded) };
  else {
    // 쓰다 꺼져 파일이 깨졌으면 깨진 것은 .bad로 비켜 두고(다음 저장이 덮어쓰지 않게) 직전 백업에서 되살린다
    if (fs.existsSync(file)) {
      try {
        fs.renameSync(file, `${file}.bad`);
      } catch {
        // 비키지 못해도 아래에서 백업이나 기본값으로 시작한다
      }
    }
    const saved = readSettingsFile(backup);
    if (saved) data = { ...DEFAULTS, ...sanitize(saved) };
  }

  // 임시 파일에 다 쓰고 바꿔 넣는다 (쓰는 도중 꺼져도 settings.json이 반쯤 쓰이지 않는다). 바꾸기 앞서 지금 파일을 .bak로 남긴다.
  const persist = () => {
    try {
      fs.mkdirSync(dir, { recursive: true });
      // 웹판의 파일 대용(localStorage)에는 임시 파일·fsync가 없다: 한 번에 쓰는 것이 곧 원자적이다
      if (typeof fs.openSync !== "function" || typeof fs.renameSync !== "function") {
        fs.writeFileSync(file, JSON.stringify(data, null, 2));
        return;
      }
      const temp = `${file}.${process.pid}.${Date.now().toString(36)}.tmp`;
      const handle = fs.openSync(temp, "w");
      try {
        fs.writeFileSync(handle, JSON.stringify(data, null, 2));
        fs.fsyncSync(handle);
      } finally {
        fs.closeSync(handle);
      }
      if (readSettingsFile(file)) fs.copyFileSync(file, backup);
      try {
        fs.renameSync(temp, file);
      } catch {
        // 바꿔 넣지 못하면(다른 인스턴스와 겹침 등) 예전처럼 바로 쓴다
        fs.writeFileSync(file, JSON.stringify(data, null, 2));
        try { fs.unlinkSync(temp); } catch { /* 이미 없음 */ }
      }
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
