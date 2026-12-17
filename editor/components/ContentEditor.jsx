"use client";

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import classNames from "classnames";
import { EditorContent, ReactNodeViewRenderer, useEditor, useEditorState } from "@tiptap/react";
import { EditorState, TextSelection } from "@tiptap/pm/state";
import { Fragment, Slice } from "@tiptap/pm/model";
import { createTable } from "@tiptap/extension-table";
import { isInTable } from "@tiptap/pm/tables";
import { closeHistory } from "@tiptap/pm/history";
import "./ContentEditor.scss";
import { codeFontClass, uploadEditorImage, useEditorDarkMode, useEditorNotify } from "./host";
import { createEditorExtensions, getMarkdownManager } from "../lib/editorExtensions";
import { editorDocToMarkdown, markdownToEditorDoc, markdownToLoadedDoc, rekeyBaseline } from "../lib/markdownBlocks";
import { createExternalHistory, externalChangeTransaction } from "../lib/externalChanges";
import { markdownOffsetForPosition, positionForMarkdownOffset } from "../lib/viewPosition";
import { caretClientTop, isOnScreen, scrollAround } from "./textareaCaret";
import { markdownKeyEdit } from "../lib/markdownKeys";

const IS_MAC = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || "");

/**
 * 입력란의 from~to를 text로 바꾸고 고른 범위를 옮긴다. 편집 명령(insertText)으로 바꿔 입력란의 되돌리기에 남고 onChange가 받는다.
 * 편집 명령이 없는 브라우저는 setRangeText 뒤 input 이벤트를 보낸다 (그때는 되돌리기에 남지 않는다).
 */
const applyTextareaEdit = (area, edit) => {
  area.setSelectionRange(edit.from, edit.to);
  let done = false;
  try {
    done = edit.text ? document.execCommand("insertText", false, edit.text) : edit.from === edit.to || document.execCommand("delete");
  } catch {
    done = false;
  }
  if (!done) {
    area.setRangeText(edit.text, edit.from, edit.to, "end");
    area.dispatchEvent(new Event("input", { bubbles: true }));
  }
  area.setSelectionRange(edit.selectionStart, edit.selectionEnd);
};
import { blockItemsFor } from "../lib/blockCatalog";
import { isContentCard } from "../lib/contentCards";
import { equalColumnWidths } from "../lib/tableWidths";
import { clearLocalDraft, readLocalDraft, writeLocalDraft } from "../lib/localDrafts";
import { UploadTargets, createEditorImageTarget, mapMarkdownUploadRange } from "../lib/imageUploadTarget";
import { lastVisibleBlock, lineAtEnd } from "../lib/endClick";
import { clipboardText, listPasteLines, markdownPasteOptions, markdownSlice, markdownTextOf, pasteLinesIntoList, plainTextOfEditorCopy, sliceHasTable } from "../lib/markdownClipboard";
import { filterPastedSlice } from "../lib/pasteFilters";
import { cleanPastedHtml, isEditorClipboardHtml, pastedBlankLines } from "../lib/pasteHtml";
import { remapPastedMemos } from "../lib/memos";
import { freshDraggedSlice } from "../lib/blockKeys";
import { attachRawLock } from "../lib/rawLock";
import { createBaselineRefresher } from "../lib/baselineRefresh";
import { isRemoteChange } from "../lib/remoteChanges";
import { AiPrompt, aiPromptKey, closeAiPrompt, openAiPrompt } from "../lib/aiPrompt";
import AiWriteBox from "./AiWriteBox";
import RawMarkdownView from "./RawMarkdownView";
import { createCodeBlockView } from "./codeBlockView";
import { createFloatingImageView } from "./floatingImageView";
import ImageMenu from "./ImageMenu";
import DirectiveImageBar from "./DirectiveImageBar";
import ImagePropertiesDialog from "./ImagePropertiesDialog";
import EditorToolbar from "./EditorToolbar";
import SlashMenu from "./SlashMenu";
import MentionMenu from "./MentionMenu";
import { measureScrollMargin, visibleLimits } from "./menuPlace";
import BlockHandle from "./BlockHandle";
import BlockSelectBox from "./BlockSelectBox";
import BlockSelectMarks from "./BlockSelectMarks";
import SelectionMenu from "./SelectionMenu";
import MemoPopover from "./MemoPopover";
import MemoMargin from "./MemoMargin";
import TableSizePicker from "./TableSizePicker";
import TableControls from "./TableControls";
import OverlayBoundary from "./OverlayBoundary";
import FindBar from "./FindBar";
import { createTextareaSearch } from "./textareaSearch";
import { searchCommands, searchStatus } from "../lib/search";
import styles from "./ContentEditor.module.scss";
import overlayStyles from "./EditorOverlays.module.scss";

/** 원문 입력란 뒤에 칠할 글: 찾은 자리만 <mark>로 감싼다. 마지막 줄바꿈도 높이를 갖도록 끝에 한 칸을 둔다. */
const renderTextMatches = (text, { matches, index }) => {
  const parts = [];
  let last = 0;
  matches.forEach((match, i) => {
    if (match.from > last) parts.push(text.slice(last, match.from));
    parts.push(
      <mark key={match.from} className={i === index ? "search-match search-match-current" : "search-match"}>
        {text.slice(match.from, match.to)}
      </mark>
    );
    last = match.to;
  });
  parts.push(`${text.slice(last)} `);
  return parts;
};

const MODES = [
  { value: "wysiwyg", label: "편집" },
  // short: 휴대폰 폭에서 보이는 짧은 이름 (서식 단추 자리를 넓힌다)
  { value: "markdown", label: "마크다운 원문", short: "원문" },
  { value: "preview", label: "미리보기" },
];

// 그림으로 넣는 형식: 어느 브라우저에서나 <img>로 그려지는 것만. HEIC·TIFF 같은 그림은 그대로 넣으면 깨진 그림으로 보였다.
const DRAWABLE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif", "image/svg+xml"]);
const isImageFile = (file) => DRAWABLE_TYPES.has(file.type) || (!file.type && /\.(jpe?g|png|webp|gif|svg)$/i.test(file.name));
// 그리지 못하는 그림 (HEIC·TIFF·BMP 등): 파일 올리기가 있으면 첨부 파일로, 없으면 바꿔 올리라고 알린다
const isOtherImage = (file) => !isImageFile(file) && (file.type.startsWith("image/") || (!file.type && /\.(heic|heif|tiff?|bmp|avif)$/i.test(file.name)));
const UNDRAWABLE_IMAGE = "이 형식의 그림은 넣을 수 없어요. JPG·PNG로 바꿔 올려 주세요.";
// 같은 그림이 두 번 든 클립보드가 있다 (프로그램에 따라 그림 하나를 복사해도 같은 파일이 둘 들어온다).
// 그대로 올리면 한 번 붙였는데 같은 그림이 두 장 들어갔다 (10/28 위룸 회의록). 이름·형식·크기가 같은 파일은 하나만 쓴다.
const withoutDuplicates = (files) => {
  const seen = new Set();
  return files.filter((file) => {
    const key = `${file.name}/${file.type}/${file.size}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};
const imageFilesOf = (dataTransfer) => withoutDuplicates(Array.from(dataTransfer?.files || []).filter(isImageFile));
// 그림이 아닌 파일 (PDF·HTML 등). 쓰는 곳이 파일 올리기를 줄 때만 받는다. SVG는 그림 올리기로 간다
// 그리지 못하는 그림(HEIC 등)도 파일 올리기가 있으면 첨부 파일로 넣는다
const otherFilesOf = (dataTransfer, uploadAttachment) =>
  uploadAttachment ? Array.from(dataTransfer?.files || []).filter((file) => !isImageFile(file)) : [];
// 넣지 않는 그림 (그리지 못하는 형식인데 파일 올리기가 없다)
const refusedImagesOf = (dataTransfer, uploadAttachment) => (uploadAttachment ? [] : Array.from(dataTransfer?.files || []).filter(isOtherImage));

/**
 * 교재·기술 블로그·게시판 공통 편집기 (Tiptap, 무료 오픈소스 구성)
 *
 * - 위지위그 편집이 기본이고, 마크다운 원문 편집과 미리보기를 함께 제공한다.
 * - 편집 화면은 공개 화면과 같은 본문 서식으로 그린다 (교재: BookMarkdown, 블로그·게시판: MDRenderer).
 * - 값은 항상 마크다운 문자열이다. 위지위그로 옮길 수 없는 문법은 "원문 블록"으로 보존한다.
 * - 이미지 붙여넣기·끌어놓기·툴바 버튼으로 업로드한다(uploadDomain: book | tech_blog | board).
 *
 * @param {object} props
 * @param {string} props.value 처음 불러올 마크다운 (resetKey가 바뀔 때 다시 불러온다)
 * @param {string|number} [props.resetKey] 외부에서 내용을 교체할 때 바꾸는 키 (예: 이력 복원)
 * @param {string} [props.baseValue] 저장된 본문. value가 저장하지 않은 내용일 때 준다 (예: 편집기를 새로 만들며 쓰던 글을 넘길 때).
 *   자동 보관은 이 본문과 다를 때 한다. 없으면 value가 저장된 본문이다.
 * @param {(markdown: string) => void} props.onChange 사용자가 고칠 때마다 마크다운을 전달
 * @param {"book"|"tech_blog"|"board"} props.uploadDomain
 * @param {(file: File, batch: {index: number}) => Promise<string|null>} [props.uploadFile]
 *   이미지 업로드 함수. index는 한 번에 고른 파일 내 순번(0부터)이며, 기존의 file만 받는 함수도 쓸 수 있다.
 *   교재는 교재 자산 경로를 돌려준다. null이면 해당 파일을 삽입하지 않는다.
 * @param {(file: File) => Promise<string|null>} [props.uploadAttachment]
 *   그림이 아닌 파일(PDF·SVG·HTML·압축 등) 올리기. 주면 슬래시 메뉴에 "파일"이 생기고 끌어놓기·붙여넣기로도 올린다.
 *   SVG는 그림으로, 나머지는 "📎 이름" 링크 한 줄로 넣는다. 받은 주소를 열었을 때 실행되지 않게 하는 것은 쓰는 곳(서버) 몫이다.
 * @param {(markdown: string) => React.ReactNode} props.renderPreview 공개 화면과 같은 렌더러
 * @param {boolean} [props.showPreview] 미리보기 탭을 보일지 (기본 true)
 * @param {boolean} [props.scrollToolbar] 서식 도구를 한 줄로 두고 넘치면 좌우로 이동할지 (기본 false)
 * @param {string} [props.placeholder]
 * @param {boolean} [props.siteBlocks] 홈페이지 블록(소개 상자·링크 버튼·하위 페이지 카드)을 쓴다 (위룸). 협업 서버 변환기도 같이 켜야 한다.
 * @param {number} [props.minHeight] 편집 영역 최소 높이(px, 서비스 rem 기준 10px=1rem). 없으면 480px.
 * @param {string|null} [props.draftKey] 브라우저 보관 키 (예: book-section-756). 원고를 다 불러온 뒤에 준다.
 *   편집하는 동안 본문을 브라우저에 보관하고, 다시 열 때 저장하지 않은 글이 있으면 불러올지 묻는다.
 * @param {string} [props.draftPlace] 보관 안내에 쓰는 보관 장소 이름. 데스크톱 앱은 "이 컴퓨터"처럼 바꾼다.
 * @param {boolean} [props.draftHint] 모드 막대 오른쪽에 자동 보관 안내를 보일지 (기본 true)
 * @param {{ current: object|null }} [props.controllerRef] 바깥에서 편집기를 조작하는 통로.
 *   current.flush(): 입력을 모으는 중인 변경을 바로 반영하고 지금 마크다운을 돌려준다 (Ctrl+S 저장 직전에 부른다).
 *   current.setMode("wysiwyg" | "markdown" | "preview"): 보기를 바꾼다. 이미지를 올리는 중이면 바꾸지 않는다.
 *   current.getMode(): 지금 보기
 *   current.getEditor(): Tiptap 편집기 (화면 장식 플러그인을 더할 때 등. 문서를 바꿀 때는 onChange 흐름을 따를 것)
 *   current.hasRecovery(): 보관본을 불러올지 묻는 중인지 (불러오기·버리기를 고르지 않았다)
 * @param {boolean} [props.tableWidths] 표 칸 너비를 끌어 정하게 할지 (기본 true). 마크다운이 아닌 문서로 저장하는 곳에서는 끈다.
 *   공개 화면이 표 너비 메모(<!-- wenote:table -->)를 읽지 않는 곳(위니버시티)에서도 끈다.
 * 아래 네 가지는 데스크톱·문서용 기능이다. 끄면 그 기능을 새로 쓰는 메뉴·슬래시 항목·단추·입력 규칙만 숨긴다.
 * 이미 문서에 든 것은 그대로 읽고 저장하므로(파서는 켜 둔다) 원문은 한 글자도 바뀌지 않는다. 기본은 모두 켜짐.
 * @param {boolean} [props.fontStyles] 서식 도구의 글꼴·크기 메뉴(컴퓨터 글꼴 불러오기 포함). <span style>로 저장된다.
 * @param {boolean} [props.memos] 메모 달기 (글자 선택 메뉴의 메모 단추, wenote:add-memo)
 * @param {(src: string) => Promise<{ uploader: string, uploadedAt?: string } | null>} [props.describeImage] 그림을 누가 언제 올렸는지 (그림 속성 창에 보인다)
 * @param {boolean} [props.floatingImages] 떠 있는 그림(도장·서명): 그림 메뉴의 글 앞·글 뒤(슬래시 메뉴는 '이미지'로 넣고 띄운다),
 *   그림 속성의 배치(글 앞으로·글 뒤로)와 mm·dpi. position:absolute로 저장되어 공개 화면 배치를 깨뜨리는 곳에서는 끈다.
 * @param {boolean} [props.arrows] 치는 대로 바뀌는 화살표 (-> → →)
 * @param {boolean} [props.htmlPreview] HTML 코드 블록 아래 미리보기와 보기 방식 단추 (기본 꺼짐)
 * @param {"auto"|"ask"} [props.htmlPreviewRemote] HTML 미리보기가 바깥 주소의 그림·서식을 여는 방식. "auto"(기본)는 저절로,
 *   "ask"는 사람이 [불러오기]를 누른 뒤에만 연다 (함께 쓰는 문서: 남이 써 둔 주소로 접속 정보가 저절로 나가지 않게)
 * @param {{ upload?: (file: File) => Promise<string>, listFiles?: () => Promise<{ url: string, file_name: string }[]> }} [props.chartTools] upload가 없으면 CSV를 올리지 않고 블록 글 안으로 가져온다
 *   그래프 블록(```chart): CSV 올리기·이 페이지에 올린 CSV 목록. 주면 슬래시 '그래프'와 그래프 그리기·도구 줄을 켠다 (기본 꺼짐)
 * @param {object} [props.codeRunner] 코드 블록 [실행] 단추를 붙일 실행기 (lib/codeRun.js의 모양). 없으면 단추도 없다(wenote 기본).
 *   결과는 화면에만 그리고 문서에는 남기지 않는다. 처음 그릴 때 준 것만 본다(같은 객체를 계속 줄 것).
 * @param {boolean} [props.editorShortcuts] 글 편집기에서 손에 익은 키를 켠다 (기본 꺼짐: 주지 않은 곳은 전과 같다).
 *   편집 보기: 취소선 Ctrl+Shift+X, ```js 를 치고 Enter로 코드 언어 정하기(방금 만든 코드 블록에서만).
 *   원문 보기: Tab·Shift+Tab 들여쓰기, Enter로 목록 잇기, Ctrl+B·I·K 감싸기, Alt+↑↓ 줄 옮기기 (Esc 다음 Tab은 입력란 밖으로).
 * @param {{ load: () => Promise<object[]>, onMention?: (person: object) => void }} [props.mentions] @ 멘션.
 *   주면 줄 처음·공백 뒤의 "@"가 사람 고르기를 열고, 고른 사람을 [@이름](#mention-번호) 링크로 넣는다 (lib/mentions.js, MentionMenu.jsx).
 *   load는 [{ id, name, hint?, avatar?, keywords? }]를 돌려준다. 바뀌면 목록을 다시 받으므로 쓰는 곳에서 고정한다(useMemo). 주지 않으면 "@"는 글자 그대로.
 * @param {boolean} [props.noteLinkTrigger] [[ 를 치면 onLinkPage로 노트를 골라 그 자리에 링크([제목](경로))를 글 안에 넣는다.
 *   이때 onLinkPage는 { insertLink, onCancel, inline: true }를 받는다. 고르지 않고 닫으면 onCancel을 불러 [[ 를 되돌린다.
 *   onLinkPage와 함께 준다. 주지 않으면 [[ 는 글자 그대로다 (위룸 등은 전처럼).
 * @param {boolean} [props.tabStop] 들여쓸 것이 없는 Tab·Shift+Tab(문단 등)도 편집기가 받아 초점이 밖으로 나가지 않게 한다.
 *   Esc 바로 다음 Tab은 편집기 밖으로 나간다(키보드로 나가는 길). 주지 않으면 홈페이지 블록 편집기(위룸)만 켠다.
 * @param {(href: string) => void} [props.onOpenLink] 링크 열기. 주면 문서 링크 블록(다른 .md 문서로 가는 링크 한 줄)은
 *   눌러서, 다른 링크는 Ctrl(Mac은 Cmd)+눌러서 연다. 처음 그릴 때 준 것만 본다(켜고 끄기).
 * @param {string} [props.ariaLabel] 화면 읽기 프로그램이 읽는 편집 영역 이름 (기본 "본문"). 예: "게시글 내용"
 * @param {(href: string) => boolean} [props.isPageLink] 문서 링크 블록으로 그릴 주소인지 (없으면 .md 문서). 처음 그릴 때 준 것만 본다.
 *   예: 위룸은 /room/<페이지> 주소를 문서 그림과 함께 본문 글자색으로 그린다.
 * @param {(href: string, title: string) => Promise<string|void>} [props.onRenamePageLink] 문서 링크 블록 이름 바꾸기.
 *   주면 링크 글자를 본문에서 바로 고치지 못하게 잠그고(처음 그릴 때 준 것만 본다), 블록 핸들(⋮⋮) 메뉴에 '이름 바꾸기'가 나온다.
 *   바꾼 이름(또는 아무것도)을 돌려주면 링크 글자도 그것으로 바꾼다. 실패하면 던진다(메뉴에 알림).
 * @param {{ copy: (key: string, label: string) => void, isFavorite?: (key: string) => boolean, toggleFavorite?: (key: string, label: string, on: boolean) => void }} [props.blockLinks]
 *   블록 메뉴의 '링크 복사'·'즐겨찾기에 넣기' (위룸). key는 lib/blockLinks.js 이름표(블록 글로 만든 짧은 값), label은 블록 글 앞부분.
 *   주면 보기만 하는 문서에서도 ⋮⋮ 를 누르면 이 두 가지만 연다. 주지 않으면 메뉴는 전과 같다.
 * @param {object} [props.rawLock] 함께 쓰는 문서에서 원문 블록을 한 사람만 고치게 하는 잠금 (lib/rawLock.js의 모양). 처음 그릴 때 준 것만 본다.
 * @param {React.ReactNode} [props.beforeContent] 편집 화면에서 서식 도구 아래, 본문 바로 위에 넣을 것 (예: 위룸 페이지 제목)
 * @param {({ insertLink }) => void} [props.onCreatePage] 슬래시 메뉴 "하위 문서". 주면 메뉴에 나온다.
 * @param {({ insertLink }) => void} [props.onLinkPage] 슬래시 메뉴 "페이지 링크". 주면 메뉴에 나온다.
 *   바깥에서 문서를 고르게 한 뒤 insertLink({ href, title })를 부르면 메뉴를 연 자리에 그 문서 링크 블록을 넣는다(고르지 않으면 부르지 않는다).
 * @param {(file: { href: string, name: string, size: number|null }) => boolean} [props.canOpenFile] 첨부 파일 카드에 "열기" 단추를 달 파일인지
 *   (예: 위룸은 HTML 파일). onOpenFile과 함께 주고, 처음 그릴 때 준 것만 본다.
 * @param {(file: { href: string, name: string, size: number|null }) => void} [props.onOpenFile] 첨부 파일 카드의 "열기"
 * @param {({ insertLink }) => void} [props.onCreateHtmlPage] 슬래시 메뉴 "하위 HTML 문서" (메뉴 아래쪽, HTML 파일을 골라 올리는 하위 문서). 주면 메뉴에 나온다.
 * @param {({ insertDb }) => void} [props.onCreateDb] 슬래시 메뉴 "목록". 바깥에서 목록 페이지를 만들거나 고르고 insertDb(번호)를 부르면
 *   메뉴를 연 자리에 목록 블록(::db)을 넣는다. 홈페이지 블록(siteBlocks)을 켠 편집기에서만 쓴다.
 * @param {({ insertCalendar }) => void} [props.onCreateCalendar] 슬래시 메뉴 "일정". 바깥에서 일정을 만들고 insertCalendar(번호)를 부르면
 *   메뉴를 연 자리에 일정 블록(::calendar)을 넣는다. 홈페이지 블록(siteBlocks)을 켠 편집기에서만 쓴다.
 * @param {({ group, insertCard }) => void} [props.onPickContent] 슬래시 메뉴 "/문제"(group: problem). 교재·강의 카드 메뉴는 10/27에 뺐다(이미 넣은 카드는 그대로 보인다).
 *   바깥에서 위니버시티 콘텐츠를 고르게 하고 insertCard({ kind, id, title })를 부르면 메뉴를 연 자리에 콘텐츠 카드(::content)를 넣는다.
 *   홈페이지 블록(siteBlocks)을 켠 편집기에서만 쓴다 (위룸).
 * @param {() => void} [props.onPickCover] 슬래시 메뉴 "표지": 바깥(페이지 맨 위)의 표지 고르기를 연다.
 * @param {(ask: { prompt: string, document: string, before: string, after: string }) => Promise<{ markdown: string, note?: string }>} [props.onAiWrite]
 *   슬래시 메뉴 "AI 쓰기": 고른 줄 아래에 부탁 상자를 띄우고, 이 함수가 돌려준 마크다운을 미리 보여 준 뒤 '넣기'로 그 자리에 넣는다.
 * @param {{ extensions: object[] }} [props.collaboration] 여러 사람이 함께 고치는 문서. extensions(Collaboration·커서 등)가
 *   문서 내용을 가져오고 맞춘다. 이때 value는 편집기에 불러오지 않고, 고치지 않은 블록의 표기를 지킬 기준(서버의 마지막
 *   저장본)으로만 쓴다. 기본 되돌리기는 빼고(협업 되돌리기를 extensions에 넣는다) 원문 탭은 읽기만 한다.
 *   처음 그릴 때 준 것만 본다(같은 객체를 계속 줄 것). 보관(draftKey)은 쓰지 않는다.
 *   바깥에서 이름을 묻고 문서를 만든 뒤 insertLink({ href, title })를 부르면, 메뉴를 연 자리에 그 문서 링크 블록을 넣는다.
 */
const ContentEditor = ({
  value,
  resetKey,
  baseValue,
  onChange,
  uploadDomain,
  uploadFile,
  uploadAttachment,
  renderPreview,
  showPreview = true,
  scrollToolbar = false,
  placeholder,
  className,
  draftKey = null,
  draftPlace = "이 브라우저",
  draftHint = true,
  controllerRef,
  minHeight,
  tableWidths = true,
  onOpenLink,
  isPageLink,
  onRenamePageLink,
  beforeContent = null,
  rawLock = null,
  onCreatePage,
  onLinkPage,
  onCreateHtmlPage,
  canOpenFile,
  onOpenFile,
  onCreateCalendar,
  onCreateDb,
  onPickContent,
  onPickCover,
  onAiWrite,
  // 새 메모를 쓴 사람 (한글처럼 메모 옆에 보인다)
  memoAuthor = "",
  // 새 메모·답장에 남기는 숨은 회원 번호 (위룸). 화면에는 보이지 않고, memoEditOwn이 내 메모를 가릴 때 이름보다 먼저 본다
  memoAuthorId = "",
  // 본문 오른쪽 여백에 메모 상자를 세운다 (MemoMargin.jsx)
  memoMargin = false,
  // 메모에 답장을 쓰고 고치고 지운다 (MemoPopover.jsx, 위룸). 끄면 이미 있는 답장은 읽기만 한다
  memoReplies = false,
  // 메모·답장의 '고치기'를 쓴 사람(회원 번호 memoAuthorId, 번호 없는 옛 메모는 이름 memoAuthor)에게만 보인다. '지우기'는 그대로 모두 (MemoPopover.jsx, 위룸)
  memoEditOwn = false,
  // 방문자 모드 (위룸 공개 편집): 메모·답장을 비밀번호 4자리와 함께 쓰고, 그 비밀번호를 넣어야 고치고 지운다. 남의 메모는 못 고치고 못 지운다
  memoPin = false,
  // 화면 읽기 프로그램이 읽는 편집 영역 이름
  ariaLabel = "본문",
  // 데스크톱·문서용 기능 (끄면 새로 쓰는 길만 숨긴다, 위 주석)
  fontStyles = true,
  memos = true,
  floatingImages = true,
  describeImage = null,
  arrows = true,
  htmlPreview = false,
  htmlPreviewRemote = "auto",
  chartTools = null,
  codeRunner = null,
  collaboration = null,
  siteBlocks = false,
  tabStop = null,
  noteLinkTrigger = false,
  editorShortcuts = false,
  mentions = null,
  blockLinks = null,
}) => {
  const notify = useEditorNotify();
  const isDarkMode = useEditorDarkMode();
  const isBook = uploadDomain === "book";
  const manager = getMarkdownManager({ book: isBook, directives: siteBlocks });
  // 편집기 설정(붙여넣기)은 처음 만든 때의 값을 쥐고 있으므로 지금 변환기는 참조로 읽는다
  const managerRef = useRef(manager);
  managerRef.current = manager;
  // 서식 없이 붙이는 중 (붙여넣기 처리가 자기 자신을 다시 부르지 않게)
  const pastingPlainRef = useRef(false);
  // 커서 줄을 스크롤해 보일 때 위·아래 여백: 붙은 서식 도구 줄·화면 아래 줄을 피한다. 스크롤 직전마다 값을 채운다 (menuPlace.js measureScrollMargin)
  const scrollMarginRef = useRef({ top: 16, right: 5, bottom: 16, left: 5 });
  const [mode, setMode] = useState("wysiwyg");
  const [markdownText, setMarkdownText] = useState(value || "");
  const [conversion, setConversion] = useState({ rawCount: 0, isWholeRaw: false });
  const [isUploading, setIsUploading] = useState(false);
  const [memoMarginShown, setMemoMarginShown] = useState(false);
  const markdownRef = useRef(value || "");
  // 위지위그 편집기가 지금 담고 있는 마크다운. 원문 탭에서 고친 내용이 있을 때만 편집기를 다시 불러온다.
  const editorMarkdownRef = useRef(value || "");
  const surfaceRef = useRef(null);
  const imageInputRef = useRef(null);
  const baselineRef = useRef(null);
  // 다른 프로그램이 고친 파일을 들인 앞뒤의 문서·대응표. 되돌리기·다시 실행으로 그 모양이 되면 그때의 대응표로 바꾼다
  const externalHistoryRef = useRef(null);
  if (!externalHistoryRef.current) externalHistoryRef.current = createExternalHistory();
  const pendingRef = useRef(null);
  const uploadEpochRef = useRef(0);
  // 편집기 설정(붙여넣기·끌어놓기)은 처음 한 번 만들어지므로 파일 올리기 함수는 ref로 읽는다
  const uploadAttachmentRef = useRef(uploadAttachment);
  uploadAttachmentRef.current = uploadAttachment;
  const attachmentInputRef = useRef(null);
  const uploadCountRef = useRef(0);
  // 붙여넣기 처리(편집기 설정)가 지금 편집기를 읽는 통로
  const editorRef = useRef(null);
  // 함께 쓰는 문서: 저장본이 올 때마다 대응표를 바로 다시 만들지 않고 내 입력이 잠잠할 때 만든다 (baselineRefresh.js)
  const lastLocalInputRef = useRef(0);
  const baselineRefresherRef = useRef(null);
  if (!baselineRefresherRef.current) {
    baselineRefresherRef.current = createBaselineRefresher({
      build: (markdown) => {
        const current = editorRef.current;
        if (!current || current.isDestroyed) return;
        const loaded = markdownToLoadedDoc(markdown, managerRef.current, current.schema);
        baselineRef.current = loaded.baseline;
        setConversion((before) =>
          before.rawCount === loaded.rawCount && before.isWholeRaw === loaded.isWholeRaw ? before : { rawCount: loaded.rawCount, isWholeRaw: loaded.isWholeRaw }
        );
      },
      state: () => ({ composing: Boolean(editorRef.current?.view?.composing), idleMs: Date.now() - lastLocalInputRef.current }),
    });
  }
  const markdownUploadRangesRef = useRef(new Set());
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onOpenLinkRef = useRef(onOpenLink);
  onOpenLinkRef.current = onOpenLink;
  const isPageLinkRef = useRef(isPageLink);
  isPageLinkRef.current = isPageLink;
  const onRenamePageLinkRef = useRef(onRenamePageLink);
  onRenamePageLinkRef.current = onRenamePageLink;
  const lockPageLinksRef = useRef(Boolean(onRenamePageLink));
  const rawLockRef = useRef(rawLock);
  rawLockRef.current = rawLock;
  // 켠 기능 (붙여넣기 거르기가 읽는다. 편집기 설정은 처음 만든 때의 값을 쥐고 있으므로 참조로 둔다)
  const featuresRef = useRef({ fontStyles, memos, floatingImages });
  featuresRef.current = { fontStyles, memos, floatingImages };
  const onCreatePageRef = useRef(onCreatePage);
  onCreatePageRef.current = onCreatePage;
  const onLinkPageRef = useRef(onLinkPage);
  onLinkPageRef.current = onLinkPage;
  const onCreateHtmlPageRef = useRef(onCreateHtmlPage);
  onCreateHtmlPageRef.current = onCreateHtmlPage;
  const onCreateCalendarRef = useRef(onCreateCalendar);
  onCreateCalendarRef.current = onCreateCalendar;
  const onCreateDbRef = useRef(onCreateDb);
  // 그래프 도구는 바뀌어도(페이지마다 새 함수) 편집기를 다시 만들지 않는다: 늘 지금 것을 부른다
  const chartToolsRef = useRef(chartTools);
  chartToolsRef.current = chartTools;
  const hasChartTools = Boolean(chartTools);
  const chartToolsProxy = useMemo(
    () => ({ canUpload: () => Boolean(chartToolsRef.current?.upload), upload: (file) => chartToolsRef.current?.upload?.(file), listFiles: () => chartToolsRef.current?.listFiles?.() || Promise.resolve([]) }),
    []
  );
  onCreateDbRef.current = onCreateDb;
  const onPickContentRef = useRef(onPickContent);
  onPickContentRef.current = onPickContent;
  const onPickCoverRef = useRef(onPickCover);
  onPickCoverRef.current = onPickCover;
  const onAiWriteRef = useRef(onAiWrite);
  onAiWriteRef.current = onAiWrite;
  const canOpenLinks = Boolean(onOpenLink);
  const canOpenFileRef = useRef(canOpenFile);
  canOpenFileRef.current = canOpenFile;
  const onOpenFileRef = useRef(onOpenFile);
  onOpenFileRef.current = onOpenFile;
  const canOpenFiles = Boolean(canOpenFile && onOpenFile);
  // 링크 말풍선의 "열기" (SelectionMenu.jsx)
  const openLinkFromBubble = useCallback((href) => onOpenLinkRef.current?.(href), []);

  const extensions = useMemo(
    () =>
      createEditorExtensions({
        placeholder,
        rawMarkdownView: ReactNodeViewRenderer(RawMarkdownView, { stopEvent: () => true, ignoreMutation: () => true }),
        // ```mermaid 코드 블록은 코드 아래에 그림 미리보기를 붙인다 (일반 문서·교재 모두)
        codeBlockView: createCodeBlockView({ mermaidPreview: true, htmlPreview, htmlPreviewRemote, codeRunner, chartTools: chartToolsRef.current ? chartToolsProxy : null }),
        floatingImageView: createFloatingImageView(),
        book: isBook,
        directives: siteBlocks,
        tableWidths,
        arrows,
        openLink: canOpenLinks ? (href) => onOpenLinkRef.current?.(href) : null,
        isPageLink: isPageLinkRef.current || null,
        lockPageLinks: lockPageLinksRef.current,
        openFile: canOpenFiles
          ? { open: (file) => onOpenFileRef.current?.(file), canOpen: (file) => Boolean(canOpenFileRef.current?.(file)) }
          : null,
        undoRedo: !collaboration,
        tabStop,
        editorShortcuts,
      })
        // AI 쓰기 상자 자리 (화면에만 있는 장식, 문서·협업 서버 스키마와 무관)
        // 올리는 중인 자리와 '그림 올리는 중…' 상자 (imageUploadTarget.js)
        .concat([AiPrompt, UploadTargets])
        .concat(collaboration?.extensions || []),
    [placeholder, isBook, siteBlocks, tableWidths, arrows, htmlPreview, htmlPreviewRemote, codeRunner, canOpenLinks, canOpenFiles, collaboration, hasChartTools, tabStop, editorShortcuts]
  );

  // 브라우저 보관: 마지막으로 불러온 본문과 다르면 1초 뒤 보관하고, 같아지면 지운다
  const draftKeyRef = useRef(draftKey);
  draftKeyRef.current = draftKey;
  const loadedValueRef = useRef(null);
  const loadedOnceRef = useRef(false);
  const checkedDraftKeyRef = useRef(null);
  const localTimerRef = useRef(null);
  const [recovery, setRecovery] = useState(null);

  const storeLocalDraft = useCallback(() => {
    clearTimeout(localTimerRef.current);
    localTimerRef.current = null;
    const key = draftKeyRef.current;
    if (!key || loadedValueRef.current === null) return;
    const markdown = markdownRef.current;
    if (markdown === loadedValueRef.current) clearLocalDraft(key);
    else writeLocalDraft(key, markdown, loadedValueRef.current);
  }, []);

  const emitChange = useCallback(
    (markdown) => {
      markdownUploadRangesRef.current.forEach((range) => mapMarkdownUploadRange(range, markdownRef.current, markdown));
      markdownRef.current = markdown;
      onChangeRef.current?.(markdown);
      clearTimeout(localTimerRef.current);
      localTimerRef.current = setTimeout(storeLocalDraft, 1000);
    },
    [storeLocalDraft]
  );

  // 창을 닫거나 편집기가 사라질 때(오류 화면 포함) 기다리던 보관을 바로 한다
  useEffect(() => {
    const flush = () => localTimerRef.current && storeLocalDraft();
    window.addEventListener("pagehide", flush);
    return () => {
      window.removeEventListener("pagehide", flush);
      flush();
    };
  }, [storeLocalDraft]);

  const flushEditor = useCallback(
    (current) => {
      clearTimeout(pendingRef.current);
      pendingRef.current = null;
      if (!current || current.isDestroyed) return;
      const markdown = editorDocToMarkdown(current.getJSON(), manager, baselineRef.current);
      editorMarkdownRef.current = markdown;
      emitChange(markdown);
    },
    [emitChange, manager]
  );

  // upload를 주면 그 함수로 올린다 (그림이 아닌 첨부 파일)
  const uploadImages = useCallback(
    async (files, insert, isCurrent, upload = null) => {
      let failed = null;
      uploadCountRef.current += 1;
      setIsUploading(true);
      try {
        // 한 장이 실패해도 나머지는 올린다. 주소를 받지 못한 파일(업로드 함수가 거른 파일 등)은 넣지 않는다.
        for (const [index, file] of files.entries()) {
          if (!isCurrent()) break;
          try {
            const url = upload ? await upload(file) : uploadFile ? await uploadFile(file, { index }) : await uploadEditorImage(file, uploadDomain);
            if (!isCurrent()) break;
            if (url) insert({ url, name: file.name, size: file.size });
          } catch (error) {
            failed = failed || error;
          }
        }
      } finally {
        if (isCurrent()) {
          uploadCountRef.current -= 1;
          setIsUploading(uploadCountRef.current > 0);
        }
      }
      if (isCurrent() && failed && !failed.handled) notify(failed?.detail || (upload ? "파일을 올리지 못했어요." : "이미지를 올리지 못했어요."), "error");
    },
    [uploadDomain, uploadFile, notify]
  );

  // 지금 붙여 넣는 HTML이 다른 프로그램에서 온 것인가 (transformPastedHTML이 정하고 바로 뒤 transformPasted가 한 번 쓴다)
  const pastingOuterHtmlRef = useRef(false);

  // 붙여 넣는 글의 메모 표시: 내용을 모르는 메모는 빼고, 같은 문서에서 복사한 메모는 새 번호로 (memos.js remapPastedMemos)
  const withPastedMemos = (slice, view) => {
    if (!featuresRef.current.memos || !view.state.schema.nodes.memoStore) return slice;
    const storage = editorRef.current?.storage?.memoStore || null;
    return remapPastedMemos(slice, view.state, storage, { moving: Boolean(view.dragging?.move) });
  };

  const editor = useEditor({
    extensions,
    immediatelyRender: false,
    content: null,
    // 큰 원고에서도 입력이 끊기지 않게 직렬화를 잠시 모아서 한다. 포커스를 잃으면 즉시 반영한다.
    onUpdate: ({ editor: current, transaction }) => {
      // 내가 친 때를 기억한다 (남의 변경은 빼고): 함께 쓰는 문서의 대응표는 내 입력이 잠잠할 때 만든다
      if (!isRemoteChange(transaction)) lastLocalInputRef.current = Date.now();
      clearTimeout(pendingRef.current);
      pendingRef.current = setTimeout(() => flushEditor(current), 250);
    },
    onBlur: ({ editor: current }) => flushEditor(current),
    editorProps: {
      attributes: {
        class: classNames("wmde-markdown content-editor-prose", isBook && ["book-markdown", codeFontClass], siteBlocks && "site-blocks"),
        spellcheck: "false",
        // 화면 읽기 프로그램에 여러 줄 글 상자로 알린다 (이름이 없으면 "편집 가능"으로만 읽힌다)
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": ariaLabel,
      },
      scrollMargin: scrollMarginRef.current,
      scrollThreshold: scrollMarginRef.current,
      handleScrollToSelection: () => {
        measureScrollMargin(surfaceRef.current, scrollMarginRef.current);
        return false;
      },
      handlePaste: (view, event) => {
        const files = imageFilesOf(event.clipboardData);
        const others = otherFilesOf(event.clipboardData, uploadAttachmentRef.current);
        const refused = refusedImagesOf(event.clipboardData, uploadAttachmentRef.current);
        if (files.length || others.length || refused.length) {
          event.preventDefault();
          if (refused.length) notify(UNDRAWABLE_IMAGE, "error");
          if (files.length) insertEditorImages(files);
          if (others.length) insertEditorAttachments(others);
          return true;
        }
        if (pastingPlainRef.current || view.state.selection.$from.parent.type.spec.code) return false;
        // Ctrl+Shift+V(서식 없이): 편집기 안에서 복사한 것은 글자 판에 마크다운이 들어 있으므로 기호 없는 글자로 붙인다
        // (Shift+Insert는 Windows의 보통 붙여넣기다. ProseMirror도 그렇게 본다: 마지막 키 45 = Insert)
        if (view.input?.shiftKey && view.input.lastKeyCode !== 45) {
          const plain = plainTextOfEditorCopy(event.clipboardData, view.state.schema);
          if (plain === null) return false;
          event.preventDefault();
          pastingPlainRef.current = true;
          try {
            view.pasteText(plain, event);
          } finally {
            pastingPlainRef.current = false;
          }
          return true;
        }
        // 마크다운 글은 서식 있는 블록으로
        const markdown = markdownTextOf(event.clipboardData);
        // 목록 항목에 서식 없는 여러 줄 글을 붙이면 줄마다 항목 하나로 (markdownClipboard.js listPasteLines)
        const listLines = !markdown && listPasteLines(event.clipboardData, view.state);
        if (listLines) {
          event.preventDefault();
          view.dispatch(pasteLinesIntoList(view.state, listLines));
          return true;
        }
        if (!markdown) return false;
        // 끈 기능(글꼴 서식·메모·떠 있는 그림)은 붙여넣기로도 들이지 않는다 (pasteFilters.js). 메모 표시는 번호를 정리한다 (memos.js)
        // 위룸은 홑 줄바꿈을 줄바꿈으로 둔다 (VS Code에서 복사한 원고는 빼고)
        const options = markdownPasteOptions(event.clipboardData, { site: managerRef.current.site });
        const slice = withPastedMemos(filterPastedSlice(markdownSlice(view.state.schema, markdown, managerRef.current, options), view.state.schema, featuresRef.current), view);
        // 표 칸 안에 표를 붙이면 마크다운으로 저장할 수 없는 겹친 표가 된다. 그때는 글자 그대로 붙인다.
        if (sliceHasTable(slice) && isInTable(view.state)) return false;
        event.preventDefault();
        view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView());
        return true;
      },
      // 다른 프로그램의 HTML(워드 목록·체크 상자 목록)을 편집기가 읽는 모양으로 다듬는다 (pasteHtml.js). 편집기 안에서 복사한 것은 그대로
      transformPastedHTML: (html, view) => {
        pastingOuterHtmlRef.current = !isEditorClipboardHtml(html);
        // ProseMirror는 HTML을 읽고 바로(같은 흐름 안에서) transformPasted를 부른다. 읽다 실패해도 다음 붙여넣기·끌어 옮기기에 남지 않게 지운다
        queueMicrotask(() => {
          pastingOuterHtmlRef.current = false;
        });
        return pastingOuterHtmlRef.current ? cleanPastedHtml(html, view.dom.ownerDocument) : html;
      },
      // HTML·글자 붙여넣기(ProseMirror가 읽은 것)·끌어놓기도 끈 기능을 거르고 메모 번호를 정리한다.
      // 다른 프로그램의 HTML이면 줄바꿈만 든 문단(구글 문서의 빈 줄)을 빈 문단으로 (pasteHtml.js pastedBlankLines)
      transformPasted: (slice, view) => {
        const outer = pastingOuterHtmlRef.current;
        pastingOuterHtmlRef.current = false;
        // 편집기 안 끌어 복사는 하위까지 새 객체로 (같은 노드 객체가 문서에 두 번 들어가지 않게, blockKeys.js freshDraggedSlice)
        const cleaned = outer ? pastedBlankLines(slice, view.state.schema) : freshDraggedSlice(slice, view);
        return withPastedMemos(filterPastedSlice(cleaned, view.state.schema, featuresRef.current), view);
      },
      // 꾸밈 있는 부분을 복사하면 글자 판에는 마크다운을 담는다 (메모장·원문 탭에 붙여도 서식이 남는다)
      clipboardTextSerializer: (slice, view) => clipboardText(view.state.schema, slice, managerRef.current),
      handleDrop: (view, event, _slice, moved) => {
        const files = imageFilesOf(event.dataTransfer);
        const others = otherFilesOf(event.dataTransfer, uploadAttachmentRef.current);
        const refused = refusedImagesOf(event.dataTransfer, uploadAttachmentRef.current);
        if (moved || (!files.length && !others.length && !refused.length)) return false;
        event.preventDefault();
        if (refused.length) notify(UNDRAWABLE_IMAGE, "error");
        const coordinates = view.posAtCoords({ left: event.clientX, top: event.clientY });
        const at = coordinates?.pos ?? view.state.selection.from;
        if (files.length) insertEditorImages(files, at);
        if (others.length) insertEditorAttachments(others, at);
        return true;
      },
    },
  });
  editorRef.current = editor;
  // 원문 블록 잠금은 노드 뷰가 처음 그려질 때부터 읽으므로 그리는 중에 붙인다 (같은 편집기에 다시 붙여도 그대로)
  attachRawLock(editor, rawLockRef);

  // float: "front" | "behind"이면 떠 있는 그림(도장·서명)으로 넣는다
  const insertEditorImages = async (files, position, { float = null } = {}) => {
    if (!editor || editor.isDestroyed) return;
    const epoch = uploadEpochRef.current;
    const target = createEditorImageTarget(editor, position, { float });
    try {
      await uploadImages(files, (image) => {
        target.insert(image);
        // 업로드 상태가 완료로 바뀌어 저장 버튼이 열리기 전에 본문도 전달한다.
        flushEditor(editor);
      }, () => epoch === uploadEpochRef.current && !editor.isDestroyed);
    } finally {
      target.dispose();
    }
  };

  // 그림이 아닌 파일: 쓰는 곳의 uploadAttachment로 올리고 SVG는 그림, 나머지는 파일 링크로 넣는다
  const insertEditorAttachments = async (files, position) => {
    const upload = uploadAttachmentRef.current;
    if (!editor || editor.isDestroyed || !upload) return;
    const epoch = uploadEpochRef.current;
    const target = createEditorImageTarget(editor, position, { asFile: true });
    try {
      await uploadImages(files, (file) => {
        target.insert(file);
        flushEditor(editor);
      }, () => epoch === uploadEpochRef.current && !editor.isDestroyed, upload);
    } finally {
      target.dispose();
    }
  };

  // 되돌리기·다시 실행으로 들인 변경의 앞뒤 모양이 되면 그때의 대응표로 (externalChanges.js)
  useEffect(() => {
    if (!editor) return undefined;
    const onTransaction = ({ transaction }) => {
      const baseline = externalHistoryRef.current.baselineAfter(transaction);
      if (baseline) baselineRef.current = baseline;
    };
    editor.on("transaction", onTransaction);
    return () => editor.off("transaction", onTransaction);
  }, [editor]);

  // 처음 불러올 때와 외부에서 내용을 바꿀 때(resetKey) 마크다운 → 편집기 문서로 변환
  // resetHistory: 처음 불러오기·다른 원고·이력 복원은 되돌리기 대상이 아니다. 이력을 비워 되돌리기로 빈 문서나
  // 이전 원고가 나오지 않게 한다. 원문 탭에서 고친 내용을 다시 불러올 때는 한 번에 되돌릴 수 있게 이력에 남긴다.
  const loadMarkdown = useCallback(
    (markdown, { resetHistory = false } = {}) => {
      if (!editor) return;
      clearTimeout(pendingRef.current);
      pendingRef.current = null;
      // 함께 쓰는 문서는 내용을 바꾸지 않고 대응표만 새로 만든다 (내용은 collaboration.extensions가 맞춘다).
      // 협업 서버가 저장할 때마다(saved) 다시 부르므로 올리는 중인 그림은 그대로 둔다. 예전에는 여기서 업로드를 버려
      // 올리는 동안 저장되면 그림이 사라지고 나머지 파일도 올라가지 않았다.
      // 저장본을 통째로 다시 읽는 일은 문서가 길수록 오래 걸려(1,000블록 약 0.7초) 저장될 때마다 치던 글자가 늦게 찍혔다.
      // 첫 저장본만 바로 읽고, 그다음부터는 내 입력이 잠잠할 때 마지막 저장본으로 한 번 읽는다 (baselineRefresh.js).
      if (collaboration) {
        editorMarkdownRef.current = markdown || "";
        baselineRefresherRef.current.push(markdown || "");
        return;
      }
      // 내용을 바꿔 불러오면 올리던 그림은 넣지 않는다 (다른 원고·이력 복원)
      uploadEpochRef.current += 1;
      uploadCountRef.current = 0;
      setIsUploading(false);
      const result = markdownToEditorDoc(markdown || "", manager);
      editorMarkdownRef.current = markdown || "";
      baselineRef.current = result.baseline;
      externalHistoryRef.current.clear();
      setConversion({ rawCount: result.rawCount, isWholeRaw: result.isWholeRaw });
      // 렌더 도중 노드 뷰(React)가 flushSync를 부르지 않도록 다음 작업으로 미룬다
      queueMicrotask(() => {
        if (editor.isDestroyed) return;
        // 불러오기를 앞뒤 입력과 다른 되돌리기 단계로 나눈다. 묶이면 불러온 직후(0.5초 안) 입력을 되돌릴 때
        // 불러오기까지 함께 취소된다.
        editor
          .chain()
          .command(({ tr }) => {
            closeHistory(tr);
            return true;
          })
          .setContent(result.doc, { emitUpdate: false })
          .run();
        const { view } = editor;
        if (resetHistory) {
          const { doc, selection, plugins } = view.state;
          view.updateState(EditorState.create({ doc, selection, plugins }));
        } else {
          view.dispatch(closeHistory(view.state.tr));
        }
        baselineRef.current = rekeyBaseline(result.baseline, editor.getJSON());
      });
    },
    [editor, manager, collaboration]
  );

  // 새 메모를 쓴 사람 (memos.js addMemo가 읽는다)
  useEffect(() => {
    if (editor && !editor.isDestroyed && editor.storage.memoStore) {
      editor.storage.memoStore.author = memoAuthor || "";
      // 방문자 모드에서는 회원 번호를 남기지 않는다 (비밀번호로만 가린다)
      editor.storage.memoStore.authorId = memoPin ? "" : String(memoAuthorId ?? "");
    }
  }, [editor, memoAuthor, memoAuthorId, memoPin]);
  const showMemoMargin = memoMargin && mode === "wysiwyg";

  // 문서 맨 아래 빈 곳을 누르면 새 줄에 쓴다 (endClick.js). ProseMirror가 마지막 글 끝에 커서를 두기 전에 받는다.
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!editor || !surface) return undefined;
    const onMouseDown = (event) => {
      if (event.button !== 0 || !editor.isEditable || mode !== "wysiwyg") return;
      // 빈 곳(본문 바탕·종이)을 바로 누른 때만. 떠 있는 그림·메뉴처럼 그 자리에 있는 것을 누른 때는 그대로 둔다.
      if (event.target !== surface && event.target !== editor.view.dom) return;
      const last = lastVisibleBlock(editor.state.doc);
      const dom = last && editor.view.nodeDOM(last.pos);
      const bottom = dom instanceof HTMLElement ? dom.getBoundingClientRect().bottom : editor.view.dom.getBoundingClientRect().top;
      if (event.clientY <= bottom + 4) return;
      event.preventDefault();
      event.stopPropagation();
      editor.view.dispatch(lineAtEnd(editor.state));
      editor.view.focus();
    };
    surface.addEventListener("mousedown", onMouseDown, true);
    return () => surface.removeEventListener("mousedown", onMouseDown, true);
  }, [editor, mode]);

  useEffect(() => {
    if (!editor) return;
    const next = value || "";
    const base = baseValue ?? next;
    // 저장 뒤처럼 지금 편집 중인 본문과 같은 내용으로 다시 불러오라고 하면, 커서·되돌리기 이력을 지키려고 그대로 둔다
    const unchanged = loadedOnceRef.current && next === markdownRef.current;
    const key = draftKeyRef.current;
    if (key && checkedDraftKeyRef.current !== key) {
      // 처음 불러올 때 이 브라우저에 저장하지 않은 글이 남아 있으면 불러올지 묻는다
      checkedDraftKeyRef.current = key;
      const saved = readLocalDraft(key);
      if (saved && saved.markdown !== next) setRecovery({ ...saved, stale: saved.base != null && saved.base !== base });
      else if (saved) clearLocalDraft(key);
    } else if (key) {
      // 저장·발행·작업본 버리기·이력 복원으로 바뀐 내용을 불러온다. 이전 보관본은 쓰지 않는다.
      clearTimeout(localTimerRef.current);
      localTimerRef.current = null;
      clearLocalDraft(key);
      setRecovery(null);
    }
    loadedValueRef.current = base;
    // 저장하지 않은 내용을 넘겨받았으면 바로 보관한다
    if (key && next !== base) writeLocalDraft(key, next, base);
    if (unchanged) return;
    loadedOnceRef.current = true;
    markdownRef.current = next;
    setMarkdownText(next);
    loadMarkdown(next, { resetHistory: true });
    // value는 resetKey가 바뀔 때만 다시 불러온다 (입력 중 되돌림 방지)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, resetKey]);

  const restoreLocalDraft = () => {
    if (!recovery) return;
    const { markdown } = recovery;
    setRecovery(null);
    markdownRef.current = markdown;
    setMarkdownText(markdown);
    // 되돌리기 한 번으로 불러오기 전 내용으로 돌아갈 수 있게 이력에 남긴다
    loadMarkdown(markdown);
    emitChange(markdown);
  };

  const discardLocalDraft = () => {
    clearLocalDraft(draftKeyRef.current);
    setRecovery(null);
  };

  useEffect(() => () => {
    clearTimeout(pendingRef.current);
    uploadEpochRef.current += 1;
    baselineRefresherRef.current?.cancel();
  }, []);

  // 편집 ↔ 원문으로 바꿀 때 가져갈 커서 자리와 그 화면 높이 (viewPosition.js, 바꾼 뒤 아래 효과가 놓는다)
  const carryCaretRef = useRef(null);
  // 원문 입력란에서 바로 앞에 Esc를 눌렀는지 (Esc 다음 Tab은 입력란 밖으로)
  const sourceEscapeRef = useRef(false);
  const changeMode = (nextMode) => {
    if (nextMode === "preview" && !showPreview) return;
    if (nextMode === mode || isUploading) return;
    if (pendingRef.current) flushEditor(editor);
    carryCaretRef.current = null;
    if (mode === "wysiwyg" && nextMode === "markdown" && editor && !editor.isDestroyed) {
      const { head } = editor.state.selection;
      let y = null;
      try {
        y = editor.view.coordsAtPos(head).top;
      } catch {
        // 그릴 수 없는 자리면 높이는 맞추지 않는다
      }
      carryCaretRef.current = { to: "markdown", offset: markdownOffsetForPosition(editor.state.doc, head, markdownRef.current), y };
    } else if (mode === "markdown" && nextMode === "wysiwyg" && markdownAreaRef.current) {
      const area = markdownAreaRef.current;
      carryCaretRef.current = { to: "wysiwyg", offset: area.selectionStart, y: caretClientTop(area, area.selectionStart), markdown: area.value };
    }
    if (nextMode === "markdown") setMarkdownText(markdownRef.current);
    // 고치지 않았으면 다시 불러오지 않는다 (커서 위치·되돌리기 이력 유지). 원문 → 미리보기 → 편집 경로도 반영한다.
    if (nextMode === "wysiwyg" && markdownRef.current !== editorMarkdownRef.current) loadMarkdown(markdownRef.current);
    setMode(nextMode);
  };

  // 찾기·바꾸기 (Ctrl+F, Ctrl+H): 편집 화면은 편집기(search.js)에서, 원문 화면은 입력란에서 찾는다
  const [findRequest, setFindRequest] = useState(null);
  const [textMatches, setTextMatches] = useState({ matches: [], index: -1 });
  const highlightRef = useRef(null);
  const markdownAreaRef = useRef(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const changeModeRef = useRef(changeMode);
  changeModeRef.current = changeMode;
  // seedText: 찾을 말을 정해서 연다 (폴더에서 찾기의 결과로 문서를 열었을 때). 없으면 고른 글자.
  const openFind = useCallback(
    (replace = false, seedText = null) => {
      // 미리보기에서는 편집 보기로 바꿔서 찾는다
      if (modeRef.current === "preview") {
        changeModeRef.current("wysiwyg");
        setFindRequest({ replace, seed: seedText || "", key: Date.now() });
        return;
      }
      if (typeof seedText === "string" && seedText) {
        setFindRequest({ replace, seed: seedText.split("\n")[0].slice(0, 200), key: Date.now() });
        return;
      }
      let seed = "";
      if (modeRef.current === "wysiwyg" && editor) {
        const { from, to, empty } = editor.state.selection;
        if (!empty) seed = editor.state.doc.textBetween(from, to, "\n");
      } else if (markdownAreaRef.current) {
        const area = markdownAreaRef.current;
        seed = area.value.slice(area.selectionStart, area.selectionEnd);
      }
      // 여러 줄을 골랐으면 첫 줄만 찾는다 (찾기는 한 줄 안에서만 된다)
      seed = seed.split("\n")[0].slice(0, 200);
      setFindRequest({ replace, seed, key: Date.now() });
    },
    [editor]
  );
  const closeFind = useCallback(() => {
    setFindRequest(null);
    if (modeRef.current === "wysiwyg") editor?.view.focus();
    else markdownAreaRef.current?.focus();
  }, [editor]);
  useEffect(() => {
    if (!editor) return undefined;
    editor.storage.search.open = openFind;
    editor.storage.search.close = closeFind;
    return () => {
      editor.storage.search.open = null;
      editor.storage.search.close = null;
    };
  }, [editor, openFind, closeFind]);
  // 블록 메뉴 '이름 바꾸기' (잠근 문서 링크만, BlockHandle.jsx가 storage.pageLinks.rename을 읽는다)
  const canRenamePageLink = Boolean(onRenamePageLink);
  useEffect(() => {
    const storage = editor?.storage?.pageLinks;
    if (!storage || !lockPageLinksRef.current) return undefined;
    storage.rename = canRenamePageLink ? (href, title) => onRenamePageLinkRef.current?.(href, title) : null;
    return () => {
      storage.rename = null;
    };
  }, [editor, canRenamePageLink]);
  const editorSearch = useMemo(() => (editor ? searchCommands(editor.view) : null), [editor]);
  const textSearch = useMemo(
    () =>
      createTextareaSearch({
        getArea: () => markdownAreaRef.current,
        getText: () => markdownRef.current,
        setText: (next) => {
          setMarkdownText(next);
          emitChange(next);
        },
        onMatches: (matches, index) => setTextMatches({ matches: [...matches], index }),
      }),
    [emitChange]
  );
  // 원문 입력란(비제어)에 밖에서 바뀐 글(보기 바꾸기·그림 붙여넣기·다시 불러오기)만 넣는다. 사용자가 친 글은 이미 같다.
  useLayoutEffect(() => {
    const area = markdownAreaRef.current;
    if (area && area.value !== markdownText) area.value = markdownText;
  }, [markdownText, mode]);
  // 보기를 바꾼 뒤 커서를 같은 글 자리에, 같은 화면 높이에 두고 초점을 준다 (전에는 원문은 맨 앞, 편집은 초점 없이 돌아왔다)
  useLayoutEffect(() => {
    const carry = carryCaretRef.current;
    if (!carry || carry.to !== mode) return undefined;
    carryCaretRef.current = null;
    if (mode === "markdown") {
      const area = markdownAreaRef.current;
      if (!area) return undefined;
      const offset = Math.min(carry.offset, area.value.length);
      area.focus({ preventScroll: true });
      area.setSelectionRange(offset, offset);
      // 보이던 커서는 같은 높이에, 화면 밖이던 커서(원문을 굴려 둔 채 바꿈)는 화면 위쪽 3분의 1에 오게 한다
      const top = caretClientTop(area, offset);
      if (isOnScreen(carry.y)) scrollAround(area, top - carry.y);
      else if (!isOnScreen(top)) scrollAround(area, top - window.innerHeight / 3);
      return undefined;
    }
    // 편집 보기: 원문에서 고쳤으면 편집기가 다음 차례(loadMarkdown의 queueMicrotask)에 내용을 바꾸므로 그 뒤에 놓는다
    const frame = requestAnimationFrame(() => {
      if (!editor || editor.isDestroyed) return;
      const { view } = editor;
      const pos = Math.max(0, Math.min(view.state.doc.content.size, positionForMarkdownOffset(view.state.doc, markdownRef.current, carry.offset)));
      try {
        view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(pos))));
      } catch {
        return;
      }
      view.focus();
      try {
        const top = view.coordsAtPos(view.state.selection.head).top;
        if (isOnScreen(carry.y)) scrollAround(view.dom, top - carry.y);
        else if (!isOnScreen(top)) scrollAround(view.dom, top - window.innerHeight / 3);
      } catch {
        // 그릴 수 없는 자리
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [mode, editor]);
  const findBackend = mode === "wysiwyg" ? editorSearch : mode === "markdown" ? textSearch : null;
  // 편집기에서 글을 고치면 찾기 플러그인이 다시 찾는다. 그 개수를 막대에 보여 준다.
  const editorFindStatus = useEditorState({
    editor,
    selector: ({ editor: current }) => (current && !current.isDestroyed ? searchStatus(current.view) : null),
    equalityFn: (a, b) => a?.count === b?.count && a?.index === b?.index,
  });
  // 원문 입력란 글이 바뀌면(사용자가 고침, 다시 불러옴) 칠한 자리를 다시 맞춘다
  useEffect(() => {
    if (findRequest && mode === "markdown") textSearch.refresh();
  }, [markdownText, findRequest, mode, textSearch]);
  // 막대 안에서 Ctrl+Z: 바꾸기를 되돌린다
  const findHistory = useCallback(
    (action) => {
      if (modeRef.current === "wysiwyg") {
        editor?.commands[action]();
      } else if (markdownAreaRef.current) {
        const active = document.activeElement;
        markdownAreaRef.current.focus({ preventScroll: true });
        document.execCommand(action);
        active?.focus?.();
      }
    },
    [editor]
  );
  const findBar =
    findRequest && findBackend ? (
      <FindBar
        request={findRequest}
        backend={findBackend}
        onClose={closeFind}
        refreshKey={resetKey}
        liveStatus={mode === "wysiwyg" ? editorFindStatus : { count: textMatches.matches.length, index: textMatches.index }}
        onHistory={findHistory}
      />
    ) : null;

  useImperativeHandle(controllerRef, () => ({
    /** 찾기(replace=false)·바꾸기(replace=true) 막대를 연다. 미리보기에서는 편집 보기로 바꿔서 연다 */
    openFind,
    flush: () => {
      if (pendingRef.current) flushEditor(editor);
      return markdownRef.current;
    },
    setMode: (nextMode) => {
      if (MODES.some((item) => item.value === nextMode)) changeMode(nextMode);
    },
    getMode: () => mode,
    getEditor: () => editor,
    hasRecovery: () => recovery !== null,
    /** 그림·파일을 올리는 중인지 (페이지를 떠나기 전에 묻는 데 쓴다. 떠나면 올리던 것은 들어가지 않는다) */
    isUploading: () => uploadCountRef.current > 0,
    /**
     * 오른쪽 클릭 메뉴(쓰는 곳이 그린다)에 넣을 것: 화면 좌표(clientX·Y)의 링크 주소와 표 안인지.
     * 누른 자리가 고른 범위 밖이면 브라우저처럼 커서를 그 자리로 옮긴다 (메뉴의 표 명령이 그 칸에 하도록).
     * 편집 보기의 본문이 아니면 null.
     */
    contextAt: (x, y) => {
      if (mode !== "wysiwyg" || !editor || editor.isDestroyed) return null;
      const { view } = editor;
      const target = typeof document !== "undefined" ? document.elementFromPoint(x, y) : null;
      if (!target || !view.dom.contains(target)) return null;
      const hit = view.posAtCoords({ left: x, top: y });
      if (!hit) return { link: null, table: false, editable: editor.isEditable };
      const { from, to } = view.state.selection;
      if (hit.pos < from || hit.pos > to) {
        try {
          view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(hit.pos))));
        } catch {
          // 고를 수 없는 자리면 그대로 둔다
        }
      }
      const $pos = view.state.doc.resolve(hit.pos);
      const marks = [...$pos.marks(), ...($pos.nodeAfter?.marks || [])];
      // 링크 글자 맨 앞을 누르면 자리가 링크 바깥으로 잡힌다. 누른 요소가 링크 안이면 그 주소를 쓴다
      const link = marks.find((mark) => mark.type.name === "link")?.attrs.href || target.closest("a[href]")?.getAttribute("href") || null;
      return { link, table: isInTable(view.state), editable: editor.isEditable };
    },
    /**
     * 다른 프로그램(AI 연결 등)이 파일을 고쳤다: 바뀐 최상위 블록만 바꿔 끼우고 되돌리기 이력에 한 단계로 남긴다.
     * 사람이 앞서 고친 이력도 그대로 남아 Ctrl+Z로 AI 변경 → 사람의 변경 순서로 되돌린다.
     * 무손실을 먼저 확인한다: 바꿔 끼운 문서를 그대로 쓰면 markdown과 같고, 바꾸기 전 문서를 쓰면 지금 마크다운과 같아야 한다.
     * 확인이 안 되거나 쓸 수 없는 때(원문 보기, 함께 쓰는 문서, 고친 내용 있음)는 false (쓰는 곳이 통째로 다시 불러온다).
     */
    applyExternal: (markdown) => {
      if (!editor || editor.isDestroyed || collaboration || mode !== "wysiwyg" || typeof markdown !== "string") return false;
      if (pendingRef.current) flushEditor(editor);
      if (editor.view.composing) return false;
      const before = markdownRef.current;
      if (markdown === before) return "same";
      const change = externalChangeTransaction(editor.state, markdown, before, manager, baselineRef.current);
      if (!change) return false;
      const { tr, previous, loaded, undoable } = change;
      const beforeDoc = editor.state.doc;
      // 빈 줄·표기만 바뀌어 블록이 같으면 거래에 단계가 없다: 화면은 그대로 두고 대응표만 새 파일 것으로
      if (undoable) {
        editor.view.dispatch(tr);
        // 다음 입력은 다른 되돌리기 단계로
        editor.view.dispatch(closeHistory(editor.state.tr));
      }
      baselineRef.current = rekeyBaseline(loaded.baseline, editor.getJSON());
      if (undoable) externalHistoryRef.current.push({ beforeDoc, before: previous, afterDoc: editor.state.doc, after: baselineRef.current });
      editorMarkdownRef.current = markdown;
      markdownRef.current = markdown;
      loadedValueRef.current = markdown;
      setMarkdownText(markdown);
      setConversion({ rawCount: loaded.rawCount, isWholeRaw: loaded.isWholeRaw });
      return undoable ? "undoable" : "layout";
    },
    /**
     * 서식 없이 붙여넣기 (쓰는 곳의 메뉴): 글자판의 { html, text }를 기호 없는 글로 편집기에 넣는다.
     * 편집기에서 복사한 것은 글자판 글이 마크다운이므로 HTML에서 글만 뽑는다 (Ctrl+Shift+V와 같다).
     * 편집 보기가 아니거나 다른 글 칸에 초점이 있으면 false (쓰는 곳이 브라우저 동작으로 붙인다).
     */
    pastePlain: ({ html = "", text = "" } = {}) => {
      if (mode !== "wysiwyg" || !editor || editor.isDestroyed || !editor.isEditable) return false;
      // 다른 글 칸(찾기 칸, 원문 블록 입력란 등)에 초점이 있으면 그 칸에 브라우저 동작으로 붙인다
      const active = typeof document !== "undefined" ? document.activeElement : null;
      if (active && active !== document.body && !editor.view.dom.contains(active)) return false;
      const plain = plainTextOfEditorCopy({ getData: (type) => (type === "text/html" ? html : type === "text/plain" ? text : "") }, editor.schema) ?? text;
      if (!plain) return true;
      // 편집기의 붙여넣기(마크다운 글 읽기)를 거치지 않고 글자 그대로 넣는다: 한 줄은 그 자리에, 여러 줄은 줄마다 문단으로
      const { state } = editor;
      const lines = plain.replace(/\r\n?/g, "\n").split("\n");
      let tr;
      if (lines.length === 1 || state.selection.$from.parent.type.spec.code) tr = state.tr.insertText(plain);
      else {
        const paragraphs = lines.map((line) => state.schema.nodes.paragraph.create(null, line ? state.schema.text(line) : null));
        tr = state.tr.replaceSelection(new Slice(Fragment.from(paragraphs), 1, 1));
      }
      editor.view.dispatch(tr.scrollIntoView());
      editor.view.focus();
      return true;
    },
    /** 오른쪽 클릭 메뉴의 편집기 명령 (표 행·열, 링크 지우기). 알 수 없는 명령이면 false */
    contextRun: (command) => {
      if (!editor || editor.isDestroyed || !editor.isEditable) return false;
      const TABLE = ["addRowBefore", "addRowAfter", "addColumnBefore", "addColumnAfter", "deleteRow", "deleteColumn", "deleteTable"];
      if (TABLE.includes(command)) return editor.chain().focus()[command]().run();
      if (command === "link-unset") return editor.chain().focus().extendMarkRange("link").unsetLink().run();
      return false;
    },
  }));

  const handleMarkdownPaste = async (event) => {
    const files = imageFilesOf(event.clipboardData);
    if (!files.length) return;
    event.preventDefault();
    const target = event.currentTarget;
    const { selectionStart, selectionEnd } = target;
    const range = { from: selectionStart, to: selectionEnd };
    const epoch = uploadEpochRef.current;
    let inserted = false;
    markdownUploadRangesRef.current.add(range);
    try {
      await uploadImages(files, ({ url, name }) => {
        const snippet = `${inserted ? "\n" : ""}![${name.replace(/[\\[\]]/g, "\\$&")}](${url})`;
        const current = markdownRef.current;
        const end = range.from + snippet.length;
        const next = `${current.slice(0, range.from)}${snippet}${current.slice(range.to)}`;
        setMarkdownText(next);
        emitChange(next);
        range.from = range.to = end;
        inserted = true;
      }, () => epoch === uploadEpochRef.current && !editor?.isDestroyed);
    } finally {
      markdownUploadRangesRef.current.delete(range);
    }
  };

  // pickImages({ float })로 고른 그림은 글 앞·뒤에 띄워 넣는다 (지금은 슬래시 메뉴에서 쓰지 않는다. 띄우기는 그림 메뉴에서)
  const pickFloatRef = useRef(null);
  const insertImageFromPicker = (files) => {
    const float = pickFloatRef.current;
    pickFloatRef.current = null;
    insertEditorImages(files, undefined, { float });
  };

  const pickAttachments = useCallback(() => attachmentInputRef.current?.click(), []);

  const pickImages = useCallback((options) => {
    pickFloatRef.current = options?.float || null;
    imageInputRef.current?.click();
  }, []);

  // 표 크기 고르기: anchor(툴바 버튼 등) 아래에 띄운다. anchor가 없으면(슬래시 메뉴) 커서 아래에 띄운다.
  // 아래 자리가 모자라면(화면 아래쪽) 위로 띄운다 (TableSizePicker가 제 높이로 정한다, 10/28 실사용 점검)
  const [tablePicker, setTablePicker] = useState(null);
  const openTablePicker = useCallback(
    (anchor) => {
      if (anchor) {
        const rect = anchor.getBoundingClientRect();
        setTablePicker({ anchorTop: rect.top, anchorBottom: rect.bottom, left: rect.left, ...visibleLimits(surfaceRef.current) });
        return;
      }
      // 슬래시 메뉴는 "/"를 지운 뒤에 커서 위치를 잰다
      requestAnimationFrame(() => {
        if (!editor || editor.isDestroyed) return;
        const coords = editor.view.coordsAtPos(editor.state.selection.from);
        setTablePicker({ anchorTop: coords.top, anchorBottom: coords.bottom, left: coords.left, ...visibleLimits(surfaceRef.current) });
      });
    },
    [editor]
  );
  const closeTablePicker = useCallback(() => setTablePicker(null), []);
  const insertTable = useCallback(
    ({ rows, cols }) => {
      setTablePicker(null);
      if (!editor) return;
      const { $from } = editor.state.selection;
      // 마크다운 표는 표 안에 표를 둘 수 없으므로 표 안이면 그 표 뒤에 넣는다
      let tableDepth = 0;
      for (let depth = $from.depth; depth > 0; depth -= 1) {
        if ($from.node(depth).type.name === "table") tableDepth = depth;
      }
      // 새 표는 칸 너비를 똑같이 나눠 정해 둔다. 정하지 않으면 칸에 글을 쓸수록 칸이 넓어져 표가 밀린다.
      const plain = createTable(editor.schema, rows, cols, true);
      const table = plain.type.create({ ...plain.attrs, colWidths: equalColumnWidths(cols) }, plain.content);
      const { tr } = editor.state;
      // 글이 있는 문단 가운데에서 넣으면 문단이 둘로 잘리므로, 그 문단 뒤에 넣는다. 빈 줄이면 그 자리에 넣는다.
      if (!tableDepth && (!$from.parent.isTextblock || $from.parent.content.size === 0)) {
        const offset = tr.selection.from + 1;
        tr.replaceSelectionWith(table).setSelection(TextSelection.near(tr.doc.resolve(offset)));
        editor.view.dispatch(tr.scrollIntoView());
        editor.view.focus();
        return;
      }
      const at = tableDepth ? $from.after(tableDepth) : $from.after();
      tr.insert(at, table);
      // 첫 칸(표 > 행 > 칸 > 문단 안)에 커서를 둔다
      tr.setSelection(TextSelection.near(tr.doc.resolve(at + 4)));
      editor.view.dispatch(tr.scrollIntoView());
      editor.view.focus();
    },
    [editor]
  );

  // 하위 문서: 바깥(onCreatePage)에서 이름을 묻고 문서를 만드는 동안 슬래시를 지운 자리를 따라가다가, 그 자리에 문서 링크 블록을 넣는다
  const insertBlockAt = useCallback(
    (anchor, makeBlock) => {
      anchor.stop();
      if (!editor || editor.isDestroyed) return;
      const { state } = editor;
      const { schema } = state;
      const $pos = state.doc.resolve(Math.min(anchor.pos, state.doc.content.size));
      const block = makeBlock(schema);
      if (!block) return;
      // 노드 하나(nodeSize) 또는 여러 블록(Fragment, size)
      const size = block.nodeSize ?? block.size;
      const { tr } = state;
      if ($pos.parent.type.name === "paragraph" && $pos.parent.content.size === 0 && $pos.depth > 0) {
        tr.replaceWith($pos.before(), $pos.after(), block);
        tr.setSelection(TextSelection.near(tr.doc.resolve($pos.before() + size), -1));
      } else {
        // 글이 있는 줄이면 그 줄(블록) 뒤에 따로 넣는다
        const at = $pos.depth > 0 ? $pos.after(1) : state.doc.content.size;
        tr.insert(at, block);
        tr.setSelection(TextSelection.near(tr.doc.resolve(at + size), -1));
      }
      editor.view.dispatch(tr.scrollIntoView());
      editor.view.focus();
    },
    [editor]
  );
  const insertPageLink = useCallback(
    (anchor, { href, title }) =>
      insertBlockAt(anchor, (schema) => schema.nodes.paragraph.create(null, schema.text(title, [schema.marks.link.create({ href })]))),
    [insertBlockAt]
  );
  // 일정 블록 (홈페이지 블록 편집기만 calendarBlock 노드를 안다)
  const insertCalendarBlock = useCallback(
    (anchor, page) => insertBlockAt(anchor, (schema) => schema.nodes.calendarBlock?.create({ page }) || null),
    [insertBlockAt]
  );
  // 목록 블록 (홈페이지 블록 편집기만 dbBlock 노드를 안다)
  const insertDbBlock = useCallback(
    (anchor, page) => insertBlockAt(anchor, (schema) => schema.nodes.dbBlock?.create({ page }) || null),
    [insertBlockAt]
  );
  // 위니버시티 콘텐츠 카드 (홈페이지 블록 편집기만 contentCardBlock 노드를 안다). 모양이 틀린 종류·번호는 넣지 않는다
  const insertContentCardBlock = useCallback(
    (anchor, { kind, id, title } = {}) =>
      insertBlockAt(anchor, (schema) =>
        isContentCard(kind, id) ? schema.nodes.contentCardBlock?.create({ kind, id: String(id), title: String(title || "") }) || null : null
      ),
    [insertBlockAt]
  );
  const pageAnchorRef = useRef(null);
  useEffect(() => () => pageAnchorRef.current?.stop(), []);
  // 하위 문서 만들기·페이지 링크: 바깥(askRef)에 묻는 동안 자리를 따라가다가 그 자리에 문서 링크 블록을 넣는다
  const askForPage = useCallback((askRef) => {
    if (!editor || editor.isDestroyed) return;
    // 슬래시 메뉴가 "/"를 지우고 편집기에 포커스를 돌려준 뒤에 자리를 재고 묻는다
    // (먼저 재면 "/"를 지우기 전 자리이고, 먼저 물으면 이름 입력란의 포커스를 편집기가 가져간다)
    setTimeout(() => {
      if (editor.isDestroyed) return;
      pageAnchorRef.current?.stop();
      // 묻는 동안 문서가 바뀌어도(다른 프로그램이 고쳐 다시 불러옴 등) 같은 자리를 가리키게 고칠 때마다 옮긴다
      const anchor = {
        pos: editor.state.selection.from,
        track: ({ transaction }) => {
          anchor.pos = transaction.mapping.map(anchor.pos);
        },
        stop: () => editor.off("transaction", anchor.track),
      };
      editor.on("transaction", anchor.track);
      pageAnchorRef.current = anchor;
      askRef.current?.({
        insertLink: (link) => insertPageLink(anchor, link),
        insertCalendar: (page) => insertCalendarBlock(anchor, page),
        insertDb: (page) => insertDbBlock(anchor, page),
        insertContentCard: (card) => insertContentCardBlock(anchor, card),
      });
    }, 0);
  }, [editor, insertPageLink, insertCalendarBlock, insertDbBlock, insertContentCardBlock]);
  // AI 쓰기: 고른 줄 아래에 상자(장식)를 띄운다. 넣기 전까지는 문서를 바꾸지 않는다
  const [aiBox, setAiBox] = useState(null);
  const closeAiBox = useCallback(() => {
    setAiBox((current) => {
      current?.anchor.stop();
      return null;
    });
    if (editor && !editor.isDestroyed) {
      if (aiPromptKey.getState(editor.state)?.dom) editor.view.dispatch(closeAiPrompt(editor.state.tr));
      editor.view.focus();
    }
  }, [editor]);
  const openAiWriter = useCallback(() => {
    if (!editor || editor.isDestroyed) return;
    setTimeout(() => {
      if (editor.isDestroyed) return;
      const { selection, doc } = editor.state;
      const anchor = {
        pos: selection.from,
        track: ({ transaction }) => {
          anchor.pos = transaction.mapping.map(anchor.pos);
        },
        stop: () => editor.off("transaction", anchor.track),
      };
      editor.on("transaction", anchor.track);
      const $from = doc.resolve(selection.from);
      editor.view.dispatch(openAiPrompt(editor.state.tr, $from.depth > 0 ? $from.after(1) : doc.content.size));
      const { dom } = aiPromptKey.getState(editor.state);
      setAiBox((current) => {
        current?.anchor.stop();
        return { dom, anchor };
      });
    }, 0);
  }, [editor]);
  // 장식이 사라지면(그 자리 글을 지움 등) 상자도 닫는다
  useEffect(() => {
    if (!editor || !aiBox) return undefined;
    const check = () => {
      if (aiPromptKey.getState(editor.state)?.dom !== aiBox.dom) {
        aiBox.anchor.stop();
        setAiBox(null);
      }
    };
    editor.on("transaction", check);
    return () => editor.off("transaction", check);
  }, [editor, aiBox]);
  const askAi = useCallback(
    async (prompt) => {
      const { state } = editor;
      const at = Math.min(aiBox?.anchor.pos ?? state.selection.from, state.doc.content.size);
      return onAiWriteRef.current({
        prompt,
        document: markdownRef.current || "",
        before: state.doc.textBetween(Math.max(0, at - 1500), at, "\n", " "),
        after: state.doc.textBetween(at, Math.min(state.doc.content.size, at + 600), "\n", " "),
      });
    },
    [editor, aiBox]
  );
  const insertAi = useCallback(
    (markdown) => {
      if (!aiBox) return;
      const { anchor } = aiBox;
      setAiBox(null);
      editor.view.dispatch(closeAiPrompt(editor.state.tr));
      insertBlockAt(anchor, (schema) => schema.nodeFromJSON(markdownToEditorDoc(markdown, manager).doc).content);
    },
    [editor, aiBox, insertBlockAt, manager]
  );

  // [[ 로 연 노트 링크: 고르는 동안 자리를 따라가다가 그 자리에 링크 글자를 넣는다 (블록이 아니라 글 안에)
  const askForInlineLink = useCallback(() => {
    if (!editor || editor.isDestroyed || !onLinkPageRef.current) return;
    pageAnchorRef.current?.stop();
    const anchor = {
      pos: editor.state.selection.from,
      track: ({ transaction }) => {
        anchor.pos = transaction.mapping.map(anchor.pos);
      },
      stop: () => editor.off("transaction", anchor.track),
    };
    editor.on("transaction", anchor.track);
    pageAnchorRef.current = anchor;
    onLinkPageRef.current({
      insertLink: ({ href, title }) => {
        anchor.stop();
        if (editor.isDestroyed || !href) return;
        const text = String(title || href);
        editor
          .chain()
          .focus()
          .insertContentAt(anchor.pos, { type: "text", text, marks: [{ type: "link", attrs: { href } }] })
          .unsetMark("link")
          .run();
      },
      // 고르지 않고 닫았다: 친 [[ 를 그 자리에 되돌린다 (글자로 [[ 를 쓰고 싶을 때도 쓸 수 있게)
      onCancel: () => {
        anchor.stop();
        if (editor.isDestroyed) return;
        editor.chain().focus().insertContentAt(anchor.pos, "[[").run();
      },
      inline: true,
    });
  }, [editor]);
  useEffect(() => {
    const storage = editor?.storage?.noteLinkTrigger;
    if (!storage) return undefined;
    storage.open = noteLinkTrigger && onLinkPage ? askForInlineLink : null;
    return () => {
      storage.open = null;
    };
  }, [editor, noteLinkTrigger, onLinkPage, askForInlineLink]);
  const createPage = useCallback(() => askForPage(onCreatePageRef), [askForPage]);
  const linkPage = useCallback(() => askForPage(onLinkPageRef), [askForPage]);
  const createHtmlPage = useCallback(() => askForPage(onCreateHtmlPageRef), [askForPage]);
  const createCalendar = useCallback(() => askForPage(onCreateCalendarRef), [askForPage]);
  const createDb = useCallback(() => askForPage(onCreateDbRef), [askForPage]);
  const pickCover = useCallback(() => onPickCoverRef.current?.(), []);
  const pickContent = useCallback(
    (group) => askForPage({ current: ({ insertContentCard }) => onPickContentRef.current?.({ group, insertCard: insertContentCard }) }),
    [askForPage]
  );

  const canCreatePage = Boolean(onCreatePage);
  const canLinkPage = Boolean(onLinkPage);
  const canCreateHtmlPage = Boolean(onCreateHtmlPage);
  const canCreateCalendar = Boolean(onCreateCalendar) && siteBlocks;
  const canCreateDb = Boolean(onCreateDb) && siteBlocks && !isBook;
  const canChart = hasChartTools && !isBook;
  const canPickCover = Boolean(onPickCover);
  const canPickContent = Boolean(onPickContent) && siteBlocks && !isBook;
  const canAiWrite = Boolean(onAiWrite);
  const blockItems = useMemo(
    () =>
      blockItemsFor({
        isBook,
        site: siteBlocks,
        pages: canCreatePage,
        linkPages: canLinkPage,
        files: Boolean(uploadAttachment),
        htmlPages: canCreateHtmlPage,
        calendar: canCreateCalendar,
        db: canCreateDb,
        chart: canChart,
        cover: canPickCover,
        ai: canAiWrite,
        content: canPickContent,
      }),
    [isBook, siteBlocks, canCreatePage, canLinkPage, uploadAttachment, canCreateHtmlPage, canCreateCalendar, canCreateDb, canChart, canPickCover, canAiWrite, canPickContent]
  );
  const slashContext = useMemo(
    () => ({ pickImages, pickAttachments, openTablePicker, createPage, linkPage, createHtmlPage, createCalendar, createDb, pickCover, pickContent, openAiWriter, notify }),
    [pickImages, pickAttachments, openTablePicker, createPage, linkPage, createHtmlPage, createCalendar, createDb, pickCover, pickContent, openAiWriter, notify]
  );

  // 편집 · 마크다운 원문 · 미리보기 탭
  const modeTabs = (
    <div className={styles.modeTabs} role="tablist" aria-label="편집 방식">
      {MODES.filter((item) => showPreview || item.value !== "preview").map((item) => (
        <button
          key={item.value}
          type="button"
          role="tab"
          aria-selected={mode === item.value}
          disabled={isUploading && mode !== item.value}
          className={classNames(styles.modeButton, { [styles.modeActive]: mode === item.value })}
          onClick={() => changeMode(item.value)}
          aria-label={item.short ? item.label : undefined}
        >
          {item.short ? (
            <>
              <span className={styles.modeLong} aria-hidden="true">{item.label}</span>
              <span className={styles.modeShort} aria-hidden="true">{item.short}</span>
            </>
          ) : (
            item.label
          )}
        </button>
      ))}
    </div>
  );
  const hasModeInfo = isUploading || Boolean(draftKey && draftHint);
  const modeInfo = hasModeInfo && (
    <span className={styles.modeInfo}>
      {isUploading && <span className={styles.uploading}>이미지 올리는 중…</span>}
      {draftKey && draftHint && (
        <span
          className={styles.saveHint}
          title={`${draftPlace}에만 보관돼요. 다른 컴퓨터·브라우저에서는 불러올 수 없어요.`}
        >
          작성 중인 글은 {draftPlace}에 자동 보관돼요. 오류가 나도 다시 열면 이전에 작업한 내용을 불러올 수 있어요.
        </span>
      )}
    </span>
  );

  return (
    <div
      className={classNames(styles.editor, className)}
      style={minHeight ? { "--content-editor-min-height": `${minHeight}px` } : undefined}
    >
      {/* 편집 화면에서는 탭이 서식 도구 맨 앞에 붙어 한 줄이 된다. 원문·미리보기에는 서식 도구가 없어 탭 줄만 있다.
          원문·미리보기의 탭 줄도 서식 도구처럼 화면 위에 붙어 다닌다. 원문의 찾기 막대는 그 아래에 붙는다. */}
      {mode !== "wysiwyg" ? (
        <div className={styles.modeSticky}>
          <div className={styles.modeBar} data-editor-mode-bar="">
            {modeTabs}
            {modeInfo}
          </div>
          {mode === "markdown" && findBar && <div className={overlayStyles.findDock}>{findBar}</div>}
        </div>
      ) : (
        hasModeInfo && (
          <div className={styles.modeBar} data-editor-mode-bar="">
            {modeInfo}
          </div>
        )
      )}

      {/* 편집기 인스턴스를 유지하려고 다른 모드에서도 숨겨 둔다 */}
      <div
        hidden={mode !== "wysiwyg"}
        onBlur={() => {
          // 노드 뷰의 textarea·언어 입력란은 ProseMirror의 blur 대상이 아니다.
          // 저장 버튼으로 이동하기 전에 이 입력에서 생긴 변경도 즉시 전달한다.
          if (pendingRef.current) flushEditor(editor);
        }}
      >
        <>
          {/* 불러올지 버릴지 먼저 고르게 창 가운데에 띄운다 */}
          {recovery && (
            <div className={styles.recoveryBackdrop}>
              <div
                className={styles.recoveryDialog}
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="content-editor-recovery-title"
                aria-describedby="content-editor-recovery-text"
              >
                <h2 id="content-editor-recovery-title" className={styles.recoveryTitle}>
                  저장하지 않은 글이 있어요
                </h2>
                <p id="content-editor-recovery-text" className={styles.recoveryText}>
                  {draftPlace}에 {new Date(recovery.savedAt).toLocaleString("ko-KR")}에 보관한 글이 남아 있어요. 불러올까요?
                  {recovery.stale && " 그 뒤에 다른 곳에서 저장된 내용이 있어요. 불러오면 지금 내용을 덮어써요."}
                </p>
                <div className={styles.recoveryActions}>
                  <button type="button" className={styles.recoveryButton} onClick={discardLocalDraft}>
                    버리기
                  </button>
                  <button
                    type="button"
                    className={classNames(styles.recoveryButton, styles.recoveryPrimary)}
                    onClick={restoreLocalDraft}
                    autoFocus
                  >
                    불러오기
                  </button>
                </div>
              </div>
            </div>
          )}
          <EditorToolbar
            editor={editor}
            onPickImage={pickImages}
            onPickTable={openTablePicker}
            onFind={openFind}
            fontStyles={fontStyles}
            callout={isBook || siteBlocks}
            scrollable={scrollToolbar}
            leading={mode === "wysiwyg" ? modeTabs : null}
          >
            {mode === "wysiwyg" && findBar}
          </EditorToolbar>
          {/* 함께 쓰는 문서는 내용을 협업 확장이 가져오므로 불러올 때 바꾼 결과(conversion)와 맞지 않는다. 원문 블록은 블록마다 보인다 */}
          {conversion.rawCount > 0 && !collaboration && (
            <p className={styles.rawNotice}>
              {conversion.isWholeRaw
                ? "이 문서는 위지위그로 옮기면 내용이 달라질 수 있어 원문 그대로 엽니다."
                : `위지위그로 옮기면 의미가 달라지는 부분 ${conversion.rawCount}곳은 "원문 블록"으로 보존했어요. 원문 블록은 두 번 누르거나 "원문 고치기"로 마크다운을 고쳐주세요.`}
            </p>
          )}
          {tablePicker && (
            <TableSizePicker position={tablePicker} onPick={insertTable} onClose={closeTablePicker} />
          )}
          {beforeContent}
          {/* 공개 화면 렌더러와 같은 래퍼(.mdRenderer > .wmde-markdown)를 씌워 같은 서식을 받는다.
              슬래시 메뉴·블록 핸들·서식 메뉴는 이 영역 기준 위치에 띄운다. */}
          <div
            ref={surfaceRef}
            className={classNames("mdRenderer", styles.surface)}
            // 메모 상자가 있으면 오른쪽 여백 자리를 낸다 (쓰는 곳의 CSS)
            data-memo-margin={showMemoMargin && memoMarginShown ? "" : undefined}
            data-color-mode={isBook ? undefined : isDarkMode ? "dark" : "light"}
          >
            <EditorContent editor={editor} className={styles.content} />
            {editor?.isEditable && (
              <>
                {/* 메뉴·핸들에서 오류가 나도 편집기와 쓰던 글은 남도록 하나씩 감싼다 */}
                <OverlayBoundary name="블록 핸들" editor={editor}>
                  <BlockHandle editor={editor} surfaceRef={surfaceRef} items={blockItems} copyOnAlt={siteBlocks && !isBook} blockLinks={blockLinks} />
                  <BlockSelectBox editor={editor} surfaceRef={surfaceRef} />
                  <BlockSelectMarks editor={editor} surfaceRef={surfaceRef} />
                </OverlayBoundary>
                <OverlayBoundary name="표 조작" editor={editor}>
                  <TableControls editor={editor} surfaceRef={surfaceRef} />
                </OverlayBoundary>
                <OverlayBoundary name="슬래시 메뉴" editor={editor}>
                  <SlashMenu editor={editor} surfaceRef={surfaceRef} items={blockItems} context={slashContext} />
                  {mentions?.load && <MentionMenu editor={editor} surfaceRef={surfaceRef} mentions={mentions} />}
                  {aiBox?.dom && canAiWrite && createPortal(<AiWriteBox onAsk={askAi} onInsert={insertAi} onClose={closeAiBox} />, aiBox.dom)}
                </OverlayBoundary>
                <OverlayBoundary name="서식 메뉴" editor={editor}>
                  <SelectionMenu
                    editor={editor}
                    surfaceRef={surfaceRef}
                    isBook={isBook}
                    site={siteBlocks}
                    memos={memos}
                    memoPin={memoPin}
                    openLink={canOpenLinks ? openLinkFromBubble : null}
                    // 위룸: 링크는 누르면 열리고(pageLinks.js clickOpen), 마우스를 올리면 말풍선(고치기·복사·지우기)이 뜬다
                    hoverLinks={siteBlocks && !isBook && canOpenLinks}
                  />
                  <ImageMenu editor={editor} surfaceRef={surfaceRef} floatingImages={floatingImages} />
                  {/* 교재 문법 그림(::img{…})의 대체 글·너비. 위룸도 교재의 :::figure 그림을 그림으로 연다 */}
                  {(isBook || siteBlocks) && <DirectiveImageBar editor={editor} surfaceRef={surfaceRef} isBook={isBook} />}
                  <ImagePropertiesDialog editor={editor} floatingImages={floatingImages} describeImage={describeImage} />
                  <MemoPopover
                    editor={editor}
                    surfaceRef={surfaceRef}
                    replies={memoReplies}
                    ownOnly={memoEditOwn}
                    me={{ id: memoAuthorId, name: memoAuthor }}
                    pinMode={memoPin}
                  />
                </OverlayBoundary>
                {showMemoMargin && (
                  <OverlayBoundary name="메모 여백" editor={editor}>
                    <MemoMargin editor={editor} surfaceRef={surfaceRef} onPresence={setMemoMarginShown} />
                  </OverlayBoundary>
                )}
              </>
            )}
            {/* 보기만 하는 문서: 블록 링크를 주는 곳(위룸)이면 ⋮⋮ 로 링크 복사·즐겨찾기만 한다 */}
            {editor && !editor.isEditable && blockLinks && (
              <OverlayBoundary name="블록 핸들" editor={editor}>
                <BlockHandle editor={editor} surfaceRef={surfaceRef} items={blockItems} blockLinks={blockLinks} readOnly />
              </OverlayBoundary>
            )}
          </div>
          <input
            ref={imageInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            multiple
            hidden
            // 폼 라이브러리 CSS(antd .ant-form input[type=file] { display: block })가 hidden을 덮지 않게 한다
            style={{ display: "none" }}
            onChange={(event) => {
              const picked = Array.from(event.target.files || []);
              event.target.value = "";
              // '모든 파일'로 고른 그리지 못하는 그림(HEIC 등)은 첨부 파일로 넣거나, 파일 올리기가 없으면 알린다
              const files = picked.filter(isImageFile);
              const rest = picked.filter((file) => !isImageFile(file));
              if (rest.length && uploadAttachmentRef.current) insertEditorAttachments(rest);
              else if (rest.length) notify(UNDRAWABLE_IMAGE, "error");
              if (files.length) insertImageFromPicker(files);
            }}
          />
          {uploadAttachment && (
            <input
              ref={attachmentInputRef}
              type="file"
              multiple
              hidden
              style={{ display: "none" }}
              onChange={(event) => {
                const files = Array.from(event.target.files || []);
                event.target.value = "";
                if (files.length) insertEditorAttachments(files);
              }}
            />
          )}
        </>
      </div>

      {mode === "markdown" && (
        <div className={styles.markdownWrap}>
          {findBar && textMatches.matches.length > 0 && (
            // 찾은 자리를 입력란 뒤에 칠한다 (입력란과 같은 글꼴·여백으로 같은 글을 투명하게 그린다)
            <div ref={highlightRef} className={classNames(styles.markdownArea, styles.markdownHighlights)} aria-hidden="true">
              {renderTextMatches(markdownText, textMatches)}
            </div>
          )}
        <textarea
          ref={markdownAreaRef}
          className={styles.markdownArea}
          // 비제어로 둔다 (값은 아래 useLayoutEffect가 넣는다). 제어 컴포넌트는 칠 때마다 React가 defaultValue를 다시 써서
          // Chromium이 입력을 한 단계로 묶지 못하고 Ctrl+Z가 한 글자씩 되돌렸다.
          readOnly={Boolean(collaboration)}
          spellCheck={false}
          aria-label={`${ariaLabel} (마크다운 원문)`}
          onChange={(event) => {
            setMarkdownText(event.target.value);
            emitChange(event.target.value);
          }}
          onPaste={handleMarkdownPaste}
          onKeyDown={(event) => {
            // 글 편집기 키 (Tab 들여쓰기, Enter 목록 잇기, Ctrl+B·I·K, Alt+↑↓ 줄 옮기기, markdownKeys.js). 한글 조합 중에는 끼어들지 않는다
            // Esc 바로 다음 Tab·Shift+Tab은 입력란이 받지 않는다: 키보드만으로 원문 보기를 나가는 길
            const escaped = sourceEscapeRef.current;
            // Shift 등 수정 키만 누른 것은 기억을 지우지 않는다 (Esc 다음 Shift+Tab도 밖으로)
            if (!["Shift", "Control", "Alt", "Meta", "CapsLock"].includes(event.key)) sourceEscapeRef.current = event.key === "Escape";
            if (editorShortcuts && !collaboration && !event.nativeEvent.isComposing && event.keyCode !== 229 && !(escaped && event.key === "Tab")) {
              const area = event.currentTarget;
              const edit = markdownKeyEdit(area.value, area.selectionStart, area.selectionEnd, event, { isMac: IS_MAC });
              if (edit) {
                event.preventDefault();
                applyTextareaEdit(area, edit);
                return;
              }
            }
            const mod = event.ctrlKey || event.metaKey;
            const key = event.key.toLowerCase();
            if (mod && !event.altKey && key === "f") {
              event.preventDefault();
              openFind(false);
            } else if ((event.ctrlKey && !event.metaKey && key === "h") || (mod && event.altKey && key === "f")) {
              event.preventDefault();
              openFind(true);
            }
          }}
          onScroll={(event) => {
            if (highlightRef.current) highlightRef.current.scrollTop = event.currentTarget.scrollTop;
          }}
        />
        </div>
      )}

      {mode === "preview" && <div className={styles.preview}>{renderPreview?.(markdownRef.current)}</div>}
    </div>
  );
};

export default ContentEditor;
