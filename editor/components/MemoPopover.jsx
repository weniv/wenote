"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import classNames from "classnames";
import { useEditorState } from "@tiptap/react";
import { checkMemoPin, isMemoPinCode, isOwnMemo, listMemos, makeMemoPin } from "../lib/memos";
import { IconOrText } from "./EditorIcon";
import MemoPinField from "./MemoPinField";
import { useEditorNotify } from "./host";
import styles from "./EditorOverlays.module.scss";
import { chooseSide, visibleLimits } from "./menuPlace";

// 답장 머리글의 때: 고친 답장은 '고침'을 붙인다
const replyWhen = (reply) => (reply.edited ? `고침 ${reply.edited}` : reply.date);

/**
 * 메모 카드: 메모를 단 글자(밑줄 친 노란 글자)를 누르면 그 아래에 메모를 보이고, 고치거나 지울 수 있다.
 * 목록(데스크톱 앱의 오른쪽 패널)에서 고르면 editor.emit("wenote:show-memo", id)로 연다.
 * 답장(memos.js replies)이 있으면 메모 아래에 쓴 순서로 보인다. replies를 켜면(위룸) 답장을 쓰고 고치고 지울 수 있다.
 * ownOnly를 켜면(위룸 회원) 메모·답장의 '고치기'는 쓴 사람(me = { id, name }, 회원 번호 먼저)에게만 보인다. '지우기'는 누구에게나 보인다.
 * pinMode를 켜면(위룸 공개 편집의 방문자) 방문자가 비밀번호로 쓴 메모·답장만 비밀번호 4자리를 넣고 고치거나 지운다.
 * 회원 메모·비밀번호 없는 옛 메모는 고치지도 지우지도 못한다 (2026-11-19 요청: 방문자 댓글은 비밀번호, 페이지 소유자는 지울 수 있다).
 */
const MemoPopover = ({ editor, surfaceRef, replies: canReply = false, ownOnly = false, me = null, pinMode = false }) => {
  const [active, setActive] = useState(null);
  const [draft, setDraft] = useState(null);
  // 쓰는 중인 답장, 고치는 중인 답장 { id, text }
  const [replyDraft, setReplyDraft] = useState("");
  const [replyEdit, setReplyEdit] = useState(null);
  // 방문자: 답장에 붙일 비밀번호, 비밀번호를 묻는 중 { key, pin, run, code, error, checking }, 이번에 맞힌 메모·답장
  const [replyPin, setReplyPin] = useState("");
  const [pinAsk, setPinAsk] = useState(null);
  const [unlocked, setUnlocked] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const lastIdRef = useRef(null);
  const cardRef = useRef(null);
  // 그려진 창 높이 (위·아래 어디에 열지 정할 때 쓴다)
  const [height, setHeight] = useState(0);
  const notify = useEditorNotify();
  const memos = useEditorState({ editor, selector: ({ editor: current }) => (current ? listMemos(current.state.doc) : []) });

  useEffect(() => {
    if (!editor) return undefined;
    const open = (id) => {
      const anchor = editor.view.dom.querySelector(`[data-memo="${CSS.escape(id)}"]`);
      setDraft(null);
      setReplyEdit(null);
      setPinAsk(null);
      // 다른 메모를 열면 쓰던 답장을 비운다 (같은 메모를 다시 열면 그대로 둔다)
      if (lastIdRef.current !== id) {
        setReplyDraft("");
        setReplyPin("");
      }
      lastIdRef.current = id;
      setActive(anchor ? { id } : null);
    };
    const onClick = (event) => {
      const anchor = event.target instanceof Element ? event.target.closest("[data-memo]") : null;
      if (anchor && editor.view.dom.contains(anchor)) open(anchor.getAttribute("data-memo"));
      else setActive(null);
    };
    const onDown = (event) => {
      if (cardRef.current?.contains(event.target)) return;
      if (event.target instanceof Element && event.target.closest("[data-memo]")) return;
      setActive(null);
    };
    editor.view.dom.addEventListener("click", onClick);
    document.addEventListener("mousedown", onDown);
    editor.on("wenote:show-memo", open);
    return () => {
      editor.view.dom.removeEventListener("click", onClick);
      document.removeEventListener("mousedown", onDown);
      editor.off("wenote:show-memo", open);
    };
  }, [editor]);

  useLayoutEffect(() => {
    const measured = cardRef.current?.offsetHeight || 0;
    if (Math.abs(measured - height) > 1) setHeight(measured);
  });

  if (!active || !surfaceRef.current) return null;
  const memo = memos.find((item) => item.id === active.id);
  const anchors = [...editor.view.dom.querySelectorAll(`[data-memo="${CSS.escape(active.id)}"]`)];
  if (!memo || !anchors.length) return null;
  const surface = surfaceRef.current.getBoundingClientRect();
  const last = anchors[anchors.length - 1].getBoundingClientRect();
  const first = anchors[0].getBoundingClientRect();
  const left = Math.max(0, Math.min(first.left - surface.left, surface.width - 320));
  // 메모 글 아래에 열되, 화면 아래쪽이라 자리가 모자라면 위로 연다 (전에는 늘 아래라 [고치기]·[지우기]·[저장]이
  // 상태 줄 밑·화면 밖에 들어갔다, 10/28 실사용 점검). 높이를 재기 전에는 어림값으로 정한다
  const cardHeight = height || (draft === null ? 140 : 210) + (memo.replies?.length || 0) * 60 + (canReply ? 90 : 0);
  const above = chooseSide({ anchorTop: first.top, anchorBottom: last.bottom, height: cardHeight, ...visibleLimits(surfaceRef.current) }) === "above";
  const place = above ? { top: first.top - surface.top - 8, left, transform: "translateY(-100%)" } : { top: last.bottom - surface.top + 8, left };

  const close = () => {
    setActive(null);
    editor.view.focus();
  };
  // 내용이 사라진 빈 메모도 고치면 내용을 새로 넣는다 (memos.js updateMemo). 저장하지 못하면 고치던 글을 그대로 둔다
  const save = () => {
    if (!draft.trim()) return;
    if (!editor.isEditable || !editor.commands.updateMemo(memo.id, draft)) {
      notify("메모를 저장하지 못했어요. 다시 시도해 주세요.", "error");
      return;
    }
    setDraft(null);
  };
  const remove = () => {
    editor.commands.removeMemo(memo.id);
    close();
  };
  const editable = editor.isEditable;
  // 고칠 수 있는·지울 수 있는 메모·답장 (둘 다 끄면 전처럼 모두)
  const canRevise = (item) => (pinMode ? Boolean(item.pin) : !ownOnly || isOwnMemo(item, me));
  const canRemove = (item) => (pinMode ? Boolean(item.pin) : true);
  const memoKey = `m:${memo.id}`;
  const replyKey = (reply) => `r:${memo.id}#${reply.id}`;
  // 방문자 메모는 비밀번호를 맞힌 뒤에 고치고 지운다 (한 번 맞히면 이 창을 연 동안 다시 묻지 않는다)
  const withPin = (key, item, run) => {
    if (!pinMode || unlocked.has(key)) run();
    else setPinAsk({ key, pin: item.pin, run, code: "", error: "", checking: false });
  };
  const confirmPin = async () => {
    if (!pinAsk || pinAsk.checking || !isMemoPinCode(pinAsk.code)) return;
    const asked = pinAsk;
    setPinAsk({ ...asked, checking: true, error: "" });
    const ok = await checkMemoPin(asked.pin, asked.code);
    if (!ok) {
      setPinAsk({ ...asked, code: "", checking: false, error: "비밀번호가 맞지 않아요." });
      return;
    }
    setUnlocked((was) => new Set(was).add(asked.key));
    setPinAsk(null);
    asked.run();
  };
  const pinPrompt = (key) =>
    pinAsk?.key === key && (
      <div className={styles.memoForm}>
        <MemoPinField
          autoFocus
          value={pinAsk.code}
          onChange={(code) => setPinAsk((was) => was && { ...was, code, error: "" })}
          onEnter={confirmPin}
          error={pinAsk.error}
          label="쓸 때 정한 비밀번호 4자리"
        />
        <div className={styles.memoActions}>
          <button type="button" className={styles.memoCancel} onClick={() => setPinAsk(null)}>
            취소
          </button>
          <button type="button" className={styles.inlineSubmit} onClick={confirmPin} disabled={!isMemoPinCode(pinAsk.code) || pinAsk.checking}>
            확인
          </button>
        </div>
      </div>
    );
  const replyReady = Boolean(replyDraft.trim()) && (!pinMode || isMemoPinCode(replyPin));
  const sendReply = async () => {
    if (!replyReady || busy) return;
    let owner = {};
    if (pinMode) {
      setBusy(true);
      try {
        owner = { pin: await makeMemoPin(replyPin) };
      } finally {
        setBusy(false);
      }
    }
    if (!editable || !editor.commands.addMemoReply(memo.id, replyDraft, undefined, owner)) {
      notify("답장을 저장하지 못했어요. 다시 시도해 주세요.", "error");
      return;
    }
    setReplyDraft("");
    setReplyPin("");
  };
  const saveReply = () => {
    if (!replyEdit?.text.trim()) return;
    if (!editable || !editor.commands.updateMemoReply(memo.id, replyEdit.id, replyEdit.text)) {
      notify("답장을 저장하지 못했어요. 다시 시도해 주세요.", "error");
      return;
    }
    setReplyEdit(null);
  };
  // Enter로 보내고 Shift+Enter로 줄을 바꾼다 (한글 조합 중 Enter는 글자를 마치는 것이라 보내지 않는다)
  const onEnter = (send) => (event) => {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      send();
    }
  };
  const onEscape = (event) => {
    if (event.key !== "Escape") return;
    if (pinAsk) setPinAsk(null);
    else if (replyEdit) setReplyEdit(null);
    else if (draft !== null) setDraft(null);
    else close();
  };

  return (
    <div
      ref={cardRef}
      className={classNames(styles.popover, styles.memoCard)}
      style={place}
      role="dialog"
      aria-label="메모"
      onKeyDown={onEscape}
    >
      <div className={styles.memoHead}>
        <span className={styles.memoTitle}>
          <IconOrText value="hero:chat-bubble-left-ellipsis" />
          {memo.author || "메모"}
        </span>
        {/* 고친 메모는 고친 사람·시각을 함께 보인다 */}
        {(memo.date || memo.edited) && (
          <span className={styles.memoDate}>
            {memo.edited ? `${memo.editedBy ? `${memo.editedBy} ` : ""}고침 ${memo.edited}` : memo.date}
          </span>
        )}
      </div>
      {draft === null ? (
        <>
          <p className={styles.memoText}>{memo.text || "메모 내용이 비어 있어요."}</p>
          {pinAsk?.key === memoKey
            ? pinPrompt(memoKey)
            : (canRevise(memo) || canRemove(memo)) && (
                <div className={styles.memoActions}>
                  {canRevise(memo) && (
                    <button type="button" className={styles.memoCancel} onClick={() => withPin(memoKey, memo, () => setDraft(memo.text))}>
                      고치기
                    </button>
                  )}
                  {canRemove(memo) && (
                    <button type="button" className={classNames(styles.memoCancel, styles.danger)} onClick={() => withPin(memoKey, memo, remove)}>
                      지우기
                    </button>
                  )}
                </div>
              )}
        </>
      ) : (
        <div className={styles.memoForm}>
          <textarea
            autoFocus
            className={styles.memoInput}
            value={draft}
            rows={3}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={onEnter(save)}
            aria-label="메모 고치기"
          />
          <div className={styles.memoActions}>
            <button type="button" className={styles.memoCancel} onClick={() => setDraft(null)}>
              취소
            </button>
            <button type="button" className={styles.inlineSubmit} onClick={save} disabled={!draft.trim()}>
              저장
            </button>
          </div>
        </div>
      )}
      {memo.replies?.length > 0 && (
        <ol className={styles.memoReplies} aria-label="답장">
          {memo.replies.map((reply) => (
            <li key={reply.id} className={styles.memoReply}>
              <div className={styles.memoReplyHead}>
                <span className={styles.memoReplyAuthor}>{reply.author || "답장"}</span>
                <span className={styles.memoDate}>{replyWhen(reply)}</span>
                {canReply && editable && replyEdit?.id !== reply.id && pinAsk?.key !== replyKey(reply) && (canRevise(reply) || canRemove(reply)) && (
                  <span className={styles.memoReplyTools}>
                    {canRevise(reply) && (
                      <button
                        type="button"
                        className={styles.memoReplyTool}
                        onClick={() => withPin(replyKey(reply), reply, () => setReplyEdit({ id: reply.id, text: reply.text }))}
                      >
                        고치기
                      </button>
                    )}
                    {canRemove(reply) && (
                      <button
                        type="button"
                        className={classNames(styles.memoReplyTool, styles.danger)}
                        onClick={() => withPin(replyKey(reply), reply, () => editor.commands.removeMemoReply(memo.id, reply.id))}
                      >
                        지우기
                      </button>
                    )}
                  </span>
                )}
              </div>
              {pinPrompt(replyKey(reply))}
              {replyEdit?.id === reply.id ? (
                <div className={styles.memoForm}>
                  <textarea
                    autoFocus
                    className={classNames(styles.memoInput, styles.memoReplyInput)}
                    value={replyEdit.text}
                    rows={2}
                    onChange={(event) => setReplyEdit({ id: reply.id, text: event.target.value })}
                    onKeyDown={onEnter(saveReply)}
                    aria-label="답장 고치기"
                  />
                  <div className={styles.memoActions}>
                    <button type="button" className={styles.memoCancel} onClick={() => setReplyEdit(null)}>
                      취소
                    </button>
                    <button type="button" className={styles.inlineSubmit} onClick={saveReply} disabled={!replyEdit.text.trim()}>
                      저장
                    </button>
                  </div>
                </div>
              ) : (
                <p className={styles.memoReplyText}>{reply.text}</p>
              )}
            </li>
          ))}
        </ol>
      )}
      {/* 비밀번호를 묻는 동안에는 답장 칸(답장 비밀번호)을 숨겨 어느 칸인지 헷갈리지 않게 한다 */}
      {canReply && editable && draft === null && !pinAsk && (
        <div className={classNames(styles.memoForm, styles.memoReplyForm)}>
          <textarea
            className={classNames(styles.memoInput, styles.memoReplyInput)}
            value={replyDraft}
            rows={2}
            placeholder="답장 쓰기"
            onChange={(event) => setReplyDraft(event.target.value)}
            onKeyDown={onEnter(sendReply)}
            aria-label="답장 쓰기"
          />
          {pinMode && <MemoPinField value={replyPin} onChange={setReplyPin} onEnter={sendReply} label="비밀번호 4자리 (고치거나 지울 때 써요)" />}
          <div className={styles.memoActions}>
            <button type="button" className={styles.inlineSubmit} onClick={sendReply} disabled={!replyReady || busy}>
              답장
            </button>
          </div>
        </div>
      )}
    </div>
  );
};

export default MemoPopover;
