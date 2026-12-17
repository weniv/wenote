// 위룸 블록 (siteBlocks/directives): 콜아웃 3색(:::div{.callout .warn|.tip}) · 토글(:::toggle[제목]) · 임베드(::embed{src})
// 노드로 읽고 원문 그대로 저장한다. 끈 편집기(블로그·게시판)와 교재 편집기는 전과 같다.
import assert from "node:assert/strict";
import test from "node:test";
import { getSchema } from "@tiptap/core";
import { createEditorExtensions, getMarkdownManager } from "../editor/lib/editorExtensions.js";
import { editorDocToMarkdown, markdownToEditorDoc } from "../editor/lib/markdownBlocks.js";
import { blockItemsFor, filterBlockItems } from "../editor/lib/blockCatalog.js";
import { containerLabel } from "../editor/lib/bookSyntax.js";
import { embedSourceFrom, embedUrl, EMBED_FRAME_HOSTS } from "../editor/lib/embedUrl.js";

const site = getMarkdownManager({ book: false, directives: true });
const plain = getMarkdownManager({ book: false });
const book = getMarkdownManager({ book: true });
const docOf = (source, manager = site) => markdownToEditorDoc(source, manager).doc;
const typesOf = (source, manager = site) => docOf(source, manager).content.map((node) => node.type);
const roundTrip = (source, manager = site) => editorDocToMarkdown(docOf(source, manager), manager).trim();
const save = (doc, manager = site) => editorDocToMarkdown(doc, manager).trim();

test("콜아웃 3색은 상자로 읽고 그대로 저장한다, 이름표는 색을 말한다", () => {
  const source = [":::div{.callout}", "알아두세요", ":::", "", ":::div{.callout .warn}", "조심하세요", ":::", "", ":::div{.callout .tip}", "이렇게 하면 쉬워요", ":::"].join("\n");
  assert.deepEqual(typesOf(source), ["directiveContainer", "directiveContainer", "directiveContainer"]);
  assert.equal(roundTrip(source), source);
  assert.match(containerLabel("div", "{.callout .warn}"), /^콜아웃\(주의\)/);
  assert.match(containerLabel("div", "{.callout .tip}"), /^콜아웃\(팁\)/);
  // 교재의 콜아웃·팁 상자 이름표는 그대로
  assert.match(containerLabel("div", "{.callout}"), /^알아두기/);
  assert.match(containerLabel("div", "{.tip}"), /^팁/);
});

test("토글: 제목과 안쪽 블록을 노드로 읽고 그대로 저장한다", () => {
  const source = [":::toggle[정답 보기]", "답은 **42**입니다.", "", "- 하나", "- 둘", ":::"].join("\n");
  const doc = docOf(source);
  assert.deepEqual(doc.content.map((node) => node.type), ["toggleBlock"]);
  const toggle = doc.content[0];
  assert.deepEqual(toggle.content.map((node) => node.type), ["toggleSummary", "paragraph", "bulletList"]);
  assert.equal(toggle.content[0].content[0].text, "정답 보기");
  assert.equal(roundTrip(source), source);
});

test("토글 제목의 서식·대괄호도 지킨다", () => {
  assert.equal(roundTrip(":::toggle[**굵은** 제목]\n본문\n:::"), ":::toggle[**굵은** 제목]\n본문\n:::");
  assert.equal(roundTrip(":::toggle[[링크](https://weniv.co.kr) 보기]\n본문\n:::"), ":::toggle[[링크](https://weniv.co.kr) 보기]\n본문\n:::");
  // 편집기에서 제목에 대괄호를 친 경우: \[ \]로 저장해 제목이 거기서 끝나지 않는다
  const doc = docOf(":::toggle[제목]\n본문\n:::");
  doc.content[0].content[0].content[0].text = "배열 a[0] 보기";
  const saved = save(doc);
  assert.equal(saved, ":::toggle[배열 a\\[0\\] 보기]\n본문\n:::");
  assert.equal(docOf(saved).content[0].content[0].content[0].text, "배열 a[0] 보기");
});

test("토글 안 상자·토글은 바깥 콜론을 길게 써서 공개 화면에서도 같은 구조다", () => {
  const doc = {
    type: "doc",
    content: [
      {
        type: "toggleBlock",
        attrs: { fence: ":::", attrs: "" },
        content: [
          { type: "toggleSummary", content: [{ type: "text", text: "바깥" }] },
          {
            type: "directiveContainer",
            attrs: { name: "div", fence: ":::", attrs: "{.callout}" },
            content: [{ type: "paragraph", content: [{ type: "text", text: "안쪽 콜아웃" }] }],
          },
          { type: "paragraph", content: [{ type: "text", text: "콜아웃 뒤 글" }] },
        ],
      },
    ],
  };
  const saved = save(doc);
  assert.equal(saved, "::::toggle[바깥]\n:::div{.callout}\n안쪽 콜아웃\n:::\n\n콜아웃 뒤 글\n::::");
  assert.deepEqual(docOf(saved).content[0].content.map((node) => node.type), ["toggleSummary", "directiveContainer", "paragraph"]);
});

test("빈 토글(막 넣은 것)도 저장했다 다시 열면 토글이다", () => {
  const doc = { type: "doc", content: [{ type: "toggleBlock", content: [{ type: "toggleSummary" }, { type: "paragraph" }] }] };
  const saved = save(doc);
  assert.equal(saved, ":::toggle[]\n\n:::");
  assert.deepEqual(typesOf(saved), ["toggleBlock"]);
});

test("제목 없는 :::toggle은 보통 상자, 끈 편집기·교재는 토글로 읽지 않는다", () => {
  assert.deepEqual(typesOf(":::toggle\n본문\n:::"), ["directiveContainer"]);
  const source = ":::toggle[정답]\n본문\n:::";
  assert.ok(!typesOf(source, plain).includes("toggleBlock"));
  assert.ok(!typesOf(source, book).includes("toggleBlock"));
  assert.equal(roundTrip(source, plain), source);
  assert.equal(roundTrip(source, book), source);
});

test("임베드: 주소를 노드로 읽고 그대로 저장한다", () => {
  const source = '::embed{src="https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90"}';
  const doc = docOf(source);
  assert.deepEqual(doc.content.map((node) => node.type), ["embedBlock"]);
  assert.equal(doc.content[0].attrs.src, "https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=90");
  assert.equal(roundTrip(source), source);
  // 빈 임베드(주소를 아직 넣지 않음)
  assert.equal(save({ type: "doc", content: [{ type: "embedBlock", attrs: { src: "" } }] }), '::embed{src=""}');
  assert.deepEqual(typesOf('::embed{src=""}'), ["embedBlock"]);
  // 주소의 큰따옴표는 %22로 (속성 문법이 깨지지 않게)
  assert.equal(save({ type: "doc", content: [{ type: "embedBlock", attrs: { src: 'https://codepen.io/a/pen/b?x="1"' } }] }), '::embed{src="https://codepen.io/a/pen/b?x=%221%22"}');
});

test("임베드: 다른 속성이 있으면 원문 블록, 끈 편집기는 읽지 않는다", () => {
  assert.deepEqual(typesOf('::embed{src="https://youtu.be/dQw4w9WgXcQ" height="300"}'), ["rawMarkdown"]);
  assert.ok(!typesOf('::embed{src="https://youtu.be/dQw4w9WgXcQ"}', plain).includes("embedBlock"));
});

test("편집기 스키마와 협업 서버 스키마(directives)에 토글·임베드 노드가 있다", () => {
  const on = getSchema(createEditorExtensions({ directives: true }));
  for (const name of ["toggleBlock", "toggleSummary", "embedBlock"]) assert.ok(on.nodes[name], name);
  const off = getSchema(createEditorExtensions({}));
  assert.equal(off.nodes.toggleBlock, undefined);
  assert.equal(off.nodes.embedBlock, undefined);
  // 교재는 12/3부터 토글이 있다(<details>로 읽고 쓴다, book-details-261203.test.mjs). 임베드는 없다
  const book = getSchema(createEditorExtensions({ book: true }));
  assert.ok(book.nodes.toggleBlock);
  assert.equal(book.nodes.embedBlock, undefined);
});

test("슬래시 메뉴: 위룸 콜아웃은 하나만 보이고 아이콘으로 종류를 고른다", () => {
  const keys = (options) => blockItemsFor(options).map((item) => item.key);
  const room = keys({ isBook: false, site: true });
  for (const key of ["callout", "toggle", "embed"]) assert.ok(room.includes(key), key);
  for (const key of ["calloutWarn", "calloutTip"]) assert.ok(!room.includes(key), key);
  const blog = keys({ isBook: false });
  for (const key of ["callout", "calloutWarn", "calloutTip", "toggle", "embed"]) assert.ok(!blog.includes(key), key);
  const bookKeys = keys({ isBook: true });
  assert.ok(bookKeys.includes("callout"));
  assert.ok(bookKeys.includes("toggle"));
  for (const key of ["calloutWarn", "calloutTip", "embed"]) assert.ok(!bookKeys.includes(key), key);
  // 위룸에서 콜아웃은 '웹 공개용 블록' 칸이 아니라 보통 블록 사이에 있다
  assert.ok(!blockItemsFor({ isBook: false, site: true }).find((item) => item.key === "callout").group);
  // 찾기
  const items = blockItemsFor({ isBook: false, site: true });
  assert.equal(filterBlockItems(items, "토글")[0].key, "toggle");
  assert.equal(filterBlockItems(items, "유튜브")[0].key, "embed");
  assert.equal(filterBlockItems(items, "주의")[0].key, "callout");
  assert.deepEqual(filterBlockItems(items, "콜아웃").map((item) => item.key), ["callout"]);
});

test("embedUrl: 아는 서비스 주소를 퍼가기 주소로 바꾼다", () => {
  const cases = [
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"],
    ["https://youtu.be/dQw4w9WgXcQ?t=95", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=95"],
    ["https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=1m30s", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=90"],
    ["https://youtube.com/shorts/dQw4w9WgXcQ", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"],
    ["https://m.youtube.com/watch?v=dQw4w9WgXcQ", "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"],
    ["https://www.youtube.com/playlist?list=PL123abc", "https://www.youtube-nocookie.com/embed/videoseries?list=PL123abc"],
    ["https://vimeo.com/76979871", "https://player.vimeo.com/video/76979871"],
    ["https://vimeo.com/76979871/abc123", "https://player.vimeo.com/video/76979871?h=abc123"],
    ["https://www.google.com/maps/place/%EC%A0%9C%EC%A3%BC%EC%8B%9C%EC%B2%AD/@33.49,126.53,17z", "https://www.google.com/maps?q=%EC%A0%9C%EC%A3%BC%EC%8B%9C%EC%B2%AD&output=embed"],
    ["https://www.google.com/maps/embed?pb=!1m18!1m12", "https://www.google.com/maps/embed?pb=!1m18!1m12"],
    ["https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#slide=id.p", "https://docs.google.com/presentation/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/embed?start=false&loop=false"],
    ["https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit", "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/preview"],
    ["https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/edit#gid=0", "https://docs.google.com/spreadsheets/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/preview"],
    ["https://docs.google.com/forms/d/e/1FAIpQLSdAbCdEfGhIjKlMnOpQrStUv/viewform", "https://docs.google.com/forms/d/e/1FAIpQLSdAbCdEfGhIjKlMnOpQrStUv/viewform?embedded=true"],
    ["https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/view?usp=sharing", "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz0123456789/preview"],
    ["https://www.figma.com/design/AbC123/My-File?node-id=1-2&t=xyz", "https://embed.figma.com/design/AbC123/My-File?node-id=1-2&embed-host=weroom"],
    ["https://www.figma.com/file/AbC123/Old", "https://embed.figma.com/design/AbC123/Old?embed-host=weroom"],
    ["https://codepen.io/weniv/pen/abcdEF", "https://codepen.io/weniv/embed/abcdEF?default-tab=result"],
    ["https://www.canva.com/design/DAF1234/abcKEY/view", "https://www.canva.com/design/DAF1234/abcKEY/view?embed"],
  ];
  for (const [input, expected] of cases) assert.equal(embedUrl(input)?.src, expected, input);
  // 만든 주소는 모두 공개 화면 CSP(frame-src)에 있는 호스트다
  for (const [input] of cases) assert.ok(EMBED_FRAME_HOSTS.includes(new URL(embedUrl(input).src).origin), input);
});

test("embedUrl: 퍼가기 코드(<iframe>)를 붙여 넣어도 주소를 꺼낸다", () => {
  const code = '<iframe width="560" height="315" src="https://www.youtube.com/embed/dQw4w9WgXcQ?si=abc&amp;start=3" title="YouTube video player" allowfullscreen></iframe>';
  assert.equal(embedSourceFrom(code), "https://www.youtube.com/embed/dQw4w9WgXcQ?si=abc&start=3");
  assert.equal(embedUrl(code)?.src, "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?start=3");
});

test("embedUrl: 모르는 서비스·위험한 주소는 띄우지 않는다", () => {
  for (const input of [
    "",
    "그냥 글",
    "javascript:alert(1)",
    "data:text/html,<script>alert(1)</script>",
    "https://example.com/watch?v=dQw4w9WgXcQ",
    "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ",
    "https://www.youtube.com/watch?v=bad",
    "https://docs.google.com/presentation/d/short/edit",
    "https://www.google.com/search?q=maps",
    "https://evil.example/?u=https://youtu.be/dQw4w9WgXcQ",
    '<iframe src="https://evil.example/x"></iframe>',
  ]) {
    assert.equal(embedUrl(input), null, input);
  }
});

test("콜아웃 아이콘 바꾸기는 종류 class만 바꾸고 다른 속성은 지킨다", async () => {
  const { CALLOUT_KINDS, calloutKind, setCalloutKind } = await import("../editor/lib/calloutIcons.js");
  assert.deepEqual(CALLOUT_KINDS.map((item) => item.kind), ["", "tip", "warn", "danger", "question", "note"]);
  assert.equal(calloutKind("{.callout}"), "");
  assert.equal(calloutKind("{.callout .warn}"), "warn");
  assert.equal(calloutKind("{.tip}"), null);
  assert.equal(setCalloutKind("{.callout}", "tip"), "{.callout .tip}");
  assert.equal(setCalloutKind("{.callout .warn}", "question"), "{.callout .question}");
  assert.equal(setCalloutKind("{.callout .warn}", ""), "{.callout}");
  assert.equal(setCalloutKind("{#intro .callout .tip}", "note"), "{#intro .callout .note}");
  assert.equal(setCalloutKind('{class="callout warn" id=a}', "danger"), '{class="callout danger" id=a}');
  // 새 종류도 상자로 읽고 그대로 저장한다
  for (const kind of ["danger", "question", "note"]) {
    const source = [`:::div{.callout .${kind}}`, "본문", ":::"].join("\n");
    assert.deepEqual(typesOf(source), ["directiveContainer"]);
    assert.equal(roundTrip(source), source);
  }
  assert.match(containerLabel("div", "{.callout .question}"), /^콜아웃\(질문\)/);
});

test("콜아웃 아이콘 고르기는 위룸 편집기에만 들어간다", () => {
  const names = (options) => createEditorExtensions(options).map((extension) => extension.name);
  assert.ok(names({ directives: true }).includes("calloutIcons"));
  assert.ok(!names({}).includes("calloutIcons"));
  assert.ok(!names({ book: true }).includes("calloutIcons"));
});
