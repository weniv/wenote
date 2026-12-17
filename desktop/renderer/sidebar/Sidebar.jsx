import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ICON_PATHS } from "../../../editor/components/EditorIcon.jsx";

/**
 * 창 왼쪽 사이드바. 작업 폴더(파일 → 폴더 열기)의 문서(마크다운·HTML)와 하위 폴더를 나무 모양으로 보여 준다.
 * 폴더가 없으면 "폴더 열기"와 최근 폴더를 보여 준다.
 * 문서를 누르면 탭으로 열고(이미 열려 있으면 그 탭으로), 폴더를 누르면 펴고 접는다. 고른 탭의 문서까지 가는 폴더는 저절로 편다.
 * 새 문서·새 폴더·이름 바꾸기·옮기기·지우기는 고른 탭의 문서 화면이 묻고 확인을 받는다 (main.cjs가 전한다).
 * 오른쪽 클릭 메뉴, 끌어 옮기기(폴더 위나 문서 옆에 놓기), 키보드(↑↓ 다니기, → 펴기, ← 접기, F2 이름 바꾸기, Delete 지우기)로 다룬다.
 * GitHub 저장소와 이은 폴더의 문서를 보고 있으면 아래에 올리기·내려받기 단추가 보인다.
 */

const api = window.wenoteSidebar;
// 다른 프로그램이 파일을 만들거나 지워도 따라오도록 보이는 동안 가끔 다시 읽는다 (편 폴더만 읽어 가볍다)
const REFRESH_MS = 3000;
// 폴더에서 찾기: 치기를 이만큼 멈추면 찾는다
const SEARCH_DELAY_MS = 250;
// 사이드바 안에서 끌어 옮기는 항목의 표시 (다른 앱에서 끌어온 파일과 가른다)
const DRAG_TYPE = "application/x-wenote-entry";
// 작업 폴더마다 편 폴더를 기억한다 (다시 열어도 그대로)
const EXPANDED_KEY = "wenote.sidebar.expanded";
const MAX_REMEMBERED_WORKSPACES = 20;

const caseInsensitive = api?.platform === "win32" || api?.platform === "darwin";
const normalize = (filePath) => {
  const slashed = (filePath || "").replace(/\\/g, "/").replace(/\/+$/, "");
  return caseInsensitive ? slashed.toLowerCase() : slashed;
};
const samePath = (a, b) => Boolean(a && b) && normalize(a) === normalize(b);
const dirnameOf = (filePath) => {
  const dir = (filePath || "").replace(/[\\/][^\\/]*$/, "");
  // 드라이브 맨 위(C:\문서.md)·루트(/문서.md)의 문서
  if (/^[A-Za-z]:$/.test(dir)) return `${dir}\\`;
  return dir || "/";
};
/** dir 안(자신 포함)에 있으면 dir부터 filePath의 폴더까지 거치는 폴더들, 아니면 [] */
const foldersBetween = (dir, filePath) => {
  const base = normalize(dir);
  const target = normalize(dirnameOf(filePath));
  if (target !== base && !target.startsWith(`${base}/`)) return [];
  const rest = target.slice(base.length).split("/").filter(Boolean);
  const separator = dir.includes("\\") ? "\\" : "/";
  const folders = [];
  let current = dir.replace(/[\\/]+$/, "");
  for (const name of rest) {
    current = `${current}${separator}${name}`;
    folders.push(current);
  }
  return folders;
};

const readExpanded = (workspace) => {
  try {
    const saved = JSON.parse(window.localStorage.getItem(EXPANDED_KEY) || "{}");
    const dirs = saved[normalize(workspace)];
    return new Map((Array.isArray(dirs) ? dirs : []).filter((dir) => typeof dir === "string").map((dir) => [normalize(dir), dir]));
  } catch {
    return new Map();
  }
};
const writeExpanded = (workspace, expanded) => {
  try {
    const saved = JSON.parse(window.localStorage.getItem(EXPANDED_KEY) || "{}");
    delete saved[normalize(workspace)];
    const next = { [normalize(workspace)]: [...expanded.values()], ...saved };
    window.localStorage.setItem(EXPANDED_KEY, JSON.stringify(Object.fromEntries(Object.entries(next).slice(0, MAX_REMEMBERED_WORKSPACES))));
  } catch {
    // 기억하지 못해도 이번에는 그대로 쓴다
  }
};

// Heroicons(24 outline) 가운데 편집기 아이콘(EditorIcon.jsx)에 없는 것
const EXTRA_PATHS = {
  "chevron-double-left": "m18.75 4.5-7.5 7.5 7.5 7.5m-6-15L5.25 12l7.5 7.5",
};
const Icon = ({ name }) => (
  <svg className="sidebar-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true" focusable="false">
    <path strokeLinecap="round" strokeLinejoin="round" d={ICON_PATHS[name] || EXTRA_PATHS[name]} />
  </svg>
);

const HeadButton = ({ icon, label, onClick, disabled }) => (
  <button type="button" className="sidebar-head-button" title={label} aria-label={label} disabled={disabled} onClick={onClick}>
    <Icon name={icon} />
  </button>
);

const HideButton = () => <HeadButton icon="chevron-double-left" label="사이드바 숨기기 (Ctrl+\)" onClick={api.hide} />;

/** 누른 자리에 뜨는 작은 메뉴. 다른 곳을 누르거나 Esc·스크롤하면 닫는다. items: { label, onClick } | "separator" */
const PopupMenu = ({ menu, onClose }) => {
  const ref = useRef(null);
  const [place, setPlace] = useState({ left: menu.left, top: menu.top });
  // 창 밖으로 나가지 않게 맞춘다
  useLayoutEffect(() => {
    const rect = ref.current?.getBoundingClientRect();
    if (!rect) return;
    setPlace({
      left: Math.max(4, Math.min(menu.left, window.innerWidth - rect.width - 4)),
      top: Math.max(4, Math.min(menu.top, window.innerHeight - rect.height - 4)),
    });
  }, [menu]);
  useEffect(() => {
    const close = (event) => !ref.current?.contains(event.target) && onClose();
    const onKey = (event) => event.key === "Escape" && onClose();
    document.addEventListener("mousedown", close, true);
    document.addEventListener("keydown", onKey, true);
    window.addEventListener("scroll", onClose, true);
    window.addEventListener("blur", onClose);
    return () => {
      document.removeEventListener("mousedown", close, true);
      document.removeEventListener("keydown", onKey, true);
      window.removeEventListener("scroll", onClose, true);
      window.removeEventListener("blur", onClose);
    };
  }, [onClose]);
  return (
    <div ref={ref} className="sidebar-menu" role="menu" style={place}>
      {menu.items.map((item, index) =>
        item === "separator" ? (
          <div key={`separator-${index}`} className="sidebar-menu-separator" role="separator" />
        ) : (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            title={item.title}
            disabled={item.disabled}
            onClick={() => {
              onClose();
              item.onClick();
            }}
          >
            <span className="sidebar-menu-label">{item.label}</span>
            {item.shortcut && <kbd className="sidebar-menu-shortcut">{item.shortcut}</kbd>}
            {item.detail && <span className="sidebar-menu-detail">{item.detail}</span>}
          </button>
        )
      )}
    </div>
  );
};

/** 오른쪽 끝을 끌어 폭을 바꾼다. 폭은 메인이 마우스 자리로 정한다 (사이드바 화면 자체가 커지고 줄어든다). */
const ResizeHandle = () => {
  const dragging = useRef(false);
  const frame = useRef(0);
  const finish = () => {
    if (!dragging.current) return;
    dragging.current = false;
    // 놓은 뒤에는 마우스 자리를 다시 재지 않는다 (마지막으로 끈 폭을 기억한다)
    cancelAnimationFrame(frame.current);
    api.resize("end");
    document.body.classList.remove("is-resizing");
  };
  return (
    <div
      className="sidebar-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label="사이드바 폭"
      title="끌어서 폭 바꾸기"
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        event.currentTarget.setPointerCapture(event.pointerId);
        dragging.current = true;
        document.body.classList.add("is-resizing");
      }}
      onPointerMove={() => {
        if (!dragging.current) return;
        cancelAnimationFrame(frame.current);
        frame.current = requestAnimationFrame(() => api.resize("move"));
      }}
      onPointerUp={finish}
      onLostPointerCapture={finish}
    />
  );
};

/** 폴더를 열지 않았을 때: 폴더 열기, 지금 문서의 폴더 열기, 새 문서, 최근 폴더 (단추가 할 일을 말해 주므로 안내 글은 두지 않는다) */
const Welcome = ({ state }) => {
  const { active, recent } = state;
  return (
    <>
      <header className="sidebar-head is-plain">
        <HideButton />
      </header>
      {/* 단추와 최근 폴더를 세로 가운데쯤에 모은다 */}
      <div className="sidebar-scroll is-welcome">
        <div className="sidebar-welcome-body">
        <div className="sidebar-welcome">
          <button type="button" className="sidebar-action is-primary" onClick={api.openFolder}>
            <Icon name="folder-open" />
            폴더 열기
          </button>
          {active && !active.sample && (
            <button type="button" className="sidebar-action" title={active.dir} onClick={() => api.setWorkspace(active.dir)}>
              <Icon name="folder" />
              <span className="sidebar-action-text">지금 문서의 폴더 열기</span>
            </button>
          )}
          <button type="button" className="sidebar-action" onClick={api.newTab}>
            <Icon name="document-plus" />
            새 문서
          </button>
        </div>
        {recent.length > 0 && (
          <section className="sidebar-recent" aria-labelledby="sidebar-recent-title">
            <h2 id="sidebar-recent-title">최근 폴더</h2>
            <ul>
              {recent.map((folder) => (
                <li key={folder.dir}>
                  <button type="button" title={folder.dir} onClick={() => api.setWorkspace(folder.dir)}>
                    <span className="sidebar-recent-name">{folder.name}</span>
                    <span className="sidebar-recent-parent">{folder.parent}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
        </div>
      </div>
    </>
  );
};

/** 작업 폴더의 문서 나무 */
const Workspace = ({ state }) => {
  const { workspace, active, recent, githubVersion, filesVersion } = state;
  const root = workspace.dir;
  const activePath = active?.path || null;
  // 폴더 경로(정규화) → 읽은 결과
  const [listings, setListings] = useState({});
  // 편 폴더: 정규화한 경로 → 원래 경로 (Windows에서 소문자로 바꾼 경로로 열면 탭 이름도 소문자가 된다)
  const [expanded, setExpanded] = useState(() => readExpanded(root));
  const signatures = useRef({});
  const listRef = useRef(null);

  useEffect(() => writeExpanded(root, expanded), [root, expanded]);

  const load = useCallback(async (dir) => {
    const result = await api.list(dir);
    if (!result) return;
    const key = normalize(dir);
    const signature = JSON.stringify(result);
    if (signatures.current[key] === signature) return;
    signatures.current[key] = signature;
    setListings((current) => ({ ...current, [key]: result }));
  }, []);

  // 보이는 폴더(맨 위와 편 폴더)를 다시 읽는다
  const refresh = useCallback(() => {
    load(root);
    expanded.forEach((dir) => load(dir));
  }, [root, expanded, load]);
  useEffect(() => {
    refresh();
    const timer = setInterval(() => document.visibilityState === "visible" && refresh(), REFRESH_MS);
    window.addEventListener("focus", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);

  // 앱이 파일을 만들거나 옮기거나 지웠다: 기다리지 않고 바로 다시 읽는다
  const firstFilesVersion = useRef(filesVersion);
  useEffect(() => {
    if (filesVersion !== firstFilesVersion.current) refresh();
    // refresh는 편 폴더가 바뀔 때마다 새로 만들어지지만, 파일이 바뀐 때만 부른다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filesVersion]);

  // 고른 탭의 문서가 이 폴더 안이면 거기까지 가는 폴더를 펴고 보이게 한다
  useEffect(() => {
    if (!activePath) return;
    const path = foldersBetween(root, activePath);
    if (!path.length) return;
    setExpanded((current) => (path.every((dir) => current.has(normalize(dir))) ? current : new Map([...current, ...path.map((dir) => [normalize(dir), dir])])));
  }, [root, activePath]);
  // 고른 문서가 바뀌면 한 번만 보이게 굴린다 (폴더를 다시 읽을 때마다 끌려가지 않게)
  const revealed = useRef(null);
  useEffect(() => {
    if (revealed.current === activePath) return;
    const current = listRef.current?.querySelector(".is-current");
    if (!current) return;
    current.scrollIntoView({ block: "nearest" });
    revealed.current = activePath;
  }, [activePath, listings, expanded]);

  const toggleFolder = (dir) => {
    const key = normalize(dir);
    const opening = !expanded.has(key);
    setExpanded((current) => {
      const next = new Map(current);
      if (opening) next.set(key, dir);
      else next.delete(key);
      return next;
    });
    if (opening) load(dir);
  };

  // 폴더에서 찾기: 작업 폴더와 하위 폴더의 문서. 치기를 잠깐 멈추면 찾는다.
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(null); // { query, results, truncated } | { query, error } | { pending }
  useEffect(() => {
    const text = query.trim();
    if (!text) {
      setSearch(null);
      return undefined;
    }
    let stale = false;
    // 새로 찾는 동안 앞 결과를 그대로 보여 준다. query는 그 결과를 찾은 말로 둔다 (누르면 그 말로 찾아가게).
    setSearch((current) => ({ ...(current || {}), pending: true }));
    const timer = setTimeout(async () => {
      const result = await api.search(root, text);
      if (!stale && result && !result.cancelled) setSearch({ query: text, ...result });
    }, SEARCH_DELAY_MS);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [query, root]);

  // 결과를 열고 찾은 말로 바로 간다 (이 문서면 이 문서에서 찾는다)
  const openResult = (result) => {
    if (samePath(result.path, activePath)) api.findInDocument(search.query);
    else api.open(result.path, { find: search.query });
  };

  // GitHub 저장소와 이은 폴더의 문서를 보고 있으면 올리기·내려받기
  const [github, setGithub] = useState(null);
  useEffect(() => {
    let stale = false;
    const check = async () => {
      const info = activePath ? await api.github.info(activePath) : null;
      if (!stale) setGithub(info?.link || null);
    };
    check();
    // 다른 창에서 연결하거나 풀었을 수 있다
    window.addEventListener("focus", check);
    return () => {
      stale = true;
      window.removeEventListener("focus", check);
    };
  }, [activePath, githubVersion]);

  const [menu, setMenu] = useState(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const openMenuAt = (event, items) => {
    event.preventDefault();
    const rect = event.currentTarget.getBoundingClientRect();
    // 오른쪽 클릭은 마우스 자리에, 단추는 단추 아래에
    const fromPointer = event.type === "contextmenu";
    setMenu({ left: fromPointer ? event.clientX : rect.left, top: fromPointer ? event.clientY : rect.bottom + 4, items });
  };
  const isMac = api.platform === "darwin";
  // 파일 탐색기(Finder)에서 보기: 웹판에는 없다 (api.showFolder가 비어 있다)
  const showFolderItem = (dir) => (api.showFolder ? [{ label: isMac ? "Finder에서 보기" : "파일 탐색기에서 보기", onClick: () => api.showFolder(dir) }] : []);
  const copyPathItem = (target) => (api.copyPath ? [{ label: "경로 복사", onClick: () => api.copyPath(target) }] : []);
  const folderMenu = (entry) => [
    { label: "이 폴더에 새 문서…", onClick: () => api.newDocument(entry.path, entry.name) },
    { label: "새 폴더…", onClick: () => api.newFolder(entry.path, entry.name) },
    "separator",
    { label: "이름 바꾸기…", shortcut: "F2", onClick: () => api.rename({ path: entry.path, name: entry.name, kind: "folder" }) },
    ...copyPathItem(entry.path),
    ...showFolderItem(entry.path),
    "separator",
    { label: "지우기…", shortcut: "Delete", onClick: () => api.remove({ path: entry.path, name: entry.name, kind: "folder" }) },
  ];
  const fileMenu = (entry) => [
    { label: "열기", onClick: () => api.open(entry.path) },
    "separator",
    { label: "이름 바꾸기…", shortcut: "F2", onClick: () => api.rename({ path: entry.path, name: entry.name, kind: "file" }) },
    { label: "복제", onClick: () => api.duplicate(entry.path) },
    ...copyPathItem(entry.path),
    ...showFolderItem(dirnameOf(entry.path)),
    "separator",
    { label: "지우기…", shortcut: "Delete", onClick: () => api.remove({ path: entry.path, name: entry.name, kind: "file" }) },
  ];
  const workspaceMenu = [
    { label: "새 폴더…", onClick: () => api.newFolder(root, workspace.name) },
    "separator",
    { label: "다른 폴더 열기…", onClick: api.openFolder },
    ...(recent.length ? ["separator", ...recent.slice(0, 5).map((folder) => ({ label: folder.name, detail: folder.parent, title: folder.dir, onClick: () => api.setWorkspace(folder.dir) }))] : []),
    "separator",
    ...showFolderItem(root),
    { label: "폴더 닫기", onClick: api.closeWorkspace },
  ];

  // ── 끌어 옮기기: 사이드바 안의 항목만 받는다 (다른 앱에서 끌어온 파일은 바깥 틀이 연다) ──
  const dragging = useRef(null);
  const [dropTarget, setDropTarget] = useState(null);
  const startDrag = (event, entry, kind) => {
    dragging.current = { path: entry.path, name: entry.name, kind };
    event.dataTransfer.setData(DRAG_TYPE, entry.path);
    event.dataTransfer.effectAllowed = "move";
  };
  /** 놓을 수 있는 폴더인지: 자기 자신·자기 안·지금 든 폴더는 아니다 */
  const canDropInto = (dir, item = dragging.current) => {
    if (!item || !dir) return false;
    if (samePath(dirnameOf(item.path), dir)) return false;
    if (item.kind === "folder" && (samePath(item.path, dir) || normalize(dir).startsWith(normalize(item.path) + "/"))) return false;
    // 마크다운 문서는 자기 하위 문서 폴더(노트.md 옆 노트/)와 그 안으로 옮길 수 없다 (폴더가 문서를 따라 자기 안으로 가게 된다)
    if (item.kind === "file" && /\.(md|markdown)$/i.test(item.path)) {
      const own = item.path.replace(/\.[^.\/]+$/, "");
      if (samePath(own, dir) || normalize(dir).startsWith(normalize(own) + "/")) return false;
    }
    return true;
  };
  const overDrop = (event, dir) => {
    if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
    event.stopPropagation();
    if (!canDropInto(dir)) {
      if (dropTarget) setDropTarget(null);
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (!samePath(dropTarget, dir)) setDropTarget(dir);
  };
  const dropOn = (event, dir) => {
    if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
    event.preventDefault();
    event.stopPropagation();
    const item = dragging.current;
    dragging.current = null;
    setDropTarget(null);
    if (item && canDropInto(dir, item)) api.move({ path: item.path, name: item.name, destDir: dir });
  };
  useEffect(() => {
    const end = () => {
      dragging.current = null;
      setDropTarget(null);
    };
    window.addEventListener("dragend", end, true);
    return () => window.removeEventListener("dragend", end, true);
  }, []);

  // ── 키보드: ↑↓ 다니기, → 펴기·첫 항목, ← 접기·위 폴더, F2 이름 바꾸기, Delete 지우기 ──
  const onListKeyDown = (event) => {
    const item = event.target.closest?.(".sidebar-item[data-path]");
    if (!item || event.ctrlKey || event.altKey || (event.metaKey && event.key !== "Backspace")) return;
    const items = [...(listRef.current?.querySelectorAll(".sidebar-item[data-path]") || [])];
    const index = items.indexOf(item);
    const { path: itemPath, name, kind } = item.dataset;
    const focusAt = (next) => {
      if (next >= 0 && next < items.length) items[next].focus();
    };
    if (event.key === "ArrowDown") focusAt(index + 1);
    else if (event.key === "ArrowUp") focusAt(index - 1);
    else if (event.key === "Home") focusAt(0);
    else if (event.key === "End") focusAt(items.length - 1);
    else if (event.key === "ArrowRight" && kind === "folder") {
      if (!expanded.has(normalize(itemPath))) toggleFolder(itemPath);
      else focusAt(index + 1);
    } else if (event.key === "ArrowLeft") {
      if (kind === "folder" && expanded.has(normalize(itemPath))) toggleFolder(itemPath);
      else {
        const parent = dirnameOf(itemPath);
        const parentIndex = items.findIndex((other) => samePath(other.dataset.path, parent));
        if (parentIndex < 0) return;
        focusAt(parentIndex);
      }
    } else if (event.key === "F2") api.rename({ path: itemPath, name, kind });
    // Mac Finder처럼 Cmd+Backspace도 지우기
    else if (event.key === "Delete" || (event.metaKey && event.key === "Backspace")) api.remove({ path: itemPath, name, kind });
    else return;
    event.preventDefault();
  };

  const renderEntries = (listing, depth) => {
    if (!listing) return <li className="sidebar-note">읽는 중…</li>;
    if (listing.error) return <li className="sidebar-note">{listing.error}</li>;
    if (!listing.entries.length) return <li className="sidebar-note">{depth ? "문서가 없어요." : "이 폴더에는 아직 문서가 없어요."}</li>;
    return (
      <>
        {listing.entries.map((entry) => {
          const style = { "--depth": depth };
          if (entry.kind === "folder") {
            const key = normalize(entry.path);
            const open = expanded.has(key);
            return (
              <li key={entry.path}>
                <button
                  type="button"
                  className={["sidebar-item is-folder", dropTarget && samePath(dropTarget, entry.path) && "is-drop-target"].filter(Boolean).join(" ")}
                  style={style}
                  aria-expanded={open}
                  title={entry.path}
                  data-path={entry.path}
                  data-name={entry.name}
                  data-kind="folder"
                  draggable
                  onDragStart={(event) => startDrag(event, entry, "folder")}
                  onDragOver={(event) => overDrop(event, entry.path)}
                  onDrop={(event) => dropOn(event, entry.path)}
                  onClick={() => toggleFolder(entry.path)}
                  onContextMenu={(event) => openMenuAt(event, folderMenu(entry))}
                >
                  <span className="sidebar-chevron">
                    <Icon name="chevron-right" />
                  </span>
                  <span className="sidebar-icon">
                    <Icon name={open ? "folder-open" : "folder"} />
                  </span>
                  <span className="sidebar-name">{entry.name}</span>
                </button>
                {open && <ul className="sidebar-list">{renderEntries(listings[key], depth + 1)}</ul>}
              </li>
            );
          }
          const current = samePath(entry.path, activePath);
          return (
            <li key={entry.path}>
              <button
                type="button"
                className={current ? "sidebar-item is-file is-current" : "sidebar-item is-file"}
                style={style}
                aria-current={current ? "page" : undefined}
                title={entry.path}
                data-path={entry.path}
                data-name={entry.name}
                data-kind="file"
                draggable
                onDragStart={(event) => startDrag(event, entry, "file")}
                // 문서 위에 놓으면 그 문서가 든 폴더로 옮긴다 (VS Code처럼)
                onDragOver={(event) => overDrop(event, dirnameOf(entry.path))}
                onDrop={(event) => dropOn(event, dirnameOf(entry.path))}
                onClick={() => api.open(entry.path)}
                onContextMenu={(event) => openMenuAt(event, fileMenu(entry))}
              >
                <span className="sidebar-chevron" />
                <span className="sidebar-icon">
                  <Icon name="document-text" />
                </span>
                <span className="sidebar-name">{entry.name}</span>
              </button>
            </li>
          );
        })}
        {listing.truncated && <li className="sidebar-note">문서가 너무 많아 일부만 보여요.</li>}
      </>
    );
  };

  const renderResults = () => {
    if (!search || (search.pending && !search.results)) return <li className="sidebar-note">찾는 중…</li>;
    if (search.error) return <li className="sidebar-note">{search.error}</li>;
    if (!search.results.length) return <li className="sidebar-note">찾지 못했어요.</li>;
    return (
      <>
        {search.results.map((result) => (
          <li key={result.path}>
            <button
              type="button"
              className={samePath(result.path, activePath) ? "sidebar-result is-current" : "sidebar-result"}
              title={result.path}
              onClick={() => openResult(result)}
            >
              <span className="sidebar-result-head">
                <span className="sidebar-name">{result.name}</span>
                <span className="sidebar-result-count">{result.count}</span>
              </span>
              {result.folder && <span className="sidebar-result-folder">{result.folder}</span>}
              {result.lines.map((line) => (
                <span key={line.line} className="sidebar-result-line">
                  {line.text.slice(0, line.start)}
                  <mark>{line.text.slice(line.start, line.end)}</mark>
                  {line.text.slice(line.end)}
                </span>
              ))}
            </button>
          </li>
        ))}
        {search.truncated && <li className="sidebar-note">많아서 일부만 찾았어요. 찾을 말을 더 길게 적어 보세요.</li>}
      </>
    );
  };

  const outside = active && !active.inside && !active.sample;
  return (
    <>
      <header className="sidebar-head">
        <button
          type="button"
          className="sidebar-workspace"
          title={root}
          aria-haspopup="menu"
          onClick={(event) => openMenuAt(event, workspaceMenu)}
        >
          <span className="sidebar-workspace-name">{workspace.name}</span>
          <Icon name="chevron-down" />
        </button>
        <HeadButton icon="document-plus" label="이 폴더에 새 문서" onClick={() => api.newDocument(root, workspace.name)} />
        <HideButton />
      </header>
      <div className="sidebar-search">
        <span className="sidebar-search-icon">
          <Icon name="magnifying-glass" />
        </span>
        <input
          type="search"
          value={query}
          placeholder="폴더에서 찾기"
          aria-label="폴더에서 찾기"
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            // Esc: 찾을 말을 지우고 폴더 목록으로. Enter: 첫 결과를 연다.
            if (event.key === "Escape" && query) {
              event.preventDefault();
              setQuery("");
            } else if (event.key === "Enter" && search?.results?.length) {
              event.preventDefault();
              openResult(search.results[0]);
            }
          }}
        />
      </div>
      <div className="sidebar-scroll" ref={listRef}>
        {query.trim() ? (
          <ul className="sidebar-list sidebar-root">{renderResults()}</ul>
        ) : (
          <ul
            className={["sidebar-list sidebar-root", dropTarget && samePath(dropTarget, root) && "is-drop-target"].filter(Boolean).join(" ")}
            aria-label={workspace.name}
            onKeyDown={onListKeyDown}
            // 목록 빈 곳에 놓으면 작업 폴더 맨 위로 옮긴다
            onDragOver={(event) => overDrop(event, root)}
            onDrop={(event) => dropOn(event, root)}
          >
            {renderEntries(listings[normalize(root)], 0)}
          </ul>
        )}
      </div>
      {outside && (
        <div className="sidebar-outside">
          <button
            type="button"
            title={`지금 문서는 이 폴더 밖에 있어요. 그 문서의 폴더를 열어요: ${active.dir}`}
            onClick={() => api.setWorkspace(active.dir)}
          >
            <Icon name="folder-open" />
            <span className="sidebar-name">‘{active.name}’ 폴더 열기</span>
          </button>
        </div>
      )}
      {github && (
        <div className="sidebar-github" title={`${github.repo} (${github.branch})`}>
          <span className="sidebar-github-repo">GitHub · {github.repo}</span>
          <HeadButton icon="arrow-down-tray" label={`GitHub에서 내려받기 (${github.repo})`} onClick={() => api.github.run("download")} />
          <HeadButton icon="arrow-up-tray" label={`GitHub에 올리기 (${github.repo})`} onClick={() => api.github.run("upload")} />
        </div>
      )}
      {menu && <PopupMenu menu={menu} onClose={closeMenu} />}
    </>
  );
};

const Sidebar = () => {
  const [state, setState] = useState(null);
  useEffect(() => {
    api.onState(setState);
    api.ready();
  }, []);
  return (
    <nav className={["sidebar", state?.overlay && "is-overlay"].filter(Boolean).join(" ")} aria-label="문서 목록">
      {state && (state.workspace ? <Workspace key={state.workspace.dir} state={state} /> : <Welcome state={state} />)}
      <ResizeHandle />
    </nav>
  );
};

export default Sidebar;
