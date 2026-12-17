import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import MarkdownPreview from "@uiw/react-markdown-preview";
import remarkFrontmatter from "remark-frontmatter";
import { clearLocalDraft } from "../../editor/lib/localDrafts";
import { rehypeTableWidths } from "../../editor/lib/tableWidths";
import { rehypeImageCaptions } from "../../editor/lib/imageSize";
import { rehypeCodeLanguageAliases } from "../../editor/lib/codeHighlight";
import { remarkFrontmatterProperties } from "../../editor/lib/frontmatter";
import { isNetworkUrl, rehypeSafePreview } from "./html/safePreview";
import { rehypeChartBlocks } from "./html/chartBlocks";
import { FONT_CSS } from "./bundledFonts";
import { basenameOf, setDocumentPath, toAssetUrl, toLinkUrl } from "./assetPaths";
import { htmlToBlocks } from "./html/htmlBlocks";
import MarkdownView from "./MarkdownView";
import HtmlPageView from "./HtmlPageView";
import SvgView from "./SvgView";
import { DEFAULT_PAGE_SETUP, describePageSetup, normalizePageSetup, pageGeometry, parsePageCss } from "./page/pageSetup";
import PageSetupDialog from "./page/PageSetupDialog";
import DocStyleDialog from "./style/DocStyleDialog";
import { describeDocStyle, docStyleToCss, hasDocStyle, normalizeDocStyle } from "./style/docStyle";
import ShortcutsDialog from "./ShortcutsDialog";
import SubpageDialog from "./SubpageDialog";
import DeleteDialog from "./DeleteDialog";
import QuickOpenDialog from "./QuickOpenDialog";
import { noteHref } from "./noteLinks";
import UserNameDialog from "./UserNameDialog";
import OutlinePanel from "./OutlinePanel";
import ViewDock from "./ViewDock";
import RenameDialog from "./RenameDialog";
import { GitHubResultDialog, GitHubSetupDialog } from "./GitHubDialog";
import { notify } from "./toast";
import Toasts from "./Toasts";

const api = window.wenote;
const DOCUMENT_EXTENSIONS = /\.(md|markdown|mdown|mkd|txt|html?|svg)$/i;
// SVG는 그림이기도 하다. 편집기 본문에 떨어뜨리면 그림으로 넣고(편집기가 받는다), 그 밖에 떨어뜨리면 문서로 연다
const SVG_FILE = /\.svg$/i;

// 파일 종류와 편집 방식마다 자동 보관 키를 나눈다 (같은 파일이라도 보관한 내용의 모양이 다르다)
const DRAFT_PREFIX = { markdown: "desktop-file", "html-blocks": "desktop-html-blocks", "html-page": "desktop-html", svg: "desktop-svg" };
// 새 문서는 창마다 정한 이름(untitledId)으로 보관한다. 앱이 꺼진 뒤 다시 켜면 메인 프로세스가 남은 보관본마다 창을 연다.
const draftKeyOf = (doc) =>
  doc.filePath ? `${DRAFT_PREFIX[doc.format]}:${doc.filePath}` : `desktop-untitled-${doc.untitledId ?? doc.windowId}`;

const OUTLINE_KEY = "wenote.outline";
const MEMO_BUTTON_KEY = "wenote.memoButton";
// 자동 저장: 치기를 이만큼 멈추면 저장한다
const AUTO_SAVE_DELAY_MS = 1500;

const FORMAT_LABEL = { "html-blocks": "HTML · 블록 편집", "html-page": "HTML · 문서 모양 그대로", svg: "SVG 그림" };

// 앱에 든 글꼴. PDF를 만들 때와 HTML 문서 편집 화면(iframe)에 넣어, 인터넷이 없어도 편집 화면과 같은 글꼴(본문 Pretendard, 코드 Source Code Pro)로 그린다.

// 미리보기: 문서 옆 이미지와 다른 문서 링크를 문서 폴더 기준으로 바꾼다. 위험한 주소(javascript: 등)는 지운다.
const SAFE_URL = /^(https?:|mailto:|tel:|file:|wenote-asset:|data:image\/|#|[^:]*$)/i;
const previewUrl = (url, key) => {
  if (isNetworkUrl(url)) return "";
  const next = key === "src" ? toAssetUrl(url) : toLinkUrl(url);
  return SAFE_URL.test(next) && !isNetworkUrl(next) ? next : "";
};

// 원고의 HTML에서 앱 밖으로 나가는 것을 걷어 내고, 표 칸 너비 메모를 편집 화면처럼 적용한다
// 코드 블록 언어 줄임말(node, golang 등)은 편집 화면처럼 칠하도록 Prism이 아는 이름으로 바꾼다
// 제목 있는 홀로 선 그림은 편집 화면처럼 캡션(figure)으로
const PREVIEW_REHYPE_PLUGINS = [rehypeChartBlocks, rehypeSafePreview, rehypeTableWidths, rehypeImageCaptions, rehypeCodeLanguageAliases];
// 문서 머리 정보(frontmatter)는 구분선·큰 제목이 아니라 편집 화면과 같은 속성 목록으로 그린다
const PREVIEW_REMARK_PLUGINS = [[remarkFrontmatter, ["yaml"]], remarkFrontmatterProperties];

/**
 * 파일 내용을 보고 편집 방식을 정한다: 마크다운, 단순한 HTML(블록 편집), 그 밖의 HTML(문서 모양 그대로).
 * 편집 용지는 HTML이면 문서의 @page, 아니면 앱이 기억한 것(파일별 → 새 문서 기본값)을 쓴다.
 */
const prepareDocument = ({ filePath, name, content, windowId, untitledId, kind, pageSetup, docStyle }) => {
  const documentPage = kind === "html" ? parsePageCss(content) : null;
  const base = {
    filePath: filePath || null,
    name: name || null,
    windowId,
    untitledId,
    kind: kind || "markdown",
    content,
    pageSetup: normalizePageSetup(documentPage || pageSetup || DEFAULT_PAGE_SETUP),
    // 문서 서식은 마크다운 문서만 (HTML 문서는 문서의 CSS를 따른다)
    docStyle: (kind || "markdown") === "markdown" ? normalizeDocStyle(docStyle) : null,
  };
  if (base.kind === "svg") return { ...base, format: "svg" };
  if (base.kind !== "html") return { ...base, format: "markdown" };
  try {
    const blocks = htmlToBlocks(content);
    if (blocks.mode === "blocks") return { ...base, format: "html-blocks", markdown: blocks.markdown, layout: blocks.layout };
  } catch (error) {
    console.error("[wenote] HTML을 블록으로 나누지 못했어요.", error);
  }
  return { ...base, format: "html-page" };
};

/**
 * 메뉴의 실행 취소·다시 실행 (Mac은 Cmd+Z가 메뉴로 먼저 온다).
 * 글 입력란(원문 보기·검색창 등)과 HTML 문서 화면(iframe)은 브라우저 이력을, 블록 편집기는 편집기 이력을 쓴다.
 * @param {"undo"|"redo"} action
 */
const runHistory = (action, view) => {
  const active = document.activeElement;
  // 찾기 막대 안이면 막대가 문서를 되돌린다 (바꾸기 되돌리기, FindBar onHistory)
  if (active?.closest?.("[role=search]")) {
    active.dispatchEvent(
      new KeyboardEvent("keydown", { key: action === "undo" ? "z" : "y", ctrlKey: true, bubbles: true, cancelable: true })
    );
    return;
  }
  if (active?.tagName === "IFRAME") {
    active.contentDocument?.execCommand(action);
    return;
  }
  if (active?.tagName === "TEXTAREA" || active?.tagName === "INPUT") {
    document.execCommand(action);
    return;
  }
  if (!view?.history?.(action)) document.execCommand(action);
};

/**
 * 화면을 바꾸는 일(update)을 부드럽게: 바뀌기 전과 뒤를 찍어 그 사이를 움직여 보인다 (View Transitions).
 * 메모장 모드로 크게·작게 할 때 본문이 용지 ↔ 화면 가득으로 커지고 줄며, 책갈피가 제자리로 움직인다 (desktop.css).
 * 이 기능이 없는 브라우저, 움직임 줄이기를 켠 컴퓨터, 보이지 않는 탭은 바로 바꾼다.
 * update는 화면을 바로 바꿔야 한다 (React 상태는 flushSync로).
 */
const withViewTransition = (update) => {
  const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  if (!document.startViewTransition || reduced || document.visibilityState !== "visible") {
    update();
    return;
  }
  const transition = document.startViewTransition(update);
  // 찍지 못하면(같은 이름이 둘 등) 움직임 없이 바뀐다. 그 실패를 알림으로 남기지 않는다
  transition.ready.catch(() => {});
};

/**
 * 이 컴퓨터에 기억하는 보이기·숨기기 (처음에는 보인다. 숨기면 숨긴 채로 기억한다).
 * 보기 메뉴는 지금 탭에만 알리므로, 다른 탭은 저장소가 바뀐 것(storage 이벤트)을 보고 따라온다.
 * @returns {[boolean, () => void]}
 */
const useStoredToggle = (key) => {
  const [shown, setShown] = useState(() => {
    try {
      return window.localStorage.getItem(key) !== "0";
    } catch {
      return true;
    }
  });
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === key) setShown(event.newValue !== "0");
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [key]);
  const toggle = useCallback(() => {
    setShown((value) => {
      try {
        window.localStorage.setItem(key, value ? "0" : "1");
      } catch {
        // 저장하지 못해도 이번 창에서는 바꾼다
      }
      return !value;
    });
  }, [key]);
  return [shown, toggle];
};

const App = () => {
  const [doc, setDoc] = useState(null);
  const [dirty, setDirty] = useState(false);
  // 글자 수: { chars: 공백 포함, noSpace: 공백 제외 (HTML 문서는 모른다) }. 고른 글자 수는 고른 동안만.
  const [chars, setChars] = useState({ chars: 0, noSpace: null });
  const [selectedChars, setSelectedChars] = useState(null);
  const [bookMode, setBookMode] = useState(false);
  const [pageView, setPageView] = useState(true);
  // 메모장 모드 (보기 메뉴, 본문 옆 단추): 쪽 윤곽(회색 바탕) 없이 보고, 서식 도구는 desktop.css가 접는다.
  // 노트를 오가는 탭 줄은 그대로 둔다. 쪽 윤곽 설정은 건드리지 않아 메모장 모드를 끄면 원래대로 돌아온다.
  const [memoMode, setMemoMode] = useState(false);
  useEffect(() => {
    document.documentElement.classList.toggle("is-memo-mode", memoMode);
  }, [memoMode]);
  // 자동 저장 (파일 → 자동 저장). 다른 프로그램이 고친 파일이면 이 문서에서는 멈춘다(autoSavePaused).
  const [autoSave, setAutoSave] = useState(false);
  const [autoSavePaused, setAutoSavePaused] = useState(false);
  // 마지막으로 키를 누른 때 (자동 저장이 치는 도중에 끼어들지 않게)
  const lastKeyRef = useRef(0);
  useEffect(() => {
    const onKey = () => {
      lastKeyRef.current = Date.now();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, []);
  const [pageSetup, setPageSetup] = useState(DEFAULT_PAGE_SETUP);
  const [pages, setPages] = useState(1);
  const [pageDialog, setPageDialog] = useState(false);
  const [docStyle, setDocStyle] = useState(null);
  const [styleDialog, setStyleDialog] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  // 메모를 쓴 사람 (파일 → 사용자 이름…)
  const [userName, setUserName] = useState("");
  const [userNameDialog, setUserNameDialog] = useState(false);
  // 하위 문서 이름을 묻는 중: { resolve(title|null) }
  const [subpageAsk, setSubpageAsk] = useState(null);
  // 목차와 메모장 모드 단추(본문 옆)는 이 컴퓨터에 보이고 숨긴 상태를 기억한다 (보기 메뉴)
  const [outlineOpen, toggleOutline] = useStoredToggle(OUTLINE_KEY);
  const [memoButtonShown, toggleMemoButton] = useStoredToggle(MEMO_BUTTON_KEY);
  // 사이드바(창 왼쪽 문서 목록)에서 이름을 바꾸는 중: { path, name, scopeRoot }
  const [renameAsk, setRenameAsk] = useState(null);
  // 사이드바에서 새 문서 이름을 묻는 중: { dir, name }
  const [newDocumentAsk, setNewDocumentAsk] = useState(null);
  // 사이드바에서 새 폴더 이름을 묻는 중: { dir, name } / 지울지 묻는 중: { path, name, scopeRoot }
  const [newFolderAsk, setNewFolderAsk] = useState(null);
  const [deleteAsk, setDeleteAsk] = useState(null);
  // 빠르게 열기(Ctrl+Shift+P) · 노트 링크 고르기(슬래시 '페이지 링크', [[): { mode: "open" } | { mode: "link", insertLink }
  const [quickOpen, setQuickOpen] = useState(null);
  // 사이드바는 창(main.cjs)이 띄운다: { visible }. 상태 줄의 "폴더" 단추가 따라간다.
  const [sidebar, setSidebar] = useState({ visible: false });
  // 본문이 바뀔 때마다 목차를 다시 읽는다
  const [contentTick, setContentTick] = useState(0);
  const getOutline = useCallback(() => viewRef.current?.getOutline?.() || [], []);
  const handleStats = useCallback((count) => {
    setChars(typeof count === "number" ? { chars: count, noSpace: null } : count);
    setContentTick((tick) => tick + 1);
  }, []);
  const viewRef = useRef(null);
  const docRef = useRef(null);
  const savingRef = useRef(null);
  const discardRef = useRef(false);
  const noticeRef = useRef(null);
  const pendingFindRef = useRef(null);

  const openDocument = useCallback((next) => {
    // 편집기가 이미지 주소를 그리기 전에 문서 폴더부터 정한다
    setDocumentPath(next.filePath);
    const prepared = prepareDocument({
      ...next,
      windowId: next.windowId ?? docRef.current?.windowId,
      untitledId: next.untitledId ?? docRef.current?.untitledId,
    });
    docRef.current = { ...prepared, loadKey: (docRef.current?.loadKey || 0) + 1 };
    setDoc(docRef.current);
    setPageSetup(prepared.pageSetup);
    setDocStyle(prepared.docStyle);
    setDirty(false);
    setSelectedChars(null);
    // 열 때 알림이 있던 문서(예전 인코딩·읽지 못한 글자)는 저장하면 글자가 바뀌므로 자동 저장하지 않는다. Ctrl+S로 저장하면 다시 한다.
    // (textFile.cjs decodeBytes의 알림. 바깥에서 고쳐 다시 불러왔다는 알림은 해당하지 않는다)
    setAutoSavePaused(/인코딩|읽지 못한 글자/.test(next.notice || ""));
    // 알림 자리(Toasts)는 문서를 그린 뒤에 생기므로 그때 띄운다
    noticeRef.current = next.notice || null;
    // 폴더에서 찾기의 결과로 열었으면 본문을 그린 뒤 그 말을 찾는다
    pendingFindRef.current = next.find ? { text: next.find, at: Date.now() } : null;
  }, []);

  useEffect(() => {
    if (!doc || !noticeRef.current) return;
    notify(noticeRef.current, "warning");
    noticeRef.current = null;
  }, [doc]);

  // 찾을 말을 받아 연 문서: 본문을 처음 그린 뒤(글자 수가 들어온 뒤) 찾기 막대를 연다. 너무 늦으면 그만둔다.
  useEffect(() => {
    const pending = pendingFindRef.current;
    if (!pending || !contentTick) return undefined;
    pendingFindRef.current = null;
    if (Date.now() - pending.at > 10000) return undefined;
    const timer = setTimeout(() => viewRef.current?.openFind?.(false, pending.text), 50);
    return () => clearTimeout(timer);
  }, [contentTick]);

  useEffect(() => {
    if (!api) return;
    api.getInitialDocument().then((initial) => {
      if (!initial) return;
      setBookMode(!!initial.bookMode);
      setPageView(initial.pageView !== false);
      setMemoMode(initial.memoMode === true);
      setAutoSave(initial.autoSave === true);
      setUserName(initial.userName || "");
      if (initial.sidebar) setSidebar(initial.sidebar);
      openDocument(initial);
    });
  }, [openDocument]);

  useEffect(() => {
    if (doc) api.setDirty(dirty);
  }, [doc, dirty]);

  /** 저장. 성공하면 true. 저장 창에서 취소하거나 실패하면 false. */
  const save = useCallback((saveAs = false, { auto = false } = {}) => {
    if (savingRef.current) return savingRef.current;
    const run = async () => {
      const view = viewRef.current;
      if (!view) return false;
      // 입력을 모으는 중인 마지막 글자까지 반영한다
      const { content, snapshot } = view.prepareSave();
      const result = await api.save(content, saveAs, { auto });
      if (result?.conflict) {
        setAutoSavePaused(true);
        notify(
          result.conflict === "missing"
            ? "파일이 옮겨졌거나 지워져서 자동 저장을 멈췄어요. Ctrl+S로 저장하면 이 자리에 다시 만들어요."
            : "다른 프로그램이 이 파일을 고쳐서 자동 저장을 멈췄어요. Ctrl+S로 저장하면 덮어쓸지 물어요.",
          "warning"
        );
        return false;
      }
      if (!result) return false;
      if (result.error) {
        // 자동 저장이 실패하면(쓸 권한이 없는 폴더 등) 칠 때마다 알리지 않게 이 문서에서는 멈춘다
        if (auto) setAutoSavePaused(true);
        notify(auto ? `${result.error} 자동 저장을 멈췄어요.` : result.error, "error");
        return false;
      }
      const previous = docRef.current;
      if (result.filePath !== previous.filePath) {
        clearLocalDraft(draftKeyOf(previous));
        setDocumentPath(result.filePath);
      }
      if (result.copiedImages) notify(`문서에 든 그림 ${result.copiedImages}개를 새 폴더로 함께 복사했어요.`, "success");
      // 웹판의 내려받기 저장(파일 자리가 없음)은 문서 이름을 그대로 둔다
      docRef.current = { ...previous, filePath: result.filePath, name: result.filePath ? null : previous.name };
      setDoc(docRef.current);
      view.markSaved(snapshot, content);
      // Ctrl+S로 저장했으면(덮어쓸지 묻고 저장한 경우 등) 멈췄던 자동 저장을 다시 한다
      if (!auto) setAutoSavePaused(false);
      return true;
    };
    savingRef.current = run().finally(() => {
      savingRef.current = null;
    });
    return savingRef.current;
  }, []);

  // 자동 저장: 파일로 저장한 문서를 고치고 잠깐 더 치지 않으면 저장한다 (글자 수를 센 뒤 = 입력을 반영한 뒤부터 잰다).
  // 저장하지 않은 보관본을 불러올지 묻는 중에는 저장하지 않는다.
  useEffect(() => {
    if (!autoSave || !dirty || !doc?.filePath || autoSavePaused) return undefined;
    let timer = 0;
    const attempt = () => {
      if (viewRef.current?.hasRecovery?.()) return;
      // 아직 치는 중이면(입력을 모으는 동안에는 본문이 늦게 바뀐다) 조금 더 기다린다
      const sinceKey = Date.now() - lastKeyRef.current;
      if (sinceKey < AUTO_SAVE_DELAY_MS) {
        timer = setTimeout(attempt, AUTO_SAVE_DELAY_MS - sinceKey);
        return;
      }
      save(false, { auto: true });
    };
    timer = setTimeout(attempt, AUTO_SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [autoSave, autoSavePaused, dirty, contentTick, doc?.filePath, save]);

  const pageSetupRef = useRef(pageSetup);
  pageSetupRef.current = pageSetup;

  /** 편집 용지(F7)를 바꾼다. 마크다운은 앱이 기억하고, HTML은 문서에 @page로 적는다(저장해야 남는다). */
  const applyPageSetup = useCallback((setup, { asDefault }) => {
    setPageDialog(false);
    setPageSetup(setup);
    api.setPageSetup(setup, asDefault);
    if (docRef.current?.kind === "html") viewRef.current?.applyPageSetup(setup);
  }, []);

  /** 문서 서식(F6)을 바꾼다. 원문은 그대로 두고 앱이 이 파일에 기억한다. */
  const applyDocStyle = useCallback((style, { asDefault }) => {
    setStyleDialog(false);
    setDocStyle(style);
    api.setDocStyle(style, asDefault);
  }, []);

  const openStyleDialog = useCallback(() => {
    if (docRef.current?.format !== "markdown") {
      notify("문서 서식은 마크다운 문서에서 쓸 수 있어요. HTML 문서는 문서의 서식(CSS)을 따라요.");
      return;
    }
    setStyleDialog(true);
  }, []);

  // 메모가 있는 문서를 내보낼 때: 메모를 함께 넣을지 먼저 묻는다 { format, count }
  const [memoExport, setMemoExport] = useState(null);

  const runExport = useCallback(async (format, includeMemos = false) => {
    const view = viewRef.current;
    if (!view) return;
    let html;
    try {
      html = await view.exportHtml({ includeMemos });
    } catch (error) {
      notify(`내보낼 HTML을 만들지 못했어요. ${error.message}`, "error");
      return;
    }
    if (format === "print") {
      const result = await api.printDocument(html, FONT_CSS, pageGeometry(pageSetupRef.current));
      if (result?.error) notify(result.error, "error");
      return;
    }
    const result = await api.exportDocument(
      format,
      html,
      format === "pdf" ? FONT_CSS : undefined,
      format === "pdf" ? pageGeometry(pageSetupRef.current) : undefined
    );
    if (!result) return;
    if (result.error) notify(result.error, "error");
    else notify(`${basenameOf(result.filePath)}(으)로 내보냈어요.`, "success");
  }, []);

  const exportDocument = useCallback(
    (format) => {
      const count = viewRef.current?.getMemos?.().length || 0;
      if (count) setMemoExport({ format, count });
      else runExport(format);
    },
    [runExport]
  );

  // 마크다운 문서의 이미지는 문서 옆 images/ 폴더에 저장한다. 새 문서는 저장할 곳이 없으므로 먼저 저장한다.
  const uploadImage = useCallback(
    async (file, { index } = {}) => {
      if (!docRef.current.filePath) {
        if (index > 0) return null;
        notify("이미지를 넣으려면 먼저 문서를 저장해 주세요. 이미지는 문서 옆 images 폴더에 저장돼요.");
        if (!(await save(false))) return null;
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const result = await api.saveImage({ name: file.name, type: file.type, bytes });
      if (result.error) throw Object.assign(new Error(result.error), { detail: result.error });
      return result.src;
    },
    [save]
  );

  // 편집 화면의 링크 열기: 문서 링크 블록(하위 문서 등)은 눌러서, 다른 링크는 Ctrl+눌러서. 상대 경로는 문서 폴더 기준이다.
  // 편집기에서 링크 열기 (Ctrl+클릭, 문서 링크 블록). #으로 시작하면 이 문서 안의 제목으로 간다.
  const openEditorLink = useCallback((href) => {
    const value = String(href || "").trim();
    if (value.startsWith("#")) {
      if (!viewRef.current?.goToAnchor?.(value)) notify(`이 문서에서 '${value.slice(1)}' 제목을 찾지 못했어요.`);
      return;
    }
    api.openLink(toLinkUrl(href));
  }, []);

  // 데스크톱 오른쪽 클릭 메뉴(main/contextMenu.cjs)가 누른 자리에 무엇이 있는지 묻는 통로. 링크 열기는 그때 주소로 한다.
  // (웹판은 브라우저의 기본 메뉴를 그대로 쓴다)
  const contextLinkRef = useRef(null);
  useEffect(() => {
    window.wenoteContextMenu = {
      at: (x, y) => {
        const info = viewRef.current?.contextAt?.(x, y) ?? null;
        contextLinkRef.current = info?.link || null;
        return info;
      },
    };
    return () => {
      delete window.wenoteContextMenu;
    };
  }, []);

  // 슬래시 메뉴 "하위 문서": 이름을 묻고, 이 문서 옆 "문서 이름" 폴더에 새 문서를 만들고, 링크를 넣고 저장한 뒤 새 탭으로 연다
  const createSubpage = useCallback(
    async ({ insertLink }) => {
      if (!docRef.current.filePath) {
        notify("하위 문서를 만들려면 먼저 이 문서를 저장해 주세요. 하위 문서는 이 문서 옆 폴더에 만들어요.");
        if (!(await save(false))) return;
      }
      const title = await new Promise((resolve) => setSubpageAsk({ resolve }));
      setSubpageAsk(null);
      if (title === null) return;
      const result = await api.createSubpage(title);
      if (!result) return;
      if (result.error) {
        notify(result.error, "error");
        return;
      }
      insertLink({ href: result.href, title: result.title });
      // 위 문서에 링크가 남아야 하위 문서를 다시 찾을 수 있으므로 바로 저장한다
      await save(false);
      api.openPaths([result.filePath]);
    },
    [save]
  );

  // 슬래시 '페이지 링크'·[[ : 작업 폴더의 노트를 골라 이 문서에서 가는 상대 경로로 링크한다
  const linkNote = useCallback(({ insertLink, onCancel }) => {
    if (!docRef.current?.filePath) {
      notify("다른 노트로 링크하려면 먼저 이 문서를 저장해 주세요. 링크는 이 문서 자리에서 가는 경로로 적어요.");
      onCancel?.();
      return;
    }
    setQuickOpen({ mode: "link", insertLink, onCancel });
  }, []);
  const pickQuickOpen = useCallback(
    (file) => {
      const ask = quickOpen;
      setQuickOpen(null);
      if (!ask) return;
      if (ask.mode === "open") {
        api.openPaths([file.path]);
        return;
      }
      const href = noteHref(docRef.current?.filePath, file.path, api.platform === "win32" || api.platform === "darwin");
      if (!href) {
        notify("이 문서와 다른 드라이브에 있는 노트는 링크할 수 없어요.", "warning");
        ask.onCancel?.();
        return;
      }
      const name = file.rel.slice(file.rel.lastIndexOf("/") + 1);
      ask.insertLink({ href, title: name.replace(/\.[^.]+$/, "") });
    },
    [quickOpen]
  );

  // GitHub 저장소 (파일 → GitHub 저장소). 연결한 폴더의 문서를 보고 있으면 사이드바에도 올리기·내려받기 단추가 보인다.
  // 연결 창: github:info의 결과 { link, folder, hasToken }
  const [githubSetup, setGithubSetup] = useState(null);
  // 양쪽에서 고친 문서 등 알릴 것이 있는 결과
  const [githubResult, setGithubResult] = useState(null);
  const githubBusyRef = useRef(false);

  const openGitHubSetup = useCallback(async () => {
    setGithubSetup(await api.github.info(docRef.current?.filePath || null));
  }, []);

  const runGitHub = useCallback(
    async (direction) => {
      if (githubBusyRef.current) return;
      if (!docRef.current?.filePath) {
        notify("GitHub와 주고받으려면 먼저 이 문서를 저장해 주세요. 문서가 든 폴더를 저장소와 이어요.");
        return;
      }
      // 잇지 않은 폴더면 바로 연결 창을 연다
      const info = await api.github.info(docRef.current.filePath);
      if (!info?.link) {
        setGithubSetup(info);
        return;
      }
      // 이 문서를 고쳤으면 먼저 저장한다 (저장한 내용만 주고받는다)
      if (viewRef.current?.checkDirty?.() && !(await save(false))) return;
      githubBusyRef.current = true;
      notify(direction === "upload" ? "GitHub에 올리는 중이에요…" : "GitHub에서 내려받는 중이에요…");
      let result;
      try {
        result = await api.github.sync(docRef.current.filePath, direction);
      } finally {
        githubBusyRef.current = false;
      }
      if (!result) return;
      if (result.needsSetup) {
        if (result.error) notify(result.error, "error");
        openGitHubSetup();
        return;
      }
      if (result.error) {
        notify(result.error, "error");
        return;
      }
      const done = [
        result.downloaded && `받은 파일 ${result.downloaded}개`,
        result.removedLocal && `휴지통으로 보낸 파일 ${result.removedLocal}개`,
        result.uploaded && `올린 파일 ${result.uploaded}개`,
        result.removedRemote && `GitHub에서 지운 파일 ${result.removedRemote}개`,
      ].filter(Boolean);
      notify(
        done.length ? `${result.link.repo}: ${done.join(", ")}` : `${result.link.repo}: ${direction === "upload" ? "올릴" : "받을"} 것이 없어요.`,
        "success"
      );
      if (result.skipped.length) {
        const names = result.skipped.slice(0, 3).join(", ");
        notify(`주고받지 않은 파일 ${result.skipped.length}개: 50MB가 넘거나 Windows·Mac에서 쓸 수 없는 이름이에요 (${names}${result.skipped.length > 3 ? " …" : ""}).`, "warning");
      }
      if (result.copies.length || result.restored.length || result.kept.length) setGithubResult(result);
    },
    [save, openGitHubSetup]
  );

  // 메인 프로세스(메뉴·창 닫기·파일 열기)에서 오는 요청
  useEffect(() => {
    if (!api) return undefined;
    const offs = [
      api.on("menu:command", (command) => {
        if (command === "save") save(false);
        else if (command === "saveAs") save(true);
        else if (command === "edit:undo" || command === "edit:redo") runHistory(command.slice(5), viewRef.current);
        else if (command === "edit:find" || command === "edit:replace") viewRef.current?.openFind?.(command === "edit:replace");
        else if (command.startsWith("mode:")) viewRef.current?.setMode(command.slice(5));
        else if (command.startsWith("export:")) exportDocument(command.slice(7));
        else if (command === "page:setup") setPageDialog(true);
        else if (command === "style:setup") openStyleDialog();
        else if (command === "help:shortcuts") setShortcutsOpen(true);
        else if (command === "user:name") setUserNameDialog(true);
        else if (command === "view:outline") toggleOutline();
        else if (command === "view:memo-button") toggleMemoButton();
        else if (command === "notify:unsaved-location") notify("아직 저장하지 않은 문서예요.");
        else if (command === "github:upload" || command === "github:download") runGitHub(command.slice(7));
        else if (command === "github:setup") openGitHubSetup();
        else if (command === "context:link-open") contextLinkRef.current && openEditorLink(contextLinkRef.current);
        else if (command === "quick-open") setQuickOpen({ mode: "open" });
        else if (command.startsWith("context:")) viewRef.current?.contextRun?.(command.slice(8));
      }),
      api.on("doc:load", (next) => {
        // 다른 프로그램(AI 연결 등)이 지금 문서를 고쳤으면 바뀐 블록만 바꿔 끼운다: 커서·되돌리기 이력이 남고, Ctrl+Z로 그 변경을 되돌린다
        const current = docRef.current;
        const applied = next.external && current?.filePath && current.filePath === next.filePath ? viewRef.current?.applyExternal?.(next.content) : false;
        if (applied) {
          docRef.current = { ...current, content: next.content };
          const name = basenameOf(next.filePath);
          // 빈 줄·표기만 바뀌면 화면의 내용이 같아 되돌릴 단계가 없다. 그렇다고 말하고 Ctrl+Z를 권하지 않는다
          if (applied === "undoable") notify(`다른 프로그램이 '${name}'에서 고친 곳을 반영했어요. Ctrl+Z로 되돌릴 수 있어요.`, "warning");
          else if (applied === "layout") notify(`다른 프로그램이 '${name}'의 빈 줄·기호 같은 표기만 바꿨어요. 화면의 내용은 그대로예요.`, "info");
          return;
        }
        openDocument({ ...next, name: null });
      }),
      // 이미 열린 이 문서를 폴더에서 찾기의 결과로 다시 골랐다
      api.on("doc:find", (text) => viewRef.current?.openFind?.(false, text)),
      // 다른 프로그램이 파일을 고쳤거나 지웠다 (고친 내용이 있어 다시 불러오지 않았다)
      api.on("doc:external", ({ message }) => notify(message, "warning")),
      api.on("app:toast", ({ message, type }) => notify(message, type)),
      // 다른 프로그램이 파일을 고쳤다: 입력을 모두 반영해 보고 고친 내용이 있는지 답한다 (없으면 다시 불러온다)
      api.on("doc:dirty-query", (id) => {
        let dirty = true;
        try {
          dirty = !!viewRef.current?.checkDirty() || !!viewRef.current?.hasRecovery?.();
        } catch {
          // 모르면 고친 것으로 본다 (다시 불러오지 않는다)
        }
        api.answerDirty(id, dirty);
      }),
      api.on("app:close-request", async (action) => {
        if (action === "check") {
          // 입력을 모으는 중인 마지막 글자까지 반영해 보고 답한다
          let dirty = false;
          try {
            dirty = !!viewRef.current?.checkDirty();
          } catch {
            dirty = true;
          }
          // 불러오지 않은 보관본이 있으면 그 키도 알려, 닫을 때 버릴지 묻게 한다
          const pendingDraft = viewRef.current?.hasRecovery?.() ? draftKeyOf(docRef.current) : null;
          api.answerCloseCheck(dirty, pendingDraft);
          return;
        }
        if (action === "discard") {
          discardRef.current = true;
          clearLocalDraft(draftKeyOf(docRef.current));
          api.answerClose(true, draftKeyOf(docRef.current));
          return;
        }
        api.answerClose(await save(false));
      }),
      api.on("settings:book-mode", setBookMode),
      api.on("settings:page-view", setPageView),
      api.on("settings:memo-mode", (enabled) =>
        withViewTransition(() => {
          // 바뀐 뒤를 찍기 전에 서식 도구가 접히고(desktop.css) 본문 옆 자리가 새로 재어져야 한다 (ViewDock·panelPlace.js)
          document.documentElement.classList.toggle("is-memo-mode", enabled);
          flushSync(() => setMemoMode(enabled));
        })
      ),
      api.on("settings:auto-save", setAutoSave),
      api.on("settings:user-name", setUserName),
      api.on("sidebar:status", setSidebar),
      api.on("folder:ask-new-document", setNewDocumentAsk),
      api.on("folder:ask-rename", setRenameAsk),
      // 사이드바에서 끌어 옮기기: 이름 바꾸기 창이 옮기기 계획만 보여 준다
      api.on("folder:ask-move", setRenameAsk),
      api.on("folder:ask-new-folder", setNewFolderAsk),
      api.on("folder:ask-delete", setDeleteAsk),
      // 서식 없이 붙여넣기 (편집 메뉴·오른쪽 클릭): 편집기가 받지 않으면(원문 입력란 등) 브라우저 동작으로
      api.on("doc:paste-plain", (clip) => {
        if (!viewRef.current?.pastePlain?.(clip)) api.pasteAndMatchStyle?.();
      }),
    ];
    return () => offs.forEach((off) => off());
  }, [openDocument, save, exportDocument, toggleOutline, toggleMemoButton, openStyleDialog, runGitHub, openGitHubSetup]);

  // "저장 안 함"으로 닫을 때 편집기가 창을 닫으며 남기는 자동 보관본도 지운다.
  // 편집기(자식)의 pagehide 처리 뒤에 돌도록 편집기를 만든 뒤에 다시 등록한다.
  const ready = !!doc;
  useEffect(() => {
    if (!ready) return undefined;
    const clearDiscarded = () => discardRef.current && clearLocalDraft(draftKeyOf(docRef.current));
    window.addEventListener("pagehide", clearDiscarded);
    return () => window.removeEventListener("pagehide", clearDiscarded);
  }, [ready, bookMode, doc?.loadKey]);

  // Ctrl+Shift+S는 "다른 이름으로 저장"이다. 편집기는 이 키를 취소선으로 쓰므로 편집기보다 먼저 받는다.
  useEffect(() => {
    const onKeyDown = (event) => {
      if (!(event.ctrlKey || event.metaKey) || !event.shiftKey || event.altKey || event.code !== "KeyS") return;
      event.preventDefault();
      event.stopPropagation();
      save(true);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [save]);

  // 문서 파일을 창에 끌어놓으면 연다 (이미지는 편집기가 받는다)
  useEffect(() => {
    if (!api) return undefined;
    const onDragOver = (event) => {
      if (event.dataTransfer?.types?.includes("Files")) event.preventDefault();
    };
    const onDrop = (event) => {
      const intoEditor = !!event.target.closest?.(".ProseMirror");
      const files = Array.from(event.dataTransfer?.files || []).filter(
        (file) => DOCUMENT_EXTENSIONS.test(file.name) && !(intoEditor && SVG_FILE.test(file.name))
      );
      if (!files.length) {
        // 편집기 밖에 떨어뜨린 파일 때문에 화면이 그 파일로 바뀌지 않게 한다
        if (event.dataTransfer?.types?.includes("Files") && !event.target.closest?.(".ProseMirror")) event.preventDefault();
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      api.openPaths(files.map((file) => api.pathForFile(file)).filter(Boolean));
    };
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("drop", onDrop, true);
    return () => {
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("drop", onDrop, true);
    };
  }, []);

  const renderPreview = useCallback(
    (source) => (
      <div
        className="mdRenderer"
        onClickCapture={(event) => {
          const link = event.target.closest?.("a[href]");
          const href = link?.getAttribute("href");
          if (!href || href.startsWith("#")) return;
          event.preventDefault();
          api.openLink(href);
        }}
      >
        <MarkdownPreview
          source={source}
          urlTransform={previewUrl}
          remarkPlugins={PREVIEW_REMARK_PLUGINS}
          rehypePlugins={PREVIEW_REHYPE_PLUGINS}
        />
      </div>
    ),
    []
  );

  // 문서 서식 CSS: 편집 화면·미리보기·쪽 윤곽에 입히고, 내보내기에도 같은 것을 넣는다
  const docStyleCss = useMemo(() => (docStyle && hasDocStyle(docStyle) ? docStyleToCss(docStyle) : ""), [docStyle]);

  if (!api) return <p className="app-fallback">wenote 데스크톱 앱에서 열어 주세요. (npm run desktop)</p>;
  if (!doc) return null;

  const title = doc.filePath ? basenameOf(doc.filePath) : doc.name || "제목 없음";
  const isPage = doc.format === "html-page";
  const isSvg = doc.format === "svg";
  // 용지 모양으로 보는가 (메모장 모드에서는 쪽 윤곽을 켜 두었어도 용지 없이 본다). SVG 그림은 용지 없이 본다
  const paper = pageView && !memoMode && !isSvg;
  const viewProps = {
    doc: { ...doc, title },
    draftKey: draftKeyOf(doc),
    viewRef,
    onDirtyChange: setDirty,
    onStats: handleStats,
    onSelectionStats: setSelectedChars,
    onPages: setPages,
    pageSetup,
    pageView: paper,
    userName,
  };
  const mainClass = ["app-main", (isPage || isSvg) && "is-page", paper && "is-paper"].filter(Boolean).join(" ");

  return (
    <div className={["app wenote-theme", paper && "has-paper"].filter(Boolean).join(" ")}>
      <ViewDock
        refreshKey={`${contentTick}:${memoMode}`}
        memoMode={memoMode}
        showMemoButton={memoButtonShown}
        onToggleMemoMode={() => api.setMemoMode(!memoMode)}
      >
        {outlineOpen && (
          <OutlinePanel
            getItems={getOutline}
            getActive={() => viewRef.current?.getActiveHeading?.() ?? -1}
            refreshKey={contentTick}
            onPick={(id) => viewRef.current?.goToHeading?.(id)}
          />
        )}
      </ViewDock>
      {doc.format === "markdown" && docStyleCss && <style data-wenote-doc-style="">{docStyleCss}</style>}
      <main className={mainClass}>
        {isSvg ? (
          <SvgView {...viewProps} />
        ) : isPage ? (
          <HtmlPageView {...viewProps} fontCss={FONT_CSS} />
        ) : (
          <MarkdownView
            {...viewProps}
            bookMode={bookMode}
            uploadImage={uploadImage}
            renderPreview={renderPreview}
            docStyleCss={doc.format === "markdown" ? docStyleCss : ""}
            onOpenLink={openEditorLink}
            onCreatePage={createSubpage}
            onLinkPage={linkNote}
          />
        )}
      </main>
      <footer className="statusbar">
        <span className="statusbar-path" title={doc.filePath || ""}>
          {doc.filePath || `${title} — 아직 저장하지 않은 문서`}
        </span>
        <span className={dirty ? "statusbar-state is-dirty" : "statusbar-state"}>
          {autoSave && doc.filePath && !autoSavePaused
            ? dirty
              ? "곧 자동 저장"
              : "자동 저장됨"
            : dirty
              ? "저장하지 않은 변경 있음"
              : doc.filePath
                ? "저장됨"
                : ""}
        </span>
        <span
          className="statusbar-count"
          title={
            chars.noSpace === null
              ? "보이는 글자 수"
              : `공백 포함 ${chars.chars.toLocaleString("ko-KR")}자 · 공백 제외 ${chars.noSpace.toLocaleString("ko-KR")}자 (마크다운 기호·줄바꿈은 세지 않아요)`
          }
        >
          {selectedChars ? `선택 ${selectedChars.toLocaleString("ko-KR")}자 / ` : ""}
          {chars.chars.toLocaleString("ko-KR")}자
        </span>
        {paper && <span className="statusbar-count">{pages}쪽</span>}
        {/* SVG 그림은 용지에 놓지 않는다 (편집 용지·쪽 윤곽 단추를 숨긴다) */}
        {!isSvg && (
          <button type="button" className="statusbar-button" title="편집 용지 (F7)" onClick={() => setPageDialog(true)}>
            {describePageSetup(pageSetup)}
          </button>
        )}
        {doc.format === "markdown" && (
          <button
            type="button"
            className={docStyle && hasDocStyle(docStyle) ? "statusbar-button is-on" : "statusbar-button"}
            title="문서 서식: 제목·본문 글꼴과 크기 (F6)"
            onClick={openStyleDialog}
          >
            {describeDocStyle(docStyle)}
          </button>
        )}
        <button
          type="button"
          className={outlineOpen ? "statusbar-button is-on" : "statusbar-button"}
          title="목차: 제목을 눌러 그 자리로 가기 (Ctrl+Shift+O)"
          aria-pressed={outlineOpen}
          onClick={toggleOutline}
        >
          목차
        </button>
        <button
          type="button"
          className={sidebar.visible ? "statusbar-button is-on" : "statusbar-button"}
          title="폴더: 창 왼쪽에 작업 폴더의 문서 목록 (Ctrl+\)"
          aria-pressed={sidebar.visible}
          onClick={api.toggleSidebar}
        >
          폴더
        </button>
        {!isSvg && (
          <button
            type="button"
            className={paper ? "statusbar-button is-on" : "statusbar-button"}
            title="쪽 윤곽: 용지 모양으로 보기"
            aria-pressed={paper}
            onClick={() => api.setPageView(!paper)}
          >
            쪽 윤곽
          </button>
        )}
        <button
          type="button"
          className={memoMode ? "statusbar-button is-on" : "statusbar-button"}
          title="메모장 모드: 회색 바탕·서식 도구 없이 글만 (Ctrl+Shift+H)"
          aria-pressed={memoMode}
          onClick={() => api.setMemoMode(!memoMode)}
        >
          메모장
        </button>
        {FORMAT_LABEL[doc.format] && <span className="statusbar-mode">{FORMAT_LABEL[doc.format]}</span>}
        {doc.format === "markdown" && bookMode && <span className="statusbar-mode">교재 모드</span>}
      </footer>
      {shortcutsOpen && <ShortcutsDialog onClose={() => setShortcutsOpen(false)} />}
      {userNameDialog && (
        <UserNameDialog
          current={userName}
          onSubmit={async (name) => {
            setUserNameDialog(false);
            setUserName(await api.setUserName(name));
          }}
          onCancel={() => setUserNameDialog(false)}
        />
      )}
      {subpageAsk && (
        <SubpageDialog
          parentName={title}
          onSubmit={(name) => subpageAsk.resolve(name)}
          onCancel={() => subpageAsk.resolve(null)}
        />
      )}
      {renameAsk && (
        <RenameDialog
          target={renameAsk}
          onDone={(result) => {
            setRenameAsk(null);
            if (!result) return;
            const links = result.updated ? ` 문서 ${result.updated}개의 링크를 고쳤어요.` : "";
            notify(renameAsk.destDir ? `'${result.to}'을(를) '${renameAsk.destName}' 폴더로 옮겼어요.${links}` : `'${result.to}'(으)로 이름을 바꿨어요.${links}`, "success");
            if (result.failed.length) notify(`링크를 고치지 못한 문서가 있어요: ${result.failed.join(", ")}`, "warning");
          }}
        />
      )}
      {githubSetup && (
        <GitHubSetupDialog
          info={githubSetup}
          onDone={(result) => {
            setGithubSetup(null);
            if (!result) return;
            if (result.disconnected) {
              notify("연결을 풀었어요. 폴더의 파일과 GitHub 저장소는 그대로예요.");
              return;
            }
            const empty = result.empty ? " 저장소가 비어 있으니 올리기로 처음 올려 보세요." : "";
            notify(`'${result.link.name}' 폴더를 ${result.link.repo} (${result.link.branch})와 이었어요.${empty}`, "success");
          }}
        />
      )}
      {githubResult && <GitHubResultDialog result={githubResult} onClose={() => setGithubResult(null)} />}
      {quickOpen && (
        <QuickOpenDialog
          mode={quickOpen.mode}
          onPick={pickQuickOpen}
          onClose={() => {
            setQuickOpen(null);
            // [[ 로 연 노트 링크 창을 닫았다: 친 [[ 를 되돌린다
            quickOpen.onCancel?.();
          }}
        />
      )}
      {newFolderAsk && (
        <SubpageDialog
          folderName={newFolderAsk.name}
          creates="folder"
          onSubmit={async (name) => {
            const { dir } = newFolderAsk;
            setNewFolderAsk(null);
            const result = await api.createFolder(dir, name);
            if (result?.error) notify(result.error, "error");
            else notify(`'${result.name}' 폴더를 만들었어요.`, "success");
          }}
          onCancel={() => setNewFolderAsk(null)}
        />
      )}
      {deleteAsk && (
        <DeleteDialog
          target={deleteAsk}
          onDone={(result) => {
            setDeleteAsk(null);
            if (!result) return;
            notify(`'${result.name}'을(를) ${result.trash ? "휴지통으로 보냈어요" : "지웠어요"}.`, "success");
          }}
        />
      )}
      {newDocumentAsk && (
        <SubpageDialog
          folderName={newDocumentAsk.name}
          onSubmit={async (name) => {
            const { dir } = newDocumentAsk;
            setNewDocumentAsk(null);
            const result = await api.createDocument(dir, name);
            if (result?.error) notify(result.error, "error");
          }}
          onCancel={() => setNewDocumentAsk(null)}
        />
      )}
      {memoExport && (
        <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setMemoExport(null)}>
          <div
            className="dialog recovery-dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="memo-export-title"
            onKeyDown={(event) => event.key === "Escape" && setMemoExport(null)}
          >
            <h2 id="memo-export-title">메모도 함께 넣을까요?</h2>
            <p>
              이 문서에 메모가 {memoExport.count}개 있어요. 함께 넣으면 메모를 단 글자 뒤에 작은 번호가 붙고, 문서 끝에 메모
              목록이 들어가요.
            </p>
            <div className="dialog-actions">
              <button type="button" onClick={() => setMemoExport(null)}>
                취소
              </button>
              <button
                type="button"
                onClick={() => {
                  setMemoExport(null);
                  runExport(memoExport.format, true);
                }}
              >
                메모 함께 넣기
              </button>
              <button
                type="button"
                className="is-primary"
                autoFocus
                onClick={() => {
                  setMemoExport(null);
                  runExport(memoExport.format, false);
                }}
              >
                {memoExport.format === "print" ? "메모 빼고 인쇄" : "메모 빼고 내보내기"}
              </button>
            </div>
          </div>
        </div>
      )}
      {pageDialog && (
        <PageSetupDialog setup={pageSetup} kind={doc.kind} onApply={applyPageSetup} onClose={() => setPageDialog(false)} />
      )}
      {styleDialog && <DocStyleDialog style={docStyle} onApply={applyDocStyle} onClose={() => setStyleDialog(false)} />}
      <Toasts />
    </div>
  );
};

export default App;
