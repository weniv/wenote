import { useEffect, useMemo, useRef, useState } from "react";
import { filterDocuments, nameOf } from "./noteLinks";

const api = typeof window !== "undefined" ? window.wenote : null;
const MAX_SHOWN = 60;

/**
 * 빠르게 열기 (파일 → 빠르게 열기, Ctrl+Shift+P)와 노트 링크 고르기 (슬래시 '페이지 링크', [[).
 * 작업 폴더(없으면 지금 문서의 폴더) 아래 문서를 이름·경로로 찾는다. ↑↓로 고르고 Enter, Esc로 닫는다.
 * @param {{ mode: "open"|"link", onPick: (file: { path: string, rel: string }) => void, onClose: () => void }} props
 */
const QuickOpenDialog = ({ mode, onPick, onClose }) => {
  const [list, setList] = useState(null);
  const [query, setQuery] = useState("");
  const [index, setIndex] = useState(0);
  const inputRef = useRef(null);
  const listRef = useRef(null);
  useEffect(() => {
    let stale = false;
    api.listDocuments().then((result) => {
      if (!stale) setList(result || { files: [] });
    });
    // 메뉴로 열면 바깥 틀이 메뉴를 닫으며 문서 화면(편집기)에 초점을 돌려준다. 그 뒤에도 찾기 칸에 있게 한 번 더 잡는다
    const focus = () => document.activeElement !== inputRef.current && inputRef.current?.focus();
    const timers = [setTimeout(focus, 0), setTimeout(focus, 150)];
    return () => {
      stale = true;
      timers.forEach(clearTimeout);
    };
  }, []);
  const files = useMemo(() => (list?.files ? filterDocuments(list.files, query).slice(0, MAX_SHOWN) : []), [list, query]);
  useEffect(() => setIndex(0), [query]);
  useEffect(() => {
    listRef.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
  }, [index]);

  const pick = (file) => file && onPick(file);
  const title = mode === "link" ? "노트 링크 넣기" : "빠르게 열기";
  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="dialog recovery-dialog quick-open" role="dialog" aria-modal="true" aria-labelledby="quick-open-title">
        <h2 id="quick-open-title">{title}</h2>
        <input
          ref={inputRef}
          type="text"
          value={query}
          placeholder={list?.root ? `${list.rootName}에서 문서 이름으로 찾기` : "문서 이름으로 찾기"}
          aria-label={title}
          role="combobox"
          aria-expanded="true"
          aria-controls="quick-open-list"
          aria-activedescendant={files[index] ? `quick-open-${index}` : undefined}
          autoFocus
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            if (event.key === "ArrowDown") setIndex((current) => Math.min(files.length - 1, current + 1));
            else if (event.key === "ArrowUp") setIndex((current) => Math.max(0, current - 1));
            else if (event.key === "Enter") pick(files[index]);
            else if (event.key === "Escape") onClose();
            else return;
            event.preventDefault();
          }}
        />
        <ul id="quick-open-list" ref={listRef} className="quick-open-list" role="listbox" aria-label="문서">
          {!list && <li className="quick-open-note">문서를 읽는 중…</li>}
          {list && !list.root && <li className="quick-open-note">폴더를 열거나 문서를 저장하면 그 폴더의 문서를 찾을 수 있어요.</li>}
          {list?.root && !files.length && <li className="quick-open-note">맞는 문서가 없어요.</li>}
          {files.map((file, at) => (
            <li
              key={file.path}
              id={`quick-open-${at}`}
              role="option"
              aria-selected={at === index}
              className={at === index ? "is-active" : undefined}
              onMouseEnter={() => setIndex(at)}
              onMouseDown={(event) => {
                event.preventDefault();
                pick(file);
              }}
            >
              <span className="quick-open-name">{nameOf(file.rel)}</span>
              <span className="quick-open-dir">{file.rel.includes("/") ? file.rel.slice(0, file.rel.lastIndexOf("/")) : ""}</span>
            </li>
          ))}
          {list?.truncated && <li className="quick-open-note">문서가 많아 앞의 일부만 찾아요.</li>}
        </ul>
      </div>
    </div>
  );
};

export default QuickOpenDialog;
