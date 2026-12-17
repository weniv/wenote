import { SAMPLE_CHART } from "./chartBlock.js";

const SAMPLE_MERMAID = ["flowchart LR", "  A[시작] --> B{조건}", "  B -->|예| C[하나]", "  B -->|아니오| D[둘]"].join("\n");
// 편집기 블록 목록: 슬래시(/) 메뉴로 새 블록을 넣고, 블록 핸들 메뉴로 블록 종류를 바꿀 때 함께 쓴다.
//
// insert(chain, context): 슬래시를 친 빈 줄을 그 블록으로 바꾼다.
// turnInto(chain): 핸들로 고른 블록(선택 범위)을 그 블록으로 바꾼다. 없으면 "바꾸기" 목록에 나오지 않는다.
// icon: 메뉴에 보이는 글자(¶, H1 등) 또는 Heroicons 아이콘 "hero:이름" (components/EditorIcon.jsx). 이모지는 쓰지 않는다.
// bookOnly: 교재 원고 문법(지시문)이라 교재 편집기에서만 보인다. 블로그·게시판 공개 화면은 지시문을 그리지 못한다.
// pagesOnly: 하위 문서를 만들 수 있는 곳(편집기에 onCreatePage를 준 곳, 데스크톱 앱)에서만 보인다.
// linkPagesOnly: 있는 문서를 골라 링크할 수 있는 곳(편집기에 onLinkPage를 준 곳, 위룸)에서만 보인다.
// siteOnly: 홈페이지 블록을 켠 편집기(siteBlocks, 위룸)에서만 보인다. siteOk: 교재 블록이지만 홈페이지 블록 편집기에서도 보인다.
//   홈페이지 블록 편집기에서 이 둘은 group "site"가 되어 메뉴 맨 아래 '웹 공개용 블록' 칸에 따로 모인다 (SlashMenu).
// roomOk: 교재 블록이지만 위룸(홈페이지 블록 편집기)에서도 보통 블록으로 보인다 (콜아웃·토글·2단). roomOnly: 위룸에서만 보인다 (임베드).
// siteHint: 홈페이지 블록 편집기(위룸)에서 hint 대신 보이는 설명 (교재 문법 대신 쓰임새).
// effect: insert가 창을 열거나 알림을 띄운다 (미리 해 볼 수 없어 슬래시 메뉴가 넣을 수 있는지 따지지 않는다).
// cellOk: 표 칸 안에서도 슬래시 메뉴에 보인다. 마크다운 표 칸에는 글 한 줄(과 그림)만 들어가므로 나머지 블록은 칸 안에서 숨긴다.
// htmlPagesOnly·calendarOnly·coverOnly·aiOnly·contentOnly: 쓰는 곳이 하위 HTML 문서(onCreateHtmlPage)·일정(onCreateCalendar)·
//   표지(onPickCover)·AI 쓰기(onAiWrite)·위니버시티 콘텐츠 카드 고르기(onPickContent)를 줄 때만 보인다 (위룸).

import { tableOfContents } from "./headingSlug";
import { TextSelection } from "@tiptap/pm/state";
import { wrapIn } from "@tiptap/pm/commands";
import { liftListItem } from "@tiptap/pm/schema-list";
import { canJoin, liftTarget } from "@tiptap/pm/transform";
import { Fragment } from "@tiptap/pm/model";
import { requestEmbedFocus } from "./bookSyntax";
import { calloutKind } from "./calloutIcons";
import { hangulToLatin, latinToJamo, toChosung, toJamo } from "./hangulSearch";

const CALLOUT_ATTRS = { name: "div", fence: ":::", attrs: "{.callout}" };
// 토글: 제목 줄 + 빈 줄 하나. 넣은 뒤 커서는 제목에 둔다
const TOGGLE_CONTENT = { type: "toggleBlock", content: [{ type: "toggleSummary" }, { type: "paragraph" }] };

/** 방금 넣은 토글의 제목으로 커서를 옮긴다 (넣고 나면 커서가 안쪽 빈 줄에 있다) */
const focusToggleSummary = ({ tr }) => {
  const { $from } = tr.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if ($from.node(depth).type.name !== "toggleBlock") continue;
    tr.setSelection(TextSelection.near(tr.doc.resolve($from.before(depth) + 2)));
    return true;
  }
  return true;
};
// 단 나누기 (11/12 요청 '최소판'): 새 노드 없이 상자 두 겹 — 바깥 :::div{.columns} 안에 단마다 :::div{.column}.
// 울타리(:::)는 쓸 때 겹친 깊이만큼 늘어난다(bookSyntax containerFenceLength). 좁은 화면·인쇄에서는 위아래로 쌓인다 (_roomBlocks.scss room-columns)
export const columnsContent = (count) => ({
  type: "directiveContainer",
  attrs: { name: "div", fence: ":::", attrs: "{.columns}" },
  content: Array.from({ length: count }, () => ({
    type: "directiveContainer",
    attrs: { name: "div", fence: ":::", attrs: "{.column}" },
    content: [{ type: "paragraph" }],
  })),
});
const isColumns = (node) => node.type.name === "directiveContainer" && /(^|\s|\{)\.columns(?=[\s}])/.test(node.attrs.attrs || "");

/** 방금 넣은 단 나누기의 첫째 단으로 커서를 옮긴다 (넣고 나면 커서가 마지막 단에 있다) */
const focusFirstColumn = ({ tr }) => {
  const { $from } = tr.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    if (!isColumns($from.node(depth))) continue;
    tr.setSelection(TextSelection.near(tr.doc.resolve($from.before(depth) + 2)));
    return true;
  }
  return true;
};
const BOX_ATTRS = { name: "div", fence: ":::", attrs: "{.box}" };
const HTML_PLAY_ATTRS = { name: "div", fence: ":::", attrs: "{.htmlPlay}" };
const BUTTON_ATTRS = { name: "a", fence: "::", attrs: '{.btn-link href="" target="_blank"}' };
// 홈페이지 블록: 소개 상자(:::hero 안에 큰 제목·한두 문장)
const HERO_CONTENT = {
  type: "directiveContainer",
  attrs: { name: "hero", fence: ":::", attrs: "" },
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "큰 제목" }] },
    { type: "paragraph", content: [{ type: "text", text: "한두 문장으로 소개를 적어 주세요." }] },
  ],
};

/** 방금 넣은 소개 블록의 '큰 제목' 글자를 골라 둔다 (바로 덮어 쓰게. 그대로 두면 공개 화면에 '큰 제목'이 남는다) */
const selectHeroTitle = ({ tr }) => {
  const { $from } = tr.selection;
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name !== "directiveContainer" || node.attrs.name !== "hero") continue;
    const heading = node.firstChild;
    if (heading?.type.name !== "heading") return true;
    const start = $from.before(depth) + 2;
    tr.setSelection(TextSelection.create(tr.doc, start, start + heading.content.size));
    return true;
  }
  return true;
};

const LIST_ITEM_TYPES = new Set(["listItem", "taskItem"]);

/**
 * 블록 바꾸기의 첫 단계: 고른 글 줄을 본문 문단으로 되돌린다. 목록 항목이면 그 목록에서만 한 단계씩 꺼내고
 * (하위 항목은 따라 나온다), 인용·콜아웃·토글 같은 상자는 그대로 둔다. Tiptap clearNodes는 상자 밖까지 꺼내서
 * 콜아웃 안 문단을 제목으로 바꾸면 콜아웃 밖으로 나갔고, 하위 항목이 있는 항목은 꺼내지 못해 바뀌지 않았다.
 */
// 항목 꺼내기는 Tiptap commands.liftListItem 대신 ProseMirror 명령에 tr을 그대로 비춘 상태를 준다.
// commands의 상태는 명령 하나 안에서 선택·문서를 처음 값으로 들고 있어서, 두 번째 꺼내기(Tab으로 들여쓴 하위 항목)가
// 이미 바뀐 문서에 예전 위치로 꺼내려다 "Gap is not a flat range"를 던졌고, 하위 항목은 블록 바꾸기가 되지 않았다 (11/18 위룸).
const trState = (tr) => ({
  get doc() {
    return tr.doc;
  },
  get selection() {
    return tr.selection;
  },
  get tr() {
    return tr;
  },
  schema: tr.doc.type.schema,
});

const clearOwn = (chain) =>
  chain.command(({ tr, commands }) => {
    for (let step = 0; step < 12; step += 1) {
      const { $from } = tr.selection;
      const item = $from.depth > 1 ? $from.node(-1) : null;
      if (!item || !LIST_ITEM_TYPES.has(item.type.name) || $from.index(-1) !== 0) break;
      if (!liftListItem(item.type)(trState(tr), () => {})) break;
    }
    if (tr.selection.$from.parent.type.name !== "paragraph") commands.setNode("paragraph");
    return true;
  });

export const BLOCK_ITEMS = [
  {
    // 쓰는 곳이 AI 쓰기(onAiWrite)를 줄 때만 맨 위에 보인다 (위룸 직원). 고른 줄 아래에 부탁 상자를 띄운다
    key: "aiWrite",
    effect: true,
    label: "AI 쓰기",
    hint: "부탁하면 AI가 글을 써요",
    icon: "hero:sparkles",
    aiOnly: true,
    keywords: ["ai", "gpt", "claude", "에이아이", "인공지능", "써줘", "요약", "초안", "정리", "번역"],
    insert: (chain, context) => {
      context.openAiWriter?.();
      return chain;
    },
  },
  {
    key: "paragraph",
    label: "본문",
    hint: "일반 문단",
    icon: "hero:bars-3-bottom-left",
    keywords: ["text", "paragraph", "본문", "문단", "글"],
    insert: (chain) => chain.setParagraph(),
    turnInto: (chain) => clearOwn(chain),
  },
  ...[1, 2, 3].map((level) => ({
    key: `heading${level}`,
    label: `제목 ${level}`,
    hint: "#".repeat(level),
    icon: `hero:h${level}`,
    keywords: [`h${level}`, "heading", "title", "제목", `제목${level}`, "#".repeat(level)],
    insert: (chain) => chain.setHeading({ level }),
    turnInto: (chain) => clearOwn(chain).setHeading({ level }),
  })),
  {
    key: "bulletList",
    label: "글머리 목록",
    hint: "-",
    icon: "hero:list-bullet",
    keywords: ["bullet", "list", "ul", "목록", "글머리", "리스트"],
    insert: (chain) => chain.toggleBulletList(),
    turnInto: (chain) => clearOwn(chain).toggleBulletList(),
  },
  {
    key: "orderedList",
    label: "번호 목록",
    hint: "1.",
    icon: "hero:numbered-list",
    keywords: ["number", "ordered", "list", "ol", "번호", "목록", "순서"],
    insert: (chain) => chain.toggleOrderedList(),
    turnInto: (chain) => clearOwn(chain).toggleOrderedList(),
  },
  {
    key: "taskList",
    label: "체크 목록",
    hint: "- [ ]",
    icon: "hero:check-circle",
    keywords: ["todo", "task", "check", "체크", "할일", "할 일"],
    insert: (chain) => chain.toggleTaskList(),
    turnInto: (chain) => clearOwn(chain).toggleTaskList(),
  },
  {
    key: "blockquote",
    label: "인용",
    hint: ">",
    // 위룸은 줄 맨 앞 '" '가 인용이다 ("> "는 토글, markdownInput.js QuoteInput)
    siteHint: "\"",
    icon: "hero:chat-bubble-bottom-center-text",
    keywords: ["quote", "blockquote", "인용"],
    insert: (chain) => chain.toggleBlockquote(),
    turnInto: (chain) => clearOwn(chain).toggleBlockquote(),
  },
  {
    key: "codeBlock",
    label: "코드",
    hint: "```",
    icon: "hero:code-bracket-square",
    keywords: ["code", "코드", "```"],
    insert: (chain) => chain.setCodeBlock(),
    turnInto: (chain) => clearOwn(chain).setCodeBlock(),
  },
  {
    key: "mermaid",
    label: "다이어그램",
    hint: "Mermaid 순서도·관계도",
    icon: "hero:squares-2x2",
    keywords: ["mermaid", "diagram", "flowchart", "flow", "sequence", "다이어그램", "순서도", "흐름도", "관계도", "머메이드"],
    // 예시가 든 Mermaid 코드 블록 (코드를 고치면 아래 그림이 바뀐다)
    insert: (chain) => chain.insertContent({ type: "codeBlock", attrs: { language: "mermaid" }, content: [{ type: "text", text: SAMPLE_MERMAID }] }),
  },
  {
    key: "callout",
    label: "콜아웃",
    hint: ":::div{.callout}",
    siteHint: "눈에 띄는 안내 상자",
    icon: "hero:information-circle",
    bookOnly: true,
    roomOk: true,
    keywords: ["callout", "콜아웃", "강조", "알림", "안내", "상자", "주의", "경고", "팁", "도움말"],
    insert: (chain) => chain.wrapIn("directiveContainer", CALLOUT_ATTRS),
    turnInto: (chain) => clearOwn(chain).wrapIn("directiveContainer", CALLOUT_ATTRS),
  },
  {
    key: "toggle",
    label: "토글",
    hint: ">",
    icon: "hero:chevron-right",
    // 교재에서도 쓴다 (2026-12-03, 교재는 <details><summary>로 저장 — bookSyntax.js DetailsToggleBlock)
    bookOnly: true,
    roomOk: true,
    keywords: ["toggle", "details", "fold", "collapse", "토글", "접기", "펼치기", "접는", "숨기기", "정답", "faq"],
    insert: (chain) => chain.insertContent(TOGGLE_CONTENT).command(focusToggleSummary),
  },
  {
    key: "columns2",
    label: "2단",
    hint: "글·그림을 두 칸에 나란히",
    icon: "hero:columns-2",
    // 교재에서도 쓴다 (2026-12-03, 교재 공개 화면은 BookMarkdown.scss .columns). 블로그·게시판은 지시문을 그리지 못해 뺀다
    bookOnly: true,
    roomOk: true,
    keywords: ["columns", "column", "layout", "2단", "두 단", "단 나누기", "나란히", "칸 나누기", "레이아웃", "배치"],
    insert: (chain) => chain.insertContent(columnsContent(2)).command(focusFirstColumn),
  },
  {
    key: "columns3",
    label: "3단",
    hint: "글·그림을 세 칸에 나란히",
    icon: "hero:view-columns",
    // 교재에서도 쓴다 (2026-12-03, 교재 공개 화면은 BookMarkdown.scss .columns). 블로그·게시판은 지시문을 그리지 못해 뺀다
    bookOnly: true,
    roomOk: true,
    keywords: ["columns", "column", "layout", "3단", "세 단", "단 나누기", "나란히", "칸 나누기", "레이아웃", "배치"],
    insert: (chain) => chain.insertContent(columnsContent(3)).command(focusFirstColumn),
  },
  {
    key: "box",
    label: "박스",
    hint: ":::div{.box}",
    siteHint: "회색 바탕 상자",
    icon: "hero:stop",
    bookOnly: true,
    roomOk: true,
    keywords: ["box", "박스", "상자"],
    insert: (chain) => chain.wrapIn("directiveContainer", BOX_ATTRS),
    turnInto: (chain) => clearOwn(chain).wrapIn("directiveContainer", BOX_ATTRS),
  },
  {
    // HTML/CSS 교재의 "결과 미리보기" 예제 상자 (:::div{.htmlPlay} 안 ```html 코드). 교재 원고에 아주 흔하다.
    key: "htmlPlay",
    label: "HTML 실습",
    hint: ":::div{.htmlPlay} + ```html",
    siteHint: "HTML·CSS를 쓰면 결과가 바로 보이는 실습",
    icon: "hero:code-bracket-square",
    bookOnly: true,
    roomOk: true,
    keywords: ["html", "htmlplay", "실습", "예제", "코드"],
    insert: (chain) => chain.setCodeBlock({ language: "html" }).wrapIn("directiveContainer", HTML_PLAY_ATTRS),
  },
  {
    // 형광펜 단락: <highlight> 줄 · 문장 · </highlight> 줄 (교재 원고에 흔하다, bookSyntax.js HighlightBlock)
    key: "highlightBlock",
    label: "형광펜 문단",
    hint: "<highlight>…</highlight>",
    icon: "hero:pencil-square",
    bookOnly: true,
    keywords: ["highlight", "형광펜", "강조", "하이라이트"],
    insert: (chain) => chain.setNode("highlightBlock"),
    turnInto: (chain) => clearOwn(chain).setNode("highlightBlock"),
  },
  {
    key: "button",
    label: "링크 버튼",
    hint: "::a[…]{.btn-link}",
    siteHint: "신청·연락 단추",
    icon: "hero:arrow-top-right-on-square",
    bookOnly: true,
    // 위룸에서는 보통 블록 칸에 둔다 (맨 아래 '웹 공개용 블록' 칸에 숨어 있어 찾지 못했다, 2026-11-12)
    roomOk: true,
    keywords: ["button", "link", "btn", "버튼", "링크", "신청", "단추"],
    insert: (chain) => chain.setNode("directiveLeaf", BUTTON_ATTRS),
  },
  {
    key: "hero",
    label: "소개",
    hint: "큰 제목과 한두 문장",
    icon: "hero:sparkles",
    siteOnly: true,
    keywords: ["hero", "intro", "소개", "히어로", "첫 화면", "배너"],
    insert: (chain) => chain.insertContent(HERO_CONTENT).command(selectHeroTitle),
  },
  {
    key: "subpages",
    label: "하위 페이지 카드",
    hint: "고른 페이지를 카드로",
    icon: "hero:squares-2x2",
    siteOnly: true,
    keywords: ["subpages", "cards", "카드", "하위", "페이지", "목록", "모음", "묶음"],
    // 빈 묶음을 넣는다. 묶음 아래 '+ 새 페이지'로 더하거나 페이지 블록을 끌어다 넣은 것만 카드가 된다 (bookSyntax.js SubpageCards)
    insert: (chain) => chain.insertContent({ type: "subpageCards" }),
  },
  {
    key: "embed",
    effect: true,
    label: "임베드",
    hint: "YouTube·지도·교재·강의 넣기",
    icon: "hero:play-circle",
    roomOnly: true,
    // 위니버시티 교재·강의 주소는 위룸이 콘텐츠 카드로 바꾼다 (EmbedBlock storage.resolveCard, 10/27 '/교재'·'/강의' 대신)
    keywords: ["embed", "youtube", "video", "map", "figma", "slides", "임베드", "유튜브", "영상", "동영상", "지도", "피그마", "슬라이드", "구글", "퍼가기", "교재", "교안", "강의", "vod", "위니버시티"],
    insert: (chain) => {
      requestEmbedFocus();
      return chain.insertContent({ type: "embedBlock", attrs: { src: "" } });
    },
  },
  // 위니버시티 콘텐츠 카드 (위룸): 쓰는 곳(onPickContent)이 고르기 창을 열고, 고른 것을 이 자리에 카드로 넣는다.
  // 교재·강의 카드(/교재·/강의)는 메뉴에서 뺐다(교안·VOD는 임베드로 넣는다). 이미 넣은 카드는 그대로 보인다
  {
    key: "problemCard",
    effect: true,
    label: "문제",
    hint: "알고리즘·SQL 문제 카드",
    icon: "hero:code-bracket",
    contentOnly: true,
    keywords: ["problem", "algorithm", "algo", "sql", "coding", "문제", "알고리즘", "코딩", "코테", "카드", "위니버시티"],
    insert: (chain, context) => {
      context.pickContent?.("problem");
      return chain;
    },
  },
  {
    key: "divider",
    label: "구분선",
    hint: "---",
    icon: "hero:minus",
    keywords: ["divider", "hr", "line", "구분선", "선", "---"],
    insert: (chain) => chain.setHorizontalRule(),
  },
  {
    key: "toc",
    effect: true,
    label: "목차",
    hint: "제목으로 링크 목록",
    icon: "hero:numbered-list",
    keywords: ["toc", "contents", "table of contents", "목차", "차례"],
    // 지금 문서의 제목(1~3단계)으로 링크 목록을 만든다. 제목을 바꾸면 다시 넣는다 (GitHub 목차처럼 저절로 바뀌지는 않는다).
    insert: (chain, context) =>
      chain.command(({ state, commands }) => {
        const list = tableOfContents(state.doc);
        if (!list) {
          context.notify?.("제목을 넣은 뒤에 목차를 만들 수 있어요.", "info");
          return true;
        }
        return commands.insertContent(state.schema.nodes.tableOfContentsBlock ? { type: "tableOfContentsBlock", content: [list] } : list);
      }),
  },
  {
    key: "table",
    effect: true,
    label: "표",
    hint: "크기 고르기",
    icon: "hero:table-cells",
    keywords: ["table", "표", "테이블"],
    // 행·열 수는 표 크기 고르기 창에서 마우스로 고른다
    insert: (chain, context) => {
      context.openTablePicker?.();
      return chain;
    },
  },
  {
    key: "image",
    effect: true,
    cellOk: true,
    label: "이미지",
    hint: "파일 올리기",
    icon: "hero:photo",
    // 도장·서명도 그림으로 넣고, 그림 메뉴의 '맨 앞으로'(글 위에 겹쳐 놓기)로 띄운다
    keywords: ["image", "img", "picture", "이미지", "사진", "그림", "stamp", "sign", "도장", "직인", "서명", "사인"],
    insert: (chain, context) => {
      context.pickImages?.();
      return chain;
    },
  },
  {
    key: "cover",
    effect: true,
    label: "표지",
    hint: "페이지 맨 위 그림",
    icon: "hero:photo",
    coverOnly: true,
    keywords: ["cover", "banner", "header", "표지", "커버", "배너", "머리 그림"],
    // 표지는 본문이 아니라 페이지 속성이다: 쓰는 곳이 표지 고르기를 연다
    insert: (chain, context) => {
      context.pickCover?.();
      return chain;
    },
  },
  {
    // 쓰는 곳이 파일을 올릴 곳(uploadAttachment)을 줄 때만 보인다 (위룸). SVG는 그림으로, 나머지는 파일 링크로 넣는다
    key: "file",
    effect: true,
    cellOk: true,
    label: "파일",
    hint: "PDF·SVG·HTML 등 올리기",
    icon: "hero:paper-clip",
    keywords: ["file", "attach", "pdf", "svg", "html", "zip", "파일", "첨부", "올리기"],
    filesOnly: true,
    insert: (chain, context) => {
      context.pickAttachments?.();
      return chain;
    },
  },
  {
    key: "page",
    effect: true,
    label: "하위 문서",
    hint: "이 문서 아래에 새 문서",
    icon: "hero:document-plus",
    pagesOnly: true,
    keywords: ["page", "subpage", "document", "doc", "하위", "하위 문서", "새 문서", "문서", "페이지", "노트"],
    // 이름을 물은 뒤 문서를 만들고 이 자리에 그 문서로 가는 링크를 넣는다 (ContentEditor의 createPage)
    insert: (chain, context) => {
      context.createPage?.();
      return chain;
    },
  },
  {
    key: "pageLink",
    effect: true,
    cellOk: true,
    label: "페이지 링크",
    hint: "있는 문서를 골라 링크",
    icon: "hero:link",
    linkPagesOnly: true,
    keywords: ["link", "page", "mention", "링크", "페이지 링크", "문서 링크", "연결", "언급", "[["],
    // 바깥(onLinkPage)에서 문서를 고르게 한 뒤 이 자리에 그 문서로 가는 링크를 넣는다 (ContentEditor의 linkPage)
    insert: (chain, context) => {
      context.linkPage?.();
      return chain;
    },
  },
  {
    key: "calendar",
    effect: true,
    label: "일정",
    hint: "이 자리에 달력",
    icon: "hero:calendar",
    calendarOnly: true,
    keywords: ["calendar", "schedule", "event", "일정", "달력", "캘린더", "스케줄"],
    // 쓰는 곳이 일정을 만들고 그 번호를 돌려주면 이 자리에 일정 블록을 넣는다 (ContentEditor의 createCalendar)
    insert: (chain, context) => {
      context.createCalendar?.();
      return chain;
    },
  },
  {
    key: "db",
    effect: true,
    label: "목록",
    hint: "표·보드로 보는 페이지 목록",
    icon: "hero:table-cells",
    dbOnly: true,
    keywords: ["db", "database", "table", "board", "kanban", "list", "목록", "데이터베이스", "표", "보드", "칸반", "회의록"],
    // 쓰는 곳이 목록을 만들거나 고른 뒤 그 번호를 돌려주면 이 자리에 목록 블록을 넣는다 (ContentEditor의 createDb)
    insert: (chain, context) => {
      context.createDb?.();
      return chain;
    },
  },
  {
    key: "chart",
    label: "그래프",
    hint: "막대·선·산점도·원, CSV로",
    icon: "hero:chart-bar",
    chartOnly: true,
    keywords: ["chart", "graph", "plot", "bar", "line", "scatter", "pie", "csv", "그래프", "차트", "막대", "선", "산점도", "원그래프", "도넛"],
    // 예시 자료가 든 그래프 블록 (도구 줄에서 CSV를 올리거나 고친다)
    insert: (chain) => chain.insertContent({ type: "codeBlock", attrs: { language: "chart" }, content: [{ type: "text", text: SAMPLE_CHART }] }),
  },
  {
    key: "raw",
    label: "원문 블록",
    hint: "마크다운 그대로",
    icon: "hero:document-text",
    keywords: ["raw", "markdown", "html", "원문", "마크다운"],
    insert: (chain) =>
      chain.insertContent({ type: "rawMarkdown", attrs: { source: "", kind: "원문" } }),
  },
  {
    // 하위 문서는 늘 마크다운 노트다. HTML 파일(발표 자료 등)을 올려 하위 문서로 두는 것은 따로 고른다 (메뉴 아래쪽).
    // 쓰는 곳(onCreateHtmlPage)이 파일을 고르게 하고 올린 뒤 링크를 넣는다
    key: "htmlPage",
    effect: true,
    label: "하위 HTML 문서",
    hint: "HTML 파일 올리기",
    icon: "hero:code-bracket",
    htmlPagesOnly: true,
    keywords: ["html", "page", "subpage", "하위", "하위 문서", "html 문서", "웹 문서", "파일", "올리기", "업로드", "발표"],
    insert: (chain, context) => {
      context.createHtmlPage?.();
      return chain;
    },
  },
];

/**
 * 블록(pos에서 시작하는 노드)의 첫 글 줄 범위 { from, to }. 글 줄이 없으면 null.
 * 목록 항목은 하위 항목을 뺀 자기 글 줄만이다.
 */
export const firstTextblockRange = (doc, pos) => {
  const node = doc.nodeAt(pos);
  if (!node) return null;
  if (node.isTextblock) return { from: pos + 1, to: pos + node.nodeSize - 1 };
  let found = null;
  node.descendants((child, offset) => {
    if (found) return false;
    if (!child.isTextblock) return true;
    const start = pos + 1 + offset;
    found = { from: start + 1, to: start + child.nodeSize - 1 };
    return false;
  });
  return found;
};

/**
 * 블록 메뉴 '블록 바꾸기': pos 블록을 item 블록으로 바꾼다. 문서가 바뀌었으면 true.
 * 블록 첫 글 줄만 골라 바꾼다. 전에는 블록 전체(목록 항목이면 하위 항목까지, 앞뒤 경계 포함)를 골라서
 * 가운데 항목을 제목으로 바꾸면 다음 항목까지 제목이 되었고, 하위 항목이 있는 항목은 RangeError로 메뉴가 멈췄다 (10/28 블록 점검).
 * 바꿀 수 없는 모양(하위 항목이 있는 항목 → 제목 등)이면 문서를 그대로 둔다.
 */
const LIST_ITEM_OF = { bulletList: "listItem", orderedList: "listItem", taskList: "taskItem" };

/** 같은 종류의 목록이면 이어 붙인다 (떼어 둔 채 저장하면 다시 열 때 한 목록이 되어 모양이 바뀐다) */
const joinIfSameList = (tr, pos) => {
  const $pos = tr.doc.resolve(pos);
  const { nodeBefore, nodeAfter } = $pos;
  if (nodeBefore && nodeAfter && nodeBefore.type === nodeAfter.type && LIST_ITEM_OF[nodeBefore.type.name] && canJoin(tr.doc, pos)) tr.join(pos);
};

/**
 * 목록 항목을 다른 목록(글머리·번호·체크)으로 바꾸는 거래. 그 항목만 같은 자리·같은 들여쓰기에서 목록 종류를 바꾸고
 * 하위 항목은 그대로 따라간다. 앞뒤 항목은 원래 목록으로 남는다.
 * 전에는 본문으로 꺼낸 뒤 다시 감싸서 Tab으로 들여쓴 항목이 맨 바깥 목록이 되었다 (11/18 위룸).
 * 목록 항목이 아니거나 바꿀 수 없으면 null, 이미 그 목록이면 false.
 */
export const relistItemTransaction = (state, pos, listName) => {
  const itemName = LIST_ITEM_OF[listName];
  const node = state.doc.nodeAt(pos);
  if (!itemName || !node || !LIST_ITEM_TYPES.has(node.type.name)) return null;
  const $pos = state.doc.resolve(pos);
  const list = $pos.parent;
  if (!LIST_ITEM_OF[list.type.name]) return null;
  const { schema } = state;
  const listType = schema.nodes[listName];
  const itemType = schema.nodes[itemName];
  if (!listType || !itemType) return null;
  const tr = state.tr;
  if (list.type === listType) {
    // 체크 상자 없는 할 일 항목(섞인 목록의 보통 항목)을 체크 목록으로: 체크 상자만 단다
    if (!node.attrs.plain) return false;
    return tr.setNodeMarkup(pos, undefined, { ...node.attrs, plain: false, checked: false });
  }
  const keep = (type, attrs) => Object.fromEntries(Object.entries(attrs).filter(([key]) => key in type.attrs && key !== "plain" && key !== "checked"));
  if (!itemType.validContent(node.content)) return null;
  const item = itemType.create(keep(itemType, node.attrs), node.content, node.marks);
  const relisted = listType.create(keep(listType, list.attrs), item);
  const index = $pos.index();
  const parts = [];
  if (index > 0) parts.push(list.copy(list.content.cut(0, pos - $pos.start())));
  parts.push(relisted);
  const after = pos + node.nodeSize;
  if (index < list.childCount - 1) parts.push(list.copy(list.content.cut(after - $pos.start())));
  const listPos = $pos.before();
  if (!$pos.node(-1).canReplace($pos.index(-1), $pos.index(-1) + 1, Fragment.from(parts))) return null;
  tr.replaceWith(listPos, listPos + list.nodeSize, parts);
  // 바꾼 목록의 시작·끝 (앞 조각 뒤 ~ 뒤 조각 앞)
  const start = listPos + (index > 0 ? parts[0].nodeSize : 0);
  const textFrom = start + 3;
  const map = tr.mapping.maps.length;
  // 뒤쪽을 먼저 이어야 앞쪽 위치가 그대로다
  joinIfSameList(tr, start + relisted.nodeSize);
  joinIfSameList(tr, start);
  const from = tr.mapping.slice(map).map(textFrom);
  return tr.setSelection(TextSelection.create(tr.doc, from, from + node.firstChild.content.size));
};

export const turnBlockInto = (editor, pos, item) => {
  if (!item?.turnInto || !editor?.isEditable) return false;
  const relisted = relistItemTransaction(editor.state, pos, item.key);
  if (relisted !== null) {
    if (relisted) editor.view.dispatch(relisted.scrollIntoView());
    editor.commands.focus();
    return Boolean(relisted);
  }
  const range = firstTextblockRange(editor.state.doc, pos);
  if (!range) return false;
  const before = editor.state.doc;
  try {
    item.turnInto(editor.chain().focus().setTextSelection(range)).run();
    return !editor.state.doc.eq(before);
  } catch {
    // 명령이 던지면 체인은 문서를 바꾸기 전에 멈춘다
    return false;
  }
};

/** 커서가 들어 있는 콜아웃 상자(:::div{.callout …})의 깊이. 콜아웃 밖이면 0 */
export const calloutDepthAt = ({ $from }) => {
  for (let depth = $from.depth; depth > 0; depth -= 1) {
    const node = $from.node(depth);
    if (node.type.name === "directiveContainer" && calloutKind(node.attrs.attrs) !== null) return depth;
  }
  return 0;
};

/**
 * 툴바 '콜아웃' 단추 (ProseMirror 명령): 콜아웃 안이면 상자를 풀어 안의 블록을 밖으로 꺼내고,
 * 밖이면 고른 블록(커서 줄)을 콜아웃으로 감싼다 (11/6 요청 "교안 편집기에 callout이 없어서 편집하기 힘들다").
 */
export const toggleCallout = (state, dispatch) => {
  const depth = calloutDepthAt(state.selection);
  if (depth) {
    const { $from } = state.selection;
    const start = $from.before(depth);
    const box = $from.node(depth);
    const range = state.doc.resolve(start + 1).blockRange(state.doc.resolve(start + box.nodeSize - 1));
    const target = range && liftTarget(range);
    if (target == null) return false;
    dispatch?.(state.tr.lift(range, target).scrollIntoView());
    return true;
  }
  const type = state.schema.nodes.directiveContainer;
  return type ? wrapIn(type, CALLOUT_ATTRS)(state, dispatch) : false;
};

const TABLE_CELLS = new Set(["tableCell", "tableHeader"]);

/** 위치가 표 칸 안인가 */
export const isInTableCell = ($pos) => {
  for (let depth = $pos.depth; depth > 0; depth -= 1) if (TABLE_CELLS.has($pos.node(depth).type.name)) return true;
  return false;
};

/**
 * 슬래시 메뉴에 보일 블록 (range: 지울 "/검색어" 자리). 표 칸 안이면 칸에 들어갈 수 있는 것(cellOk)만,
 * 그 밖에는 이 자리에 넣을 수 있는 것만 보인다. 목록 항목 첫 줄의 '인용'·'콜아웃'처럼 넣을 수 없는 블록을 고르면
 * 명령은 실패하고 "/인용" 글자만 지워졌다 (10/28 블록 점검). 창을 여는 블록(effect)은 미리 해 보지 않고 보인다.
 */
export const usableBlockItems = (editor, items, range) => {
  if (!editor || !range) return items;
  const inCell = isInTableCell(editor.state.doc.resolve(range.from));
  return items.filter((item) => {
    if (inCell) return Boolean(item.cellOk);
    // 본문은 이미 본문인 줄에서는 바꿀 것이 없어 실패로 나온다. 고르면 "/본문"만 지워진다
    if (item.effect || item.key === "paragraph") return true;
    try {
      return item.insert(editor.can().chain().deleteRange(range), {}).run();
    } catch {
      return false;
    }
  });
};

/** 홈페이지 블록 편집기에서 '웹 공개용 블록' 칸에 따로 모으는 블록인지 */
const isSiteGroup = (item) => Boolean(item.siteOnly || item.siteOk);

/**
 * 편집기 종류에 맞는 블록 목록. pages: 하위 문서를 만들 수 있는지, linkPages: 있는 문서를 골라 링크할 수 있는지,
 * htmlPages·calendar·db·cover: 하위 HTML 문서·일정·목록·표지를 넣을 수 있는지, content: 위니버시티 콘텐츠 카드를 고를 수 있는지 (위룸).
 * 홈페이지 블록 편집기(site)에서는 홈페이지 블록에 group "site"를 붙여 맨 뒤로 보낸다 (SlashMenu가 따로 묶어 보인다).
 */
export const blockItemsFor = ({ isBook, site = false, pages = false, linkPages = false, files = false, htmlPages = false, calendar = false, db = false, chart = false, cover = false, ai = false, content = false }) => {
  const room = site && !isBook;
  const items = BLOCK_ITEMS.filter(
    (item) =>
      (isBook || !item.bookOnly || (site && item.siteOk) || (room && item.roomOk)) &&
      (room || !item.roomOnly) &&
      (site || !item.siteOnly) &&
      (pages || !item.pagesOnly) &&
      (linkPages || !item.linkPagesOnly) &&
      (files || !item.filesOnly) &&
      (htmlPages || !item.htmlPagesOnly) &&
      (calendar || !item.calendarOnly) &&
      (db || !item.dbOnly) &&
      (chart || !item.chartOnly) &&
      (cover || !item.coverOnly) &&
      (ai || !item.aiOnly) &&
      (content || !item.contentOnly)
  );
  if (!site || isBook) return items;
  // 위룸에서는 문법 대신 쓰임새를 알린다 (교재 원고 문법은 교재 편집기에서만)
  const grouped = items.map((item) => {
    const shown = item.siteHint ? { ...item, hint: item.siteHint } : item;
    return isSiteGroup(item) ? { ...shown, group: "site" } : shown;
  });
  return [...grouped.filter((item) => !item.group), ...grouped.filter((item) => item.group)];
};

/** 슬래시 메뉴의 따로 묶은 칸 이름 */
export const BLOCK_GROUP_LABELS = { site: "웹 공개용 블록" };

/**
 * 슬래시 뒤에 친 글자로 거른다 (이름·별칭에 포함되면 보인다). 한글은 낱자로 풀어 견주어
 * 입력기가 조합 중인 글자("ㅍ", "젬")에서도 결과가 이어지고("표", "제목"), 초성만 쳐도 맞는다("ㅈㅁ" → 제목).
 * 이름이 그 말로 시작하는 블록을 앞에 둔다.
 */
export const filterBlockItems = (items, query) => {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  const qJamo = toJamo(q);
  const chosungOnly = /^[ㄱ-ㅎ]+$/.test(q);
  const swappedJamo = latinToJamo(query.trim());
  const swappedLatin = hangulToLatin(q);
  const scoreOf = (item) => {
    const words = [item.label, ...item.keywords].map((word) => word.toLowerCase());
    if (item.label.toLowerCase().startsWith(q)) return 0;
    // 이름에 든 말이 별칭에만 든 말보다 앞 ("/html" → 하위 HTML 문서가 파일·원문 블록보다 먼저)
    if (item.label.toLowerCase().includes(q)) return 1;
    if (words.some((word) => word.includes(q))) return 1.5;
    // 낱자로 풀어 단어 머리가 맞는지 (조합 중인 글자). 띄어 쓴 이름은 통째로도 견준다 ("링크 벝" → 링크 버튼)
    const tokens = words.flatMap((word) => word.split(/\s+/));
    if (tokens.some((token) => toJamo(token).startsWith(qJamo))) return 2;
    if (/\s/.test(q) && words.some((word) => toJamo(word).startsWith(qJamo))) return 2;
    if (chosungOnly && tokens.some((token) => toChosung(token).startsWith(q))) return 3;
    // 한/영을 잘못 둔 채 쳤을 때 ("/gkdnl" → 하위, "/ㅗㅅㅡㅣ" → html). 두 낱자 넘게 쳤을 때만 (한 글자는 너무 많이 맞는다)
    if (swappedJamo.length >= 2 && tokens.some((token) => toJamo(token).startsWith(swappedJamo))) return 4;
    if (swappedLatin.length >= 2 && tokens.some((token) => token.startsWith(swappedLatin))) return 4;
    return null;
  };
  return items
    .map((item, index) => ({ item, index, score: scoreOf(item) }))
    .filter((entry) => entry.score !== null)
    // 따로 묶은 칸(웹 공개용 블록)은 찾을 때도 맨 뒤에 둔다
    .sort((a, b) => Number(Boolean(a.item.group)) - Number(Boolean(b.item.group)) || a.score - b.score || a.index - b.index)
    .map((entry) => entry.item);
};
