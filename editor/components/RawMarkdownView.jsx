"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import classNames from "classnames";
import { NodeViewWrapper, useEditorState } from "@tiptap/react";
import { renderRawPreview } from "./host";
import { frontmatterHtml } from "../lib/frontmatter";
import { rawLockOf } from "../lib/rawLock";
import { htmlCommentText } from "../lib/markdownBlocks";
import { searchKey } from "../lib/search";
import styles from "./ContentEditor.module.scss";

/** 글(text)의 [start, end) 자리들을 찾기 칠하기(span.search-match)로 감싼 조각들. offset만큼 앞에서 잘린 글이면 자리를 옮긴다 */
const markRanges = (text, ranges, offset = 0) => {
  const parts = [];
  let last = 0;
  ranges.forEach(({ start, end, current }) => {
    const from = Math.max(start - offset, last);
    const to = Math.min(end - offset, text.length);
    if (to <= from) return;
    if (from > last) parts.push(text.slice(last, from));
    parts.push(
      // <mark>는 본문 서식(MDRenderer)의 색·여백이 붙어 자리가 어긋나므로 span으로 칠한다
      <span key={`${from}-${to}`} className={current ? "search-match search-match-current" : "search-match"}>
        {text.slice(from, to)}
      </span>
    );
    last = to;
  });
  parts.push(text.slice(last));
  return parts;
};

// 미리보기(공개 화면 모양) 안에서 찾은 글자 칠하기: CSS Custom Highlight API로 문서는 건드리지 않고 칠한다.
// 블록마다 찾은 자리를 모아 두었다가 전체를 한 번에 다시 등록한다 (지원하지 않는 브라우저는 블록 테두리만 보인다).
const previewRanges = new Map();
const repaintPreviewHighlights = () => {
  const HighlightClass = typeof window === "undefined" ? undefined : window.Highlight;
  if (typeof CSS === "undefined" || !CSS.highlights || !HighlightClass) return;
  const all = [...previewRanges.values()];
  const normal = all.flatMap((entry) => entry.normal);
  const current = all.flatMap((entry) => entry.current);
  if (normal.length) CSS.highlights.set("wenote-search", new HighlightClass(...normal));
  else CSS.highlights.delete("wenote-search");
  if (current.length) CSS.highlights.set("wenote-search-current", new HighlightClass(...current));
  else CSS.highlights.delete("wenote-search-current");
};

/** element 안 글자에서 words(찾은 글)가 나오는 자리들의 Range (대소문자 무시) */
const rangesOf = (element, words) => {
  const ranges = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const nodes = [];
  let text = "";
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    nodes.push({ node, start: text.length });
    text += node.nodeValue;
  }
  const lower = text.toLocaleLowerCase();
  const locate = (offset) => {
    let index = nodes.length - 1;
    while (index > 0 && nodes[index].start > offset) index -= 1;
    return { node: nodes[index].node, offset: offset - nodes[index].start };
  };
  words.forEach((word) => {
    const needle = word.toLocaleLowerCase();
    if (!needle.trim() || lower.length !== text.length) return;
    for (let at = lower.indexOf(needle); at >= 0; at = lower.indexOf(needle, at + needle.length)) {
      const start = locate(at);
      const end = locate(at + needle.length);
      const range = document.createRange();
      range.setStart(start.node, start.offset);
      range.setEnd(end.node, end.offset);
      ranges.push(range);
    }
  });
  return ranges;
};

// 원문 블록 편집 화면: 위지위그로 옮길 수 없는 마크다운을 평소에는 공개 화면처럼 보여주고,
// "원문 고치기"(또는 두 번 누르기)를 하면 원문 그대로 고칠 수 있게 한다.
const RawMarkdownView = ({ node, updateAttributes, deleteNode, editor, selected, getPos }) => {
  const textareaRef = useRef(null);
  const { source, kind } = node.attrs;
  // 함께 쓰는 문서: 다른 사람이 이 블록을 고치는 중이면 그 사람 이름 (lib/rawLock.js)
  const lock = rawLockOf(editor);
  const posOf = () => (typeof getPos === "function" ? getPos() : null);
  const [holder, setHolder] = useState(null);
  useEffect(() => {
    if (!lock) return undefined;
    const update = () => {
      const pos = posOf();
      setHolder(typeof pos === "number" ? lock.holderOf(editor, pos) : null);
    };
    update();
    return lock.subscribe(update);
    // getPos는 그릴 때마다 새로 오지만 같은 블록을 가리킨다. 노드가 바뀌면(위에 글이 들어옴) 다시 잰다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lock, editor, node]);
  const lockedByOther = Boolean(holder);
  // HTML 주석(<!-- 캡처: … -->)은 화면에 보이지 않아 늘 원문 입력란이 펼쳐져 있었다. 주석 글을 옅게 보여 주고 두 번 눌러 고친다.
  const comment = useMemo(() => htmlCommentText(source), [source]);
  // 홀로 선 <br>(빈 줄 띄우기)도 미리 볼 것이 거의 없어 빈 상자처럼 보였다. "빈 줄" 표시로 보여 준다.
  const lineBreaks = useMemo(() => (/^(?:<br\s*\/?>\s*)+$/i.test(source.trim()) ? source.match(/<br/gi).length : 0), [source]);
  // 원문 블록이 화면에서 어떻게 보이는지 공개 화면과 같은 렌더러로 보여준다.
  // 문서 머리 정보(frontmatter)는 미리보기·내보내기와 같은 속성 목록으로 보여 준다 (렌더러는 구분선과 큰 제목으로 그린다)
  const previewHtml = useMemo(
    () => (kind === "frontmatter" ? frontmatterHtml(source) : comment !== null || lineBreaks ? "" : renderRawPreview(source)),
    [kind, source, comment, lineBreaks]
  );
  // 화면에 보이는 것이 없는 블록은 처음부터 원문을 펼친다
  const hasPreview = previewHtml.trim() !== "" || comment !== null || lineBreaks > 0;
  const [isEditing, setIsEditing] = useState(!hasPreview);
  // 내가 고치는 동안만 잠근다: 원문 입력란을 닫거나 블록이 사라지면 놓는다
  useEffect(() => {
    if (!lock || !isEditing) return undefined;
    return () => lock.release(editor, posOf());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lock, isEditing, editor]);
  // 찾기(search.js)가 이 블록 원문에서 찾은 자리들 [{ start, end, current }]. 원문 입력란·주석 글 위에 칠한다.
  const found = useEditorState({
    editor,
    selector: ({ editor: current }) => {
      const state = current ? searchKey.getState(current.state) : null;
      if (!state?.matches?.length || typeof getPos !== "function") return [];
      const pos = getPos();
      return state.matches
        .map((match, index) => (match.raw && match.from === pos ? { ...match.raw, current: index === state.index } : null))
        .filter(Boolean);
    },
  });

  // 미리보기만 보이는 블록: 찾은 글이 미리보기에도 나오면 칠한다 (원문 글자 그대로인 부분만)
  const previewRef = useRef(null);
  const blockId = useRef(Symbol("raw-block")).current;
  const showPreview = hasPreview && comment === null && !lineBreaks;
  useEffect(() => {
    const element = previewRef.current;
    if (!element || !found?.length || isEditing) {
      if (previewRanges.delete(blockId)) repaintPreviewHighlights();
      return undefined;
    }
    const words = (current) => [...new Set(found.filter((item) => item.current === current).map((item) => source.slice(item.start, item.end)))];
    previewRanges.set(blockId, { normal: rangesOf(element, words(false)), current: rangesOf(element, words(true)) });
    repaintPreviewHighlights();
    return () => {
      previewRanges.delete(blockId);
      repaintPreviewHighlights();
    };
  }, [found, isEditing, source, previewHtml, blockId]);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    // 입력창은 비제어로 둔다. 제어 컴포넌트는 노드 갱신이 늦게 돌아올 때 값을 되돌렸다가 다시 넣어 커서가 끝으로 튄다.
    // 입력 중이 아닐 때 밖에서 바뀐 원문(편집기 되돌리기 등)만 반영한다.
    if (textarea.value !== source && document.activeElement !== textarea) textarea.value = source;
    textarea.style.height = "auto";
    textarea.style.height = `${textarea.scrollHeight + 2}px`;
  }, [source, isEditing]);
  const startEditing = () => {
    if (!editor.isEditable) return;
    const pos = posOf();
    if (lock && typeof pos === "number" && !lock.claim(editor, pos)) {
      setHolder(lock.holderOf(editor, pos));
      return;
    }
    setIsEditing(true);
    // 커서는 원문 끝에 둔다
    requestAnimationFrame(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      textarea.focus();
      textarea.setSelectionRange(textarea.value.length, textarea.value.length);
    });
  };

  // 키보드로 고치기: 블록을 고른 채 Enter를 누르면 원문 입력란을 연다 (editorExtensions.js RawMarkdown의 Enter)
  useEffect(() => {
    const open = ({ pos }) => {
      if (typeof getPos === "function" && getPos() === pos) startEditing();
    };
    editor.on("wenote:raw-edit", open);
    return () => editor.off("wenote:raw-edit", open);
    // startEditing은 그릴 때마다 새로 만들어지지만 하는 일은 같다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, getPos]);

  // 입력란에서 Esc: 원문 입력란을 닫고(미리보기가 있으면) 그 블록을 고른 채 편집기로 돌아간다
  const finishEditing = () => {
    if (hasPreview) setIsEditing(false);
    const pos = typeof getPos === "function" ? getPos() : null;
    if (typeof pos === "number") editor.chain().focus().setNodeSelection(pos).run();
    else editor.view.focus();
  };

  return (
    <NodeViewWrapper
      className={classNames(styles.rawBlock, {
        [styles.rawEditing]: isEditing,
        [styles.rawSelected]: selected,
        [styles.rawLocked]: lockedByOther,
      })}
      contentEditable={false}
      data-drag-handle=""
      onDoubleClick={isEditing || lockedByOther ? undefined : startEditing}
    >
      <div className={styles.rawHeader}>
        <span className={styles.rawLabel}>
          {comment !== null ? "주석 · 공개 화면에 보이지 않아요" : `원문 블록 · ${kind}`}
          {lockedByOther && ` · ${holder} 님이 고치는 중`}
        </span>
        {editor.isEditable && hasPreview && !(lockedByOther && !isEditing) && (
          <button
            type="button"
            className={styles.rawToggle}
            onClick={() => (isEditing ? setIsEditing(false) : startEditing())}
          >
            {isEditing ? "원문 닫기" : "원문 고치기"}
          </button>
        )}
        {editor.isEditable && (
          <button type="button" className={styles.rawDelete} onClick={deleteNode} aria-label="원문 블록 삭제">
            삭제
          </button>
        )}
      </div>
      {isEditing && found?.length > 0 && (
        // 찾은 자리를 입력란 위에 칠한다 (입력란과 같은 글꼴·여백으로 같은 글을 투명하게 겹친다)
        <div className={styles.rawHighlightsWrap} aria-hidden="true">
          <div className={classNames(styles.rawTextarea, styles.rawHighlights)}>{markRanges(source, found)}</div>
        </div>
      )}
      {isEditing && (
        <textarea
          ref={textareaRef}
          className={styles.rawTextarea}
          defaultValue={source}
          spellCheck={false}
          placeholder={"마크다운 원문을 그대로 적습니다. 블록으로 바꾸지 않고 적은 그대로 저장합니다.\n예: <details> 같은 HTML, 각주([^1]), 위니북스 지시문(:::)"}
          readOnly={!editor.isEditable || lockedByOther}
          // 함께 쓰는 문서: 입력란에 글자 커서가 있는 동안만 잠근다 (다른 블록으로 옮기거나 떠나면 놓는다)
          onFocus={() => {
            const pos = posOf();
            if (lock && typeof pos === "number" && !lock.claim(editor, pos)) setHolder(lock.holderOf(editor, pos));
          }}
          onBlur={() => lock?.release(editor, posOf())}
          onChange={(event) => !lockedByOther && updateAttributes({ source: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === "Escape" && !event.nativeEvent.isComposing) {
              event.preventDefault();
              finishEditing();
            }
          }}
          aria-label={`원문 블록 (${kind})`}
        />
      )}
      {comment !== null && !isEditing && (
        <div className={styles.rawComment}>
          <span className={styles.rawCommentMark} aria-hidden="true">
            주석
          </span>
          {comment ? (found?.length ? markRanges(comment, found, source.indexOf(comment)) : comment) : "(빈 주석)"}
        </div>
      )}
      {lineBreaks > 0 && !isEditing && (
        <div className={styles.rawComment}>
          <span className={styles.rawCommentMark} aria-hidden="true">
            빈 줄
          </span>
          {`<br> ${lineBreaks}개 (줄 띄우기)`}
        </div>
      )}
      {showPreview && (
        <div
          ref={previewRef}
          className={`book-markdown ${styles.rawPreview}`}
          dangerouslySetInnerHTML={{ __html: previewHtml }}
        />
      )}
    </NodeViewWrapper>
  );
};

export default RawMarkdownView;
