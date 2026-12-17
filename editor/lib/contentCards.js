// 위니버시티 콘텐츠 카드 (위룸): ::content[넣을 때의 제목]{kind="종류" id="번호"}
//
// 노트에는 종류·번호와 넣을 때의 제목만 남긴다. 지금 제목·요약·주소·'푼 사람'은 쓰는 곳(위니버시티)이 그때그때 받아 그린다.
// 편집기 노드(bookSyntax.js ContentCardBlock), 위룸 공개 화면(FE room/lib/contentCards.js), 협업 서버가 같은 규칙을 쓴다.
// 번호 모양은 BE weroom/constants.py CONTENT_CARD_REF_PATTERNS와 같아야 한다 (DOM·React 없이 동작).

// 교재·절은 번호 또는 주소로 가리킨다 (11/10). 번호는 목록에 보이는 교재, 주소는 링크 공개 교안(목록에 안 보이는 수업 교안)이다:
//   ::content[제목]{kind="book" id="12"}                              목록에 보이는 교재 (번호)
//   ::content[제목]{kind="book" id="lec-python"}                      링크 공개 교안 (교재 slug)
//   ::content[제목]{kind="section" id="lec-python/chapter01/01-1"}    링크 공개 교안의 절 (교재/장/절)
// 요약 API는 로그인 없이 묻는 것이라, 링크 공개 교안은 주소를 아는 사람만 물을 수 있게 번호로는 답하지 않는다.
// 숫자만 있는 것은 번호로 본다.
const NUMBER = String.raw`[1-9]\d{0,8}`;
const SLUG = "[-A-Za-z0-9_]{1,100}";

const NUMBER_ONLY = new RegExp(`^${NUMBER}$`);

/** 번호로 가리킨 카드인가 (아니면 주소: 교재 slug, 절은 교재/장/절) */
export const isCardNumber = (id) => NUMBER_ONLY.test(String(id ?? ""));

/**
 * 카드 종류. badge: 카드의 종류 글자, done: '푼 사람' 이름표의 동사 (문제는 푼 사람, 교재·절은 읽은 사람, 강의는 끝낸 사람).
 * 슬래시 메뉴로 넣는 것은 문제(/문제)뿐이다. 교재·절·강의 카드는 10/27에 메뉴에서 뺐고(주소를 빈 줄에 붙여 넣거나 임베드에 넣으면
 * 카드가 된다), 이미 넣은 카드는 그대로 보인다.
 */
export const CONTENT_CARD_KINDS = {
  algo: { badge: "알고리즘", done: "푼 사람", pattern: /^(?!sql-)[A-Za-z0-9_-]{1,80}$/ },
  sql: { badge: "SQL", done: "푼 사람", pattern: /^sql-[a-z0-9]+-\d{1,4}$/ },
  book: { badge: "교재", done: "읽은 사람", pattern: new RegExp(String.raw`^(?:${NUMBER}|(?!\d+$)${SLUG})$`) },
  section: { badge: "교재 절", done: "읽은 사람", pattern: new RegExp(`^(?:${NUMBER}|${SLUG}/${SLUG}/${SLUG})$`) },
  vod: { badge: "VOD 강의", done: "끝낸 사람", pattern: NUMBER_ONLY },
};

/** 종류와 번호가 카드로 쓸 수 있는 모양인가 */
export const isContentCard = (kind, id) =>
  Object.hasOwn(CONTENT_CARD_KINDS, String(kind)) && CONTENT_CARD_KINDS[kind].pattern.test(String(id ?? ""));

/** 카드를 가리키는 한 낱말 ("book:12"). API에 쉼표로 이어 묻는다 */
export const contentCardRef = ({ kind, id }) => `${kind}:${id}`;

/** 카드 제목을 지시문 [ ] 안에 쓸 수 있게 (대괄호·역슬래시·마크다운 강조 기호 앞에 \, 줄바꿈은 빈칸) */
export const escapeCardTitle = (title) =>
  String(title || "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/[\\[\]*_`<>~]/g, "\\$&");

/** escapeCardTitle을 되돌린다 */
export const unescapeCardTitle = (label) => String(label || "").replace(/\\(.)/g, "$1");

/** 카드 지시문 한 줄 */
export const contentCardMarkdown = ({ kind, id, title }) => `::content[${escapeCardTitle(title)}]{kind="${kind}" id="${id}"}`;
