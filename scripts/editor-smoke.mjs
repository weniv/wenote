// 편집기 브라우저 시험 (npm run editor:smoke)
//
// 놀이터(playground)를 vite 개발 서버로 띄우고 Chromium으로 직접 눌러 본다. node --test로는 볼 수 없는
// 화면 동작(링크 말풍선, 그림 메뉴, 찾기 막대, 할 일 Ctrl+Enter, 한글 입력기 조합 중 Enter, "1) " 번호 목록, 원문 블록 키보드로 고치기, 교재 그림 대체 글, 슬래시 HTML 실습, 블록 통째로 고르기·지우기, 표 칸 비우기, 확대 화면 메뉴, Mermaid 보기 방식, 파일 첨부, 다른 프로그램에서 붙여 넣기)을 확인한다.
// 문서는 놀이터 안에서만 쓰고 파일·서버로 보내지 않는다.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));
const server = await createServer({ configFile: path.join(root, "vite.config.js"), server: { port: 0, host: "127.0.0.1" }, logLevel: "error" });
await server.listen();
const url = server.resolvedUrls.local[0];
const browser = await chromium.launch();
const passed = [];
try {
  let page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  // 놀이터는 고친 내용이 있을 때 문서 종류를 바꾸면 버릴지 묻는다
  page.on("dialog", (dialog) => dialog.accept());
  const cdp = await page.context().newCDPSession(page);
  await page.goto(url);
  await page.waitForSelector(".tiptap");
  await page.evaluate(() => localStorage.clear());

  const settle = (ms = 250) => page.waitForTimeout(ms);
  const mod = process.platform === "darwin" ? "Meta" : "Control";
  const load = async (markdown) => {
    await page.getByRole("tab", { name: "마크다운 원문" }).click();
    await page.fill("textarea[aria-label$='(마크다운 원문)']", markdown);
    await page.getByRole("tab", { name: "편집" }).click();
    await settle(400);
  };
  const source = async () => {
    await page.getByRole("tab", { name: "마크다운 원문" }).click();
    await settle();
    const value = await page.inputValue("textarea[aria-label$='(마크다운 원문)']");
    await page.getByRole("tab", { name: "편집" }).click();
    await settle(400);
    return value;
  };

  // 1) 링크 말풍선: 링크 안에 커서를 두면 주소가 보이고, 고치기·지우기가 링크만 바꾼다
  await load("앞 글 [위니브](https://weniv.co.kr) 뒤 글\n");
  await page.locator(".tiptap a").first().click({ position: { x: 8, y: 5 } });
  await settle();
  assert.match(await page.locator("[class*=linkBubbleHref]").innerText(), /weniv\.co\.kr/);
  await page.locator("[class*=linkBubble] button", { hasText: "고치기" }).click();
  await page.fill("[class*=linkBubble] input", "https://weniv.co.kr/books");
  await page.keyboard.press("Enter");
  await settle();
  assert.equal(await source(), "앞 글 [위니브](https://weniv.co.kr/books) 뒤 글\n");
  await page.locator(".tiptap a").first().click({ position: { x: 8, y: 5 } });
  await settle();
  await page.locator("[class*=linkBubble] button", { hasText: "지우기" }).click();
  await settle();
  assert.equal(await source(), "앞 글 위니브 뒤 글\n");
  passed.push("링크 말풍선");

  // 2) 그림 메뉴: 대체 글이 없으면 "설명 없음", px 폭 HTML 그림 줄은 고치지 않으면 그대로
  const svg = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="100"><rect width="400" height="100" fill="#ccd"/></svg>')}`;
  const pictures = `![](${svg})\n\n<img src="${svg}" alt="상자" width="300" />\n`;
  await load(pictures);
  await page.locator(".tiptap img").first().click();
  await settle();
  assert.ok(await page.locator("[aria-label='그림'] button", { hasText: "설명 없음" }).count());
  await page.locator(".tiptap img").nth(1).click();
  await settle();
  assert.equal(await page.locator("[aria-label='그림'] button", { hasText: "설명 없음" }).count(), 0);
  assert.equal(Math.round((await page.locator(".tiptap img").nth(1).boundingBox()).width), 300);
  assert.equal(await source(), pictures);
  passed.push("그림 메뉴·px 폭 그림");

  // 3) 찾기: 단어 단위, 원문 블록 안
  await load("코드와 코드 소스코드\n\n<aside>\n코드 상자\n</aside>\n");
  await page.locator(".tiptap p").first().click();
  await page.keyboard.press("Control+f");
  await settle();
  await page.keyboard.type("코드");
  await settle();
  const status = () => page.locator("[role=search] [aria-live]").innerText();
  // 지금 자리는 커서 다음에서 처음 찾은 것이라 개수만 본다
  assert.match(await status(), /^\d\/4/);
  await page.getByRole("button", { name: "단어 단위" }).click();
  await settle();
  assert.match(await status(), /^\d\/2/);
  // 둘 가운데 하나는 원문 블록(<aside>) 안이다
  const seen = [];
  for (let i = 0; i < 2; i += 1) {
    seen.push(await status());
    await page.locator("[role=search] input").first().press("Enter");
    await settle();
  }
  assert.ok(seen.some((text) => text.includes("원문 블록 안")), seen.join(" / "));
  await page.keyboard.press("Escape");
  passed.push("찾기 단어 단위·원문 블록 안");

  // 4) 할 일: Ctrl+Enter로 체크·풀기, 되돌리기
  await load("- [ ] 장보기\n- [ ] 빨래\n");
  await page.locator(".tiptap li[data-checked] p").first().click();
  await settle();
  await page.keyboard.press("Control+Enter");
  await settle();
  const checked = await page.$$eval(".tiptap li[data-checked]", (items) => items.map((item) => item.dataset.checked));
  assert.equal(checked.filter((value) => value === "true").length, 1, checked.join(","));
  await page.keyboard.press("Control+z");
  await settle();
  assert.deepEqual(await page.$$eval(".tiptap li[data-checked]", (items) => items.map((item) => item.dataset.checked)), ["false", "false"]);
  passed.push("할 일 Ctrl+Enter");

  // 5) 한글 입력기 조합 중 Enter (Chrome은 keydown 229 다음에 Enter keydown이 한 번 더 온다): 글자를 잃지 않고 새 항목
  await load("- 첫\n");
  await page.locator(".tiptap li p").first().click();
  await page.keyboard.press("End");
  await cdp.send("Input.imeSetComposition", { text: "째", selectionStart: 1, selectionEnd: 1 });
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 });
  await cdp.send("Input.insertText", { text: "째" });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  await page.keyboard.press("Enter");
  await settle();
  await cdp.send("Input.insertText", { text: "둘" });
  await settle();
  assert.equal(await source(), "- 첫째\n- 둘\n");
  passed.push("한글 조합 중 Enter");

  // 5-1) 글꼴 조각이 도착하면 편집기를 한 프레임 다시 그린다 (제목에 친 한글이 눌러야 보이던 것, fontRepaint.js)
  const repainted = await page.evaluate(async () => {
    const dom = document.querySelector(".tiptap");
    const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
    document.fonts.dispatchEvent(new FontFaceSetLoadEvent("loadingdone"));
    await frame();
    const during = dom.hasAttribute("data-font-repaint") && getComputedStyle(dom).textShadow !== "none";
    await frame();
    await frame();
    return { during, after: dom.hasAttribute("data-font-repaint") };
  });
  assert.deepEqual(repainted, { during: true, after: false });
  passed.push("글꼴 조각 도착 뒤 다시 그리기");

  // 6) "1) "을 치면 ")" 번호 목록, Enter로 다음 번호
  await load("시작\n");
  await page.locator(".tiptap p").first().click();
  await settle(150);
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("1) 첫째");
  await page.keyboard.press("Enter");
  await page.keyboard.type("둘째");
  await settle();
  assert.equal(await source(), "시작\n\n1) 첫째\n2) 둘째\n");
  assert.equal(await page.locator(".tiptap ol[data-delimiter=')']").count(), 1);
  passed.push("1) 번호 목록");

  // 7) 원문 블록을 키보드로: 방향키로 고르고 Enter로 열고, 끝에 글을 이어 쓰고, Esc로 돌아온다
  await load("앞 문단\n\n<!-- 주석 글 -->\n\n뒤 문단\n");
  await page.locator(".tiptap p").first().click();
  await settle(150);
  await page.keyboard.press("End");
  await settle(100);
  await page.keyboard.press("ArrowRight");
  await settle(150);
  await page.keyboard.press("Enter");
  await settle();
  assert.equal(await page.evaluate(() => document.activeElement?.tagName), "TEXTAREA");
  await page.keyboard.type(" 고침");
  await page.keyboard.press("Escape");
  await settle();
  assert.match(await page.evaluate(() => document.activeElement?.className || ""), /ProseMirror/);
  assert.equal(await source(), "앞 문단\n\n<!-- 주석 글 --> 고침\n\n뒤 문단\n");
  passed.push("원문 블록 키보드로 고치기");

  // 8) 교재 모드: ::img를 누르면 대체 글·너비 입력란, 고친 속성만 바뀐다 (놀이터를 새로 열고 교재 모드로)
  // 새 창(새 저장 공간)으로 연다. 같은 창을 다시 열면 앞에서 고친 글의 보관본을 "불러올까요?" 묻는다
  page = await browser.newPage({ viewport: { width: 1100, height: 800 } });
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("dialog", (dialog) => dialog.accept());
  await page.goto(url);
  await page.waitForSelector(".tiptap");
  await page.getByText("교재 모드", { exact: true }).click();
  await settle(400);
  await load(`앞\n\n::img{width="600" alt="" src="${svg}"}\n`);
  await page.locator(".tiptap img[data-directive-image]").click();
  await settle();
  assert.match(await page.getByRole("group", { name: "교재 그림 속성" }).innerText(), /대체 글 없음/);
  await page.getByLabel("대체 글", { exact: true }).fill("회색 상자");
  await page.keyboard.press("Enter");
  await settle();
  assert.equal(await source(), `앞\n\n::img{width="600" alt="회색 상자" src="${svg}"}\n`);
  passed.push("교재 그림 대체 글");

  // 9) 교재 모드 슬래시 메뉴 "HTML 실습": :::div{.htmlPlay} 안 ```html 코드
  await load("앞\n");
  await page.locator(".tiptap p").first().click();
  await settle(150);
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/html");
  await settle();
  await page.keyboard.press("Enter");
  await settle();
  await page.keyboard.type("<p>안녕</p>");
  await settle();
  assert.equal(await source(), "앞\n\n:::div{.htmlPlay}\n```html\n<p>안녕</p>\n```\n:::\n");
  passed.push("슬래시 HTML 실습");

  // 10) 블록 통째로 고르기: 여백에서 끌어 여러 블록 → Delete, ⋮⋮ 누르고 Delete, Shift+누르기로 넓혀 복사·잘라내기
  const blockSelected = () => page.locator(".tiptap .block-selected").count();
  const blockHandle = () => page.locator("button[aria-label='블록 메뉴']");
  const hoverBlock = async (index) => {
    const target = page.locator(".tiptap > *").nth(index);
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    await page.mouse.move(box.x + 20, box.y + box.height / 2);
    await settle(150);
  };
  await load("첫째\n\n둘째\n\n셋째\n");
  const textLeft = await page.evaluate(() => {
    const prose = document.querySelector(".tiptap");
    return prose.getBoundingClientRect().left + parseFloat(getComputedStyle(prose).paddingLeft);
  });
  const first = await page.locator(".tiptap p").nth(0).boundingBox();
  const second = await page.locator(".tiptap p").nth(1).boundingBox();
  await page.mouse.move(textLeft - 30, first.y - 4);
  await page.mouse.down();
  await page.mouse.move(textLeft + 40, second.y + second.height / 2, { steps: 8 });
  await page.mouse.up();
  await settle();
  assert.equal(await blockSelected(), 2);
  await page.keyboard.press("Delete");
  await settle();
  assert.equal(await source(), "셋째\n");
  // 표와 문단을 오른쪽 여백에서 함께 골라 Backspace
  await load("앞\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n뒤\n");
  const prose = await page.locator(".tiptap").boundingBox();
  const tableBox = await page.locator(".tiptap table").boundingBox();
  const back = await page.locator(".tiptap p").last().boundingBox();
  await page.mouse.move(prose.x + prose.width - 10, tableBox.y + 5);
  await page.mouse.down();
  await page.mouse.move(prose.x + prose.width - 200, back.y + 5, { steps: 8 });
  await page.mouse.up();
  await settle();
  await page.keyboard.press("Backspace");
  await settle();
  assert.equal(await source(), "앞\n");
  // ⋮⋮ 누르면 그 블록이 골라지고 메뉴 맨 위가 삭제다. Delete로 지운다
  await load("첫째\n\n둘째\n\n셋째\n");
  await hoverBlock(1);
  await blockHandle().click();
  await settle();
  assert.equal(await blockSelected(), 1);
  assert.match(await page.locator("[role=menu] button").first().innerText(), /^삭제/);
  await page.keyboard.press("Delete");
  await settle();
  assert.equal(await source(), "첫째\n\n셋째\n");
  // Esc는 메뉴만 닫고, Shift+누르기로 넓혀 Ctrl+C·Ctrl+X
  await load("가\n\n나\n\n다\n\n라\n");
  await hoverBlock(0);
  await blockHandle().click();
  await settle();
  await page.keyboard.press("Escape");
  await settle();
  assert.equal(await page.locator("[role=menu]").count(), 0);
  assert.equal(await blockSelected(), 1);
  await hoverBlock(1);
  await page.keyboard.down("Shift");
  await blockHandle().click();
  await page.keyboard.up("Shift");
  await settle();
  await page.keyboard.press("Escape");
  assert.equal(await blockSelected(), 2);
  await page.keyboard.press("Control+x");
  await settle();
  assert.equal(await source(), "다\n\n라\n");
  // 바깥을 누르면 풀린다
  await hoverBlock(0);
  await blockHandle().click();
  await settle();
  await page.keyboard.press("Escape");
  await page.mouse.click(5, 5);
  await settle();
  assert.equal(await blockSelected(), 0);
  passed.push("블록 고르기·지우기");

  // 11) 표 칸 여러 개를 끌어 고르고 Delete로 비운다
  await load("| a | b | c |\n| --- | --- | --- |\n| 1 | 2 | 3 |\n| 4 | 5 | 6 |\n");
  const cellA = await page.locator(".tiptap td").nth(0).boundingBox();
  const cellB = await page.locator(".tiptap td").nth(4).boundingBox();
  await page.mouse.move(cellA.x + cellA.width / 2, cellA.y + cellA.height / 2);
  await page.mouse.down();
  await page.mouse.move(cellB.x + cellB.width / 2, cellB.y + cellB.height / 2, { steps: 8 });
  await page.mouse.up();
  await settle();
  assert.equal(await page.locator(".tiptap .selectedCell").count(), 4);
  await page.keyboard.press("Delete");
  await settle();
  assert.equal(await source(), "| a | b | c |\n| --- | --- | --- |\n|  |  | 3 |\n|  |  | 6 |\n");
  passed.push("표 칸 여러 개 비우기");

  // 11-1) 마우스를 표 칸 위에 둔 채 그 칸에 치면 표 조작(⋮⋮·⋯·+)은 숨은 채로 있고, 마우스를 움직이면 다시 뜬다.
  // 전에는 글자마다 마우스 자리의 칸을 다시 찾아 키를 누를 때 숨긴 표 조작이 바로 다시 떴다 (긴 문서에서 글자마다 화면 배치 한 번 더, 2026-11-11)
  await load("앞 문단\n\n| 이름 | 값 |\n| --- | --- |\n| 가 | 1 |\n");
  const hoverCell = await page.locator(".tiptap td p").first().boundingBox();
  const tableControlsShown = () => page.$$eval("[data-table-controls]", (els) => els.filter((el) => el.getClientRects().length).length);
  await page.mouse.move(hoverCell.x + 5, hoverCell.y + hoverCell.height / 2);
  await page.mouse.move(hoverCell.x + 8, hoverCell.y + hoverCell.height / 2);
  await settle(300);
  assert.equal(await tableControlsShown(), 1);
  await page.mouse.click(hoverCell.x + 8, hoverCell.y + hoverCell.height / 2);
  await page.keyboard.press("End");
  for (const ch of "abc") {
    await page.keyboard.type(ch);
    await settle(120);
    assert.equal(await tableControlsShown(), 0, `${ch}를 친 뒤 표 조작이 보임`);
  }
  await page.mouse.move(hoverCell.x + 12, hoverCell.y + hoverCell.height / 2);
  await settle(300);
  assert.equal(await tableControlsShown(), 1);
  await page.getByRole("button", { name: "맨 아래에 행 추가" }).click();
  await settle(300);
  assert.equal(await page.locator(".tiptap tr").count(), 3);
  assert.equal(await tableControlsShown(), 1);
  passed.push("표 칸에 칠 때 표 조작 숨김");

  // 12) 크게 확대한 화면(좁은 창): 블록 메뉴·표 메뉴가 화면 안에 들어오고 '삭제'를 누를 수 있다
  await page.setViewportSize({ width: 629, height: 457 });
  await load(`${Array.from({ length: 10 }, (_, index) => `문단 ${index + 1}`).join("\n\n")}\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n`);
  for (const index of [1, 6]) {
    await hoverBlock(index);
    await blockHandle().click();
    await settle();
    const fit = await page.locator("[role=menu]").evaluate((menu) => {
      const rect = menu.getBoundingClientRect();
      return rect.top >= 0 && rect.bottom <= innerHeight || `${Math.round(rect.top)}~${Math.round(rect.bottom)}/${innerHeight}`;
    });
    assert.equal(fit, true, `블록 메뉴가 화면 안 (${index})`);
    await page.locator("[role=menu] button", { hasText: "삭제" }).click();
    await settle();
  }
  await page.locator(".tiptap table").scrollIntoViewIfNeeded();
  const lastCell = await page.locator(".tiptap td").last().boundingBox();
  await page.mouse.move(lastCell.x + 10, lastCell.y + lastCell.height / 2);
  await settle();
  await page.locator("button[aria-label='행 메뉴']").click();
  await settle();
  assert.ok(await page.locator("[role=menu]").evaluate((menu) => menu.getBoundingClientRect().bottom <= innerHeight));
  await page.keyboard.press("Escape");
  // 서식 도구 줄이 위에 붙어 있을 때(위룸): 블록 메뉴의 '삭제'가 도구 줄에 가리지 않고, 스크롤하면 메뉴가 닫혀도
  // 고른 블록은 남아 Delete로 지운다
  await page.setViewportSize({ width: 1100, height: 600 });
  await load(`${Array.from({ length: 30 }, (_, index) => `줄 ${index + 1}`).join("\n\n")}\n`);
  await page.evaluate(() => {
    const toolbar = document.querySelector("[role='toolbar']");
    Object.assign(toolbar.style, { position: "sticky", top: "0px", zIndex: "10", background: "white" });
  });
  await hoverBlock(14);
  await page.mouse.wheel(0, 200);
  await settle();
  await hoverBlock(14);
  await blockHandle().click();
  await settle();
  const notCovered = await page.locator("[role=menu]").evaluate((menu) => {
    const button = [...menu.querySelectorAll("button")].find((item) => item.textContent.includes("삭제"));
    const rect = button.getBoundingClientRect();
    return menu.contains(document.elementFromPoint(rect.left + 20, rect.top + rect.height / 2));
  });
  assert.ok(notCovered, "블록 메뉴 '삭제'가 서식 도구 줄에 가리지 않는다");
  await page.mouse.wheel(0, 120);
  await settle();
  assert.equal(await page.locator("[role=menu]").count(), 0, "스크롤하면 블록 메뉴가 닫힌다");
  assert.equal(await blockSelected(), 1);
  await page.keyboard.press("Delete");
  await settle();
  assert.ok(!(await source()).includes("줄 15\n"));
  await page.setViewportSize({ width: 1100, height: 800 });
  passed.push("확대 화면 메뉴");

  // 13) Mermaid 보기 방식: 코드+그림 / 그림만 / 코드만. 화면만 바뀌고 문서는 그대로다
  const mermaidSource = "앞\n\n```mermaid\ngraph TD\n  A --> B\n```\n\n뒤\n";
  await load(mermaidSource);
  const mermaidBlock = page.locator(".tiptap [data-mermaid-view]").first();
  await page.waitForFunction(() => document.querySelector(".tiptap [data-mermaid-view]")?.dataset.mermaid === "ready", null, { timeout: 15000 });
  const viewState = () =>
    mermaidBlock.evaluate((block) => ({
      view: block.dataset.mermaidView,
      code: getComputedStyle(block.querySelector(":scope > pre")).display !== "none",
      diagram: !block.querySelector("[data-mermaid-preview]").hidden && Boolean(block.querySelector("[data-mermaid-preview] svg")),
    }));
  assert.deepEqual(await viewState(), { view: "both", code: true, diagram: true });
  await mermaidBlock.locator("button", { hasText: "그림만" }).click();
  await settle();
  assert.deepEqual(await viewState(), { view: "preview", code: false, diagram: true });
  await mermaidBlock.locator("button", { hasText: "코드만" }).click();
  await settle();
  assert.deepEqual(await viewState(), { view: "code", code: true, diagram: false });
  // 코드 안에 커서가 있을 때 '그림만'을 고르면 커서가 블록 밖으로 나가 그림만 보인다
  await mermaidBlock.locator("pre").click();
  await mermaidBlock.locator("button", { hasText: "그림만" }).click();
  await page.waitForFunction(() => document.querySelector(".tiptap [data-mermaid-view]")?.dataset.mermaid === "ready", null, { timeout: 15000 });
  await settle();
  assert.deepEqual(await viewState(), { view: "preview", code: false, diagram: true });
  assert.equal(await source(), mermaidSource);
  // 문법이 틀린 Mermaid: 코드 블록 아래에만 알리고, Mermaid가 화면 아래에 오류 그림("Syntax error")을 띄우지 않는다
  await load(["```mermaid", "graph TD", "  A --> ", "  ((( 틀림", "```", ""].join("\n"));
  await page.waitForFunction(() => document.querySelector(".tiptap [data-mermaid-view] p[class*=mermaidError]")?.textContent, null, { timeout: 15000 });
  const strayErrors = await page.evaluate(() => [...document.body.children].filter((node) => /Syntax error/i.test(node.textContent || "")).length);
  assert.equal(strayErrors, 0, "Mermaid 오류 그림이 화면에 붙지 않는다");
  passed.push("Mermaid 보기 방식");

  // 14) 파일 첨부(uploadAttachment, 위룸): 슬래시 "파일"로 PDF·HTML은 "📎 이름" 링크, SVG는 그림으로 넣는다
  await load("앞\n");
  await page.locator(".tiptap p").first().click();
  await settle(150);
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("/파일");
  await settle();
  assert.ok(await page.locator("[role=listbox] [role=option]", { hasText: "파일" }).count(), "슬래시 메뉴에 파일");
  // 고른 항목이 "파일"이 될 때까지 기다린 뒤 Enter (슬래시 메뉴가 늦게 그려지면 Enter가 빈 메뉴로 갔다)
  await page.locator("[role=listbox] [aria-selected=true]", { hasText: "파일" }).waitFor();
  const chooser = page.waitForEvent("filechooser");
  await page.keyboard.press("Enter");
  await (await chooser).setFiles([
    { name: "과제.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.4") },
    { name: "실습.html", mimeType: "text/html", buffer: Buffer.from("<h1>hi</h1>") },
    { name: "그림.svg", mimeType: "image/svg+xml", buffer: Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>') },
  ]);
  await settle(600);
  const attached = await source();
  assert.match(attached, /\[📎 과제\.pdf\]\(blob:[^)]+ "wenote:file-size=8"\)/);
  assert.match(attached, /\[📎 실습\.html\]\(blob:[^)]+ "wenote:file-size=11"\)/);
  assert.match(attached, /!\[그림\.svg\]\(blob:[^)]+\)/);
  // 첨부 파일은 파일 카드로 보이고, 다운로드 단추를 누르면 원래 이름으로 내려받는다
  assert.equal(await page.locator(".tiptap p.file-attachment").count(), 2);
  assert.deepEqual(await page.locator(".file-attachment-size").allTextContents(), ["8B", "11B"]);
  const fileDownload = page.waitForEvent("download");
  await page.locator(".tiptap p.file-attachment", { hasText: "과제.pdf" }).locator(".file-attachment-download").click();
  assert.equal((await fileDownload).suggestedFilename(), "과제.pdf");
  assert.equal(await source(), attached);
  passed.push("파일 첨부");

  // 15) 옛 파일은 HEAD/Range로 조회하며 실패는 빈 칸, 같은 주소는 한 번만 조회한다.
  const requests = [];
  await page.route("**/file-size-check/**", async (route) => {
    const request = route.request();
    requests.push({ url: request.url(), method: request.method(), headers: request.headers() });
    if (request.url().endsWith("head.pdf")) return route.fulfill({ status: 200, headers: { "Content-Length": "880640" } });
    if (request.url().endsWith("range.pdf") && request.method() === "GET") {
      return route.fulfill({ status: 206, headers: { "Content-Length": "1", "Content-Range": "bytes 0-0/2516582" }, body: "x" });
    }
    return route.fulfill({ status: 405 });
  });
  const oldFiles = [
    `[📎 ${"긴 파일 이름".repeat(10)}.pdf](${url}file-size-check/head.pdf)`,
    `[📎 다시.pdf](${url}file-size-check/head.pdf)`,
    `[📎 범위.pdf](${url}file-size-check/range.pdf)`,
    `[📎 실패.pdf](${url}file-size-check/fail.pdf)`,
    `[📎 새 파일.pdf](${url}file-size-check/new.pdf "wenote:file-size=2516582")`,
  ].join("\n\n") + "\n";
  await load(oldFiles);
  await page.waitForFunction(() => [...document.querySelectorAll(".file-attachment-size")].map((node) => node.textContent).join(",") === "860KB,860KB,2.4MB,,2.4MB");
  assert.equal(requests.filter((request) => request.url.endsWith("head.pdf")).length, 1);
  assert.equal(requests.some((request) => request.url.endsWith("new.pdf")), false);
  assert.ok(requests.every((request) => request.headers.referer?.startsWith(url)));
  assert.equal(requests.find((request) => request.url.endsWith("range.pdf") && request.method === "GET").headers.range, "bytes=0-0");
  assert.equal(await source(), oldFiles);
  const count = requests.length;
  await settle();
  assert.equal(requests.length, count);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme });
    const layout = await page.locator("p.file-attachment").first().evaluate((card) => {
      const link = card.querySelector("a");
      const size = card.querySelector(".file-attachment-size");
      const button = card.querySelector("button");
      const bounds = (node) => node.getBoundingClientRect();
      return { ellipsis: getComputedStyle(link).textOverflow, clipped: link.scrollWidth > link.clientWidth,
        beforeButton: bounds(size).right <= bounds(button).left, fits: bounds(button).right <= bounds(card).right,
        markerHidden: getComputedStyle(card.querySelector(".file-attachment-marker")).display === "none" };
    });
    assert.deepEqual(layout, { ellipsis: "ellipsis", clipped: true, beforeButton: true, fits: true, markerHidden: true });
  }
  passed.push("파일 용량·HEAD·Range·조회 실패·캐시·모바일·테마·원문 보존");

  // 16) 다른 프로그램에서 붙여 넣기 (pasteHtml.js, 2026-11-10): 워드 목록이 "l  첫째 항목"으로, 체크 상자 목록이 체크 없는
  //     목록으로, 구글 문서의 빈 줄이 <br> 글자로 저장되던 것. 견본 HTML은 각 프로그램이 클립보드에 담는 모양
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.emulateMedia({ colorScheme: "light" });
  const pasteInto = async (markdown, data) => {
    await load(markdown);
    await page.locator(".tiptap").click();
    await page.keyboard.press("Control+End");
    await page.evaluate((payload) => {
      const transfer = new DataTransfer();
      if (payload.html) transfer.setData("text/html", payload.html);
      if (payload.text) transfer.setData("text/plain", payload.text);
      document.querySelector(".tiptap").dispatchEvent(new ClipboardEvent("paste", { clipboardData: transfer, bubbles: true, cancelable: true }));
    }, data);
    await settle(400);
    return source();
  };
  const wordMarker = (text) =>
    `<![if !supportLists]><span lang=EN-US style='font-family:Wingdings;mso-fareast-font-family:Wingdings'><span style='mso-list:Ignore'>${text}<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span></span><![endif]>`;
  const wordItem = (style, marker, text) =>
    `<p class=MsoListParagraphCxSpMiddle style='margin-left:40.0pt;mso-add-space:auto;text-indent:-20.0pt;mso-list:${style}'>${wordMarker(marker)}${text}<span lang=EN-US><o:p></o:p></span></p>\n`;
  const word = await pasteInto("", {
    html:
      `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta name=Generator content="Microsoft Word 15"><style>p.MsoNormal{margin:0}</style></head><body lang=KO><!--StartFragment-->\n` +
      `<p class=MsoNormal>2026년 <b>정기 회의</b> 내용입니다<span lang=EN-US>.<o:p></o:p></span></p>\n` +
      wordItem("l0 level1 lfo1", "l", "첫째 항목") +
      wordItem("l0 level1 lfo1", "l", "둘째 <b>굵게</b> 항목") +
      wordItem("l0 level2 lfo1", "n", "하위 항목") +
      wordItem("l0 level1 lfo1", "l", "셋째 항목") +
      wordItem("l1 level1 lfo2", "3.", "번호 셋부터") +
      wordItem("l1 level1 lfo2", "4.", "번호 넷") +
      wordItem("l1 level2 lfo2", "가.", "하위 번호") +
      `<p class=MsoNormal>끝 문단<o:p></o:p></p><!--EndFragment--></body></html>`,
    text: "2026년 정기 회의 내용입니다.\r\n첫째 항목\r\n둘째 굵게 항목\r\n하위 항목\r\n셋째 항목\r\n번호 셋부터\r\n번호 넷\r\n하위 번호\r\n끝 문단\r\n",
  });
  assert.equal(
    word,
    "2026년 **정기 회의** 내용입니다.\n\n- 첫째 항목\n- 둘째 **굵게** 항목\n  - 하위 항목\n- 셋째 항목\n\n3. 번호 셋부터\n4. 번호 넷\n   1. 하위 번호\n\n끝 문단",
    word
  );
  // 번호를 붙인 제목·목록으로 쓸 수 없는 번호("제1조")는 번호를 글로 남기고(띄어쓰기 하나), 표 칸 안의 목록 문단은 글머리만 뗀다
  const wordHeading = await pasteInto("", {
    html: `<h2 style='mso-list:l2 level1 lfo3'><![if !supportLists]><span><span style='mso-list:Ignore'>1.<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp; </span></span></span><![endif]>서론</h2><p class=MsoNormal style='mso-list:l5 level1 lfo6'>${wordMarker("제1조")}목적</p><table><tr><td><p style='mso-list:l0 level1 lfo1'>${wordMarker("l")}칸 안 항목</p></td><td>둘</td></tr><tr><td>셋</td><td>넷</td></tr></table>`,
    text: "1. 서론\n제1조 목적\n칸 안 항목\t둘\n셋\t넷",
  });
  assert.match(wordHeading, /^## 1\. 서론\n\n제1조 목적\n/, wordHeading);
  // 조건 주석(<![if !supportLists]>)이 빠진 워드 목록: mso-list:Ignore 칸으로 글머리를 찾는다 (2026-11-11 — 이 길이 늘 건너뛰어지던 것)
  const wordNoComments = await pasteInto("", {
    html: `<p class=MsoListParagraphCxSpFirst style='margin-left:40.0pt;text-indent:-20.0pt;mso-list:l0 level1 lfo1'><span lang=EN-US style='font-family:Wingdings'><span style='mso-list:Ignore'>l<span style='font:7.0pt "Times New Roman"'>&nbsp; </span></span></span>첫째 항목<o:p></o:p></p><p class=MsoListParagraphCxSpLast style='margin-left:40.0pt;text-indent:-20.0pt;mso-list:l0 level1 lfo1'><span lang=EN-US style='font-family:Wingdings'><span style='mso-list:Ignore'>l<span style='font:7.0pt "Times New Roman"'>&nbsp; </span></span></span>둘째 항목<o:p></o:p></p>`,
    text: "첫째 항목\n둘째 항목",
  });
  assert.equal(wordNoComments, "- 첫째 항목\n- 둘째 항목", wordNoComments);
  assert.match(wordHeading, /\| 칸 안 항목 \|/, wordHeading);
  assert.doesNotMatch(wordHeading, /\bl\s+칸/, wordHeading);
  // 깃허브·위니버시티 공개 화면에서 복사한 체크 상자 목록 (렌더된 마크다운)
  const github = await pasteInto("", {
    html: `<meta charset='utf-8'><h3 class="heading-element" dir="auto">설치</h3><ul class="contains-task-list"><li class="task-list-item"><input type="checkbox" id="" disabled="" class="task-list-item-checkbox" checked=""> 끝난 일</li><li class="task-list-item"><input type="checkbox" id="" disabled="" class="task-list-item-checkbox"> 남은 일</li></ul><p>끝</p>`,
    text: "설치\n끝난 일\n남은 일\n끝",
  });
  assert.equal(github, "### 설치\n\n- [x] 끝난 일\n- [ ] 남은 일\n\n끝", github);
  // 문단으로 감싼 항목(느슨한 목록)과 체크 상자 없는 항목이 섞인 목록: 할 일 목록 하나 (보통 항목은 체크 상자 없이)
  const mixed = await pasteInto("", {
    html: `<ul class="contains-task-list"><li class="task-list-item"><p><input type="checkbox" checked="" disabled=""> 한 일</p></li><li><p>보통 항목</p></li><li class="task-list-item"><p><input type="checkbox" disabled=""> 할 일</p></li></ul>`,
    text: "한 일\n보통 항목\n할 일",
  });
  assert.match(mixed, /^- \[x\] 한 일\n+- 보통 항목\n+- \[ \] 할 일\n?$/, mixed);
  // 구글 문서 체크 목록: 체크 상태를 살리고, 체크한 항목에 구글이 붙인 취소선은 뗀다
  const googleTasks = await pasteInto("", {
    html: `<meta charset='utf-8'><b style="font-weight:normal;" id="docs-internal-guid-9"><ul style="margin-top:0;margin-bottom:0;padding-inline-start:28px;"><li dir="ltr" role="checkbox" aria-checked="false" style="list-style-type:none;font-size:11pt;" aria-level="1"><img src="data:image/png;base64,iVBORw0KGgo=" width="17.6px" height="17.6px" alt="체크되지 않음" aria-roledescription="체크박스" style="margin-right:3px;" /><p dir="ltr" role="presentation" style="display:inline"><span style="font-size:11pt;font-weight:400;white-space:pre-wrap;">자료 준비</span></p></li><li dir="ltr" role="checkbox" aria-checked="true" style="list-style-type:none;font-size:11pt;" aria-level="1"><img src="data:image/png;base64,iVBORw0KGgo=" width="17.6px" height="17.6px" alt="체크함" aria-roledescription="체크박스" style="margin-right:3px;" /><p dir="ltr" role="presentation" style="display:inline"><span style="font-size:11pt;font-weight:400;text-decoration:line-through;white-space:pre-wrap;">장소 예약</span></p></li></ul></b>`,
    text: "자료 준비\n장소 예약",
  });
  assert.equal(googleTasks, "- [ ] 자료 준비\n- [x] 장소 예약", googleTasks);
  // 구글 문서의 빈 줄(블록 사이 <br>)은 빈 문단이다. 글 안의 줄바꿈은 그대로 둔다
  const google = await pasteInto("", {
    html: `<meta charset='utf-8'><b style="font-weight:normal;" id="docs-internal-guid-1a2b"><p dir="ltr"><span style="white-space:pre-wrap;">첫 줄</span><br /><span style="white-space:pre-wrap;">이어진 줄</span></p><br /><ul style="margin-top:0;"><li dir="ltr" aria-level="1"><p dir="ltr" role="presentation"><span>항목</span></p></li></ul><br /><br /><p dir="ltr"><span style="white-space:pre-wrap;">끝 문단</span></p></b>`,
    text: "첫 줄\n이어진 줄\n\n항목\n\n\n끝 문단",
  });
  assert.doesNotMatch(google, /^<br\s*\/?>$/m, google);
  assert.match(google, /첫 줄(?:<br>|\\\n| {2}\n)이어진 줄/, google);
  // 빈 줄 둘은 편집기가 이어진 빈 문단을 쓰는 표기(빈 줄 + &nbsp; 문단)
  assert.match(google, /- 항목\n\n+(?:&nbsp;\n\n+)?끝 문단\n?$/, google);
  // 편집기 안에서 복사한 것(data-pm-slice)은 그대로 붙는다: 빈 줄만 든 문단도 줄바꿈 그대로
  const inside = await pasteInto("", {
    html: `<meta charset='utf-8'><p data-pm-slice="0 0 []">위</p><p><br></p><p>가운데<br>줄</p>`,
    text: "위\n\n가운데\n줄",
  });
  assert.match(inside, /가운데(?:<br>|\\\n| {2}\n)줄/, inside);
  // 병합 칸이 든 표(웹 글·엑셀 제목 줄): 저장본에서 아래 칸들이 왼쪽으로 밀리던 것. 병합을 풀어 빈 칸으로 채운다 (2026-11-11)
  const cellsOf = (markdown) =>
    markdown
      .split("\n")
      .filter((line) => line.startsWith("|") && !/^\|\s*:?-+/.test(line))
      .map((line) => line.slice(1, -1).split("|").map((cell) => cell.trim()));
  const merged = await pasteInto("", {
    html: `<meta charset='utf-8'><table><thead><tr><th>이름</th><th colspan="2">값</th></tr></thead><tbody><tr><td rowspan="2">가</td><td>1</td><td>2</td></tr><tr><td>3</td><td>4</td></tr></tbody></table><p>끝</p>`,
    text: "이름\t값\n가\t1\t2\n3\t4\n끝",
  });
  assert.deepEqual(cellsOf(merged), [["이름", "값", ""], ["가", "1", "2"], ["", "3", "4"]], merged);
  const timetable = await pasteInto("", {
    html: `<table><tr><th>요일</th><th>1교시</th><th>2교시</th></tr><tr><td>월</td><td rowspan="3">파이썬</td><td>수학</td></tr><tr><td>화</td><td>영어</td></tr><tr><td>수</td><td>국어</td></tr></table>`,
    text: "",
  });
  assert.deepEqual(cellsOf(timetable), [["요일", "1교시", "2교시"], ["월", "파이썬", "수학"], ["화", "", "영어"], ["수", "", "국어"]], timetable);
  // 화면의 표도 병합 없이 (화면과 저장본이 같은 모양)
  assert.equal(await page.locator(".tiptap td[colspan]:not([colspan='1']), .tiptap td[rowspan]:not([rowspan='1'])").count(), 0);
  // ChatGPT 답을 끌어 복사: <pre> 안 언어 이름·'코드 복사' 단추가 코드와 섞여 코드 블록이 깨지던 것 (2026-11-11)
  const chatgpt = await pasteInto("", {
    html: `<meta charset='utf-8'><p>답</p><pre class="overflow-visible!"><div class="contain-inline-size rounded-2xl relative"><div class="flex items-center text-xs justify-between h-9">python</div><div class="sticky top-9"><div class="absolute end-0 bottom-0"><button class="flex gap-1 items-center">코드 복사</button></div></div><div class="overflow-y-auto p-4" dir="ltr"><code class="whitespace-pre! language-python"><span><span class="hljs-built_in">print</span>(<span class="hljs-string">"hi"</span>)\n</span><span><span class="hljs-keyword">for</span> i <span class="hljs-keyword">in</span> range(3):\n</span><span>    print(i)\n</span></code></div></div></pre><p>끝</p>`,
    text: '답\npython\n코드 복사\nprint("hi")\nfor i in range(3):\n    print(i)\n끝',
  });
  assert.equal(chatgpt, '답\n\n```python\nprint("hi")\nfor i in range(3):\n    print(i)\n```\n\n끝', chatgpt);
  // 글 속 코드가 든 <pre>(머리 없음)는 그대로 한 코드 블록
  const preProse = await pasteInto("", { html: `<pre>실행: <code>npm run dev</code> 그다음 열기</pre>`, text: "실행: npm run dev 그다음 열기" });
  assert.equal(preProse, "```\n실행: npm run dev 그다음 열기\n```", preProse);
  // 줄마다 div인 <pre>에서 한 줄에만 글 속 코드: 코드 뒤 글(명령 결과)과 앞 글($)을 지우지 않는다 (2026-11-11 독립 검토 지적 2)
  const preLines = await pasteInto("", { html: `<pre><div>$ <code>npm i</code></div><div>added 3 packages</div></pre>`, text: "$ npm i\nadded 3 packages" });
  assert.ok(preLines.includes("$ npm i") && preLines.includes("added 3 packages"), preLines);
  // 렌더된 마크다운(교재·블로그 공개 화면)의 코드 <code>…\n</code>: 코드 블록 끝에 빈 줄이 하나 더 생기던 것
  const rendered = await pasteInto("", { html: `<p>앞</p><pre><code class="language-js">const a = 1;\nconsole.log(a);\n</code></pre><p>뒤</p>`, text: "앞\nconst a = 1;\nconsole.log(a);\n뒤" });
  assert.equal(rendered, "앞\n\n```js\nconst a = 1;\nconsole.log(a);\n```\n\n뒤", rendered);
  // 웹 문서 제목의 고리 링크(#·¶·너비 없는 글자·제목 전체 #링크)와 위키백과 [편집]이 제목에 붙어 들어오던 것 (2026-11-11)
  const anchors = await pasteInto("", {
    html:
      `<h2 id="intro">소개<a class="anchor" href="#intro">#</a></h2><h3 id="install">설치하기<a class="headerlink" href="#install" title="Permanent link">¶</a></h3>` +
      `<h3 id="run">실행<a href="#run" class="hash-link" aria-label="Direct link to 실행">​</a></h3><h3 id="syntax"><a href="#syntax">구문</a></h3>` +
      `<div class="mw-heading mw-heading2"><h2 id="역사">역사</h2><span class="mw-editsection"><span class="mw-editsection-bracket">[</span><a href="/w/index.php?action=edit&amp;section=1">편집</a><span class="mw-editsection-bracket">]</span></span></div>` +
      `<h2><a href="https://weniv.co.kr">위니브</a> 소개</h2><p>본문 <a href="#x">안쪽 링크</a></p>`,
    text: "",
  });
  assert.equal(anchors, "## 소개\n\n### 설치하기\n\n### 실행\n\n### 구문\n\n## 역사\n\n## [위니브](https://weniv.co.kr) 소개\n\n본문 [안쪽 링크](#x)", anchors);
  passed.push("붙여넣기 다듬기(워드 목록·체크 상자 목록·구글 문서 빈 줄·병합 칸 표·ChatGPT 코드 블록·제목 고리 링크)");
  // 원문 보기 키 (markdownKeys.js): Enter로 목록 잇기, Tab 들여쓰기(초점 그대로), Ctrl+B 감싸기, 키 편집도 Ctrl+Z로
  await page.setViewportSize({ width: 1100, height: 800 });
  await page.emulateMedia({ colorScheme: "light" });
  await load("- 사과\n");
  await page.getByRole("tab", { name: "마크다운 원문" }).click();
  await settle();
  const area = page.locator("textarea[aria-label$='(마크다운 원문)']");
  await area.focus();
  await area.evaluate((element) => element.setSelectionRange(element.value.indexOf("사과") + 2, element.value.indexOf("사과") + 2));
  await page.keyboard.press("Enter");
  await page.keyboard.type("pear", { delay: 20 });
  await page.keyboard.press("Tab");
  assert.equal(await area.inputValue(), "- 사과\n  - pear\n");
  assert.equal(await area.evaluate((element) => document.activeElement === element), true);
  await page.keyboard.press("Shift+Tab");
  assert.equal(await area.inputValue(), "- 사과\n- pear\n");
  // 키 편집은 입력란의 되돌리기에 남는다 (놀이터는 옆 원문 미리보기가 칠 때마다 바뀌어 친 글의 되돌리기 묶음은 웹판 점검에서 본다)
  await page.keyboard.press(`${mod}+z`);
  assert.equal(await area.inputValue(), "- 사과\n  - pear\n");
  await page.keyboard.press(`${mod}+y`);
  await area.evaluate((element) => element.setSelectionRange(element.value.indexOf("pear"), element.value.indexOf("pear") + 4));
  await page.keyboard.press(`${mod}+b`);
  assert.equal(await area.inputValue(), "- 사과\n- **pear**\n");
  // Esc 다음 Tab은 입력란이 받지 않는다 (키보드만으로 원문 보기를 나가는 길)
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  assert.equal(await area.evaluate((element) => document.activeElement === element), false);
  assert.equal(await area.inputValue(), "- 사과\n- **pear**\n");
  // Esc 다음 Shift+Tab도 밖으로 (Shift를 누르는 것이 Esc 기억을 지우지 않는다)
  await area.focus();
  await page.keyboard.press("Escape");
  await page.keyboard.press("Shift+Tab");
  assert.equal(await area.evaluate((element) => document.activeElement === element), false);
  assert.equal(await area.inputValue(), "- 사과\n- **pear**\n");
  await page.getByRole("tab", { name: "편집" }).click();
  await settle(400);
  // ```js 를 치고 Enter: 언어가 js인 코드 블록 (첫 줄에 js가 남지 않는다)
  await load("앞\n");
  await page.locator(".tiptap p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("```js", { delay: 30 });
  await page.keyboard.press("Enter");
  await page.keyboard.type("let a = 1;", { delay: 10 });
  await settle();
  assert.equal(await source(), "앞\n\n```js\nlet a = 1;\n```\n");
  passed.push("원문 보기 키(목록 잇기·Tab·Ctrl+B·되돌리기)·```js 언어");

  // 단 나누기(위룸): 둘째 단 블록의 핸들은 그 단 바로 앞에 뜨고, 핸들로 곧장 위아래로 끌면 그 단 안에서 옮긴다 (12/4 위룸)
  await page.getByLabel("위룸 모드").check();
  await settle(400);
  // 앞 편집기가 사라지며 보관한 글이 있으면 '저장하지 않은 글이 있어요'가 화면을 가린다
  const discardDraft = page.getByRole("button", { name: "버리기" });
  if (await discardDraft.isVisible()) await discardDraft.click();
  const COLUMNS = "::::div{.columns}\n:::div{.column}\n왼쪽 하나\n\n왼쪽 둘\n:::\n\n:::div{.column}\n오른쪽 하나\n\n오른쪽 둘\n\n오른쪽 셋\n:::\n::::\n";
  await load(COLUMNS);
  const columnBlock = (text) => page.locator(".tiptap p", { hasText: text }).first();
  const rightBox = await columnBlock("오른쪽 셋").boundingBox();
  const leftColumn = await page.locator(".tiptap p", { hasText: "왼쪽 하나" }).first().evaluate((element) => element.parentElement.getBoundingClientRect().toJSON());
  await page.mouse.move(rightBox.x + 20, rightBox.y + rightBox.height / 2);
  await settle();
  const columnGrip = page.locator("[class*=handleBar] button[aria-label='블록 메뉴']");
  const gripBox = await columnGrip.boundingBox();
  assert.ok(gripBox.x > leftColumn.x + leftColumn.width / 2 && gripBox.x + gripBox.width < rightBox.x, `둘째 단 핸들 자리 ${gripBox.x}`);
  const targetBox = await columnBlock("오른쪽 하나").boundingBox();
  const grabX = gripBox.x + gripBox.width / 2;
  const grabY = gripBox.y + gripBox.height / 2;
  await page.mouse.move(grabX, grabY);
  await page.mouse.down();
  for (let step = 1; step <= 12; step += 1) {
    await page.mouse.move(grabX, grabY + ((targetBox.y + 3 - grabY) * step) / 12);
    await page.waitForTimeout(20);
  }
  await settle();
  await page.mouse.up();
  await settle();
  assert.equal(await source(), "::::div{.columns}\n:::div{.column}\n왼쪽 하나\n\n왼쪽 둘\n:::\n\n:::div{.column}\n오른쪽 셋\n\n오른쪽 하나\n\n오른쪽 둘\n:::\n::::\n");
  passed.push("단 나누기 핸들 자리·단 안에서 옮기기");

  assert.deepEqual(errors, []);
  console.log(`PASS editor smoke: ${passed.join(", ")}`);
} finally {
  await browser.close();
  await server.close();
}
