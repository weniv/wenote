// 로컬 빌드 또는 배포한 웹판에서 확인창·메뉴의 키보드 동작을 실제로 확인한다.
// WEB_CHECK_BASE=https://... npm run web:check (없으면 로컬 빌드를 연다)
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { preview } from "vite";
import { chromium, firefox, webkit } from "playwright";

const root = fileURLToPath(new URL("../", import.meta.url));
const mainApp = fs.existsSync(path.join(root, "vite.web.config.js"));
const configFile = path.join(root, mainApp ? "vite.web.config.js" : "web/vite.config.js");
const BASE = (process.env.WEB_CHECK_BASE || "").replace(/\/+$/, "");
const server = BASE ? null : await preview({ configFile, preview: { host: "127.0.0.1", port: 0, open: false } });
const origin = BASE || `http://127.0.0.1:${server.httpServer.address().port}`;
try {
  for (const [name, engine] of Object.entries({ chromium, firefox, webkit })) {
    const browser = await engine.launch();
    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await context.route("https://dev.wenivops.co.kr/**", (route) => route.fulfill({ status: 200, headers: { "access-control-allow-origin": origin, "access-control-allow-headers": "Content-Type, Session-Id" }, contentType: "application/json", body: '{"session_id":"web-check"}' }));
      const page = await context.newPage();
      const errors = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto(origin + "/");
      // 첫 안내 문서를 준비하는 동안 메뉴부터 보일 수 있다. 실제 문서 화면이 붙은 뒤 입력한다.
      await page.waitForFunction(() => {
        const frame = document.querySelector(".doc-frame.is-active") || document.querySelector(".doc-frame");
        const win = frame?.contentWindow;
        return !!(win && (win.wenote || win.kodocs || win.wsheet || win.wenotePdf || win.wnv));
      });
      await page.locator(".menubar-item").filter({ hasText: /^도움말$/ }).click();
      await page.locator(mainApp ? ".menubar-entry" : ".menu-item").filter({ hasText: /(wenote|wecut|wedocs).*정보$/ }).click();
      const dialog = page.locator('[aria-modal="true"]');
      await dialog.waitFor({ state: "visible" });
      assert.ok(await dialog.getAttribute("aria-labelledby"), "확인창에는 읽을 수 있는 이름이 있어야 한다");
      const beforeFrames = await page.locator("iframe").count();
      await page.evaluate(() => document.querySelector(".doc-frame")?.contentWindow?.focus());
      assert.ok(await dialog.evaluate((box) => box.contains(document.activeElement)), "늦게 준비된 문서 화면이 확인창 초점을 빼앗지 않는다");
      await page.keyboard.press("Alt+n");
      assert.equal(await page.locator("iframe").count(), beforeFrames, "확인창 뒤에 새 문서를 만들지 않는다");
      await page.keyboard.press("Tab");
      assert.ok(await dialog.evaluate((box) => box.contains(document.activeElement)));
      await page.keyboard.press("Shift+Tab");
      assert.ok(await dialog.evaluate((box) => box.contains(document.activeElement)));
      await page.evaluate(() => document.querySelector(".menubar-item").focus());
      assert.ok(await dialog.evaluate((box) => box.contains(document.activeElement)), "뒤쪽 메뉴로 초점을 옮길 수 없다");
      await page.keyboard.press("Escape");
      await dialog.waitFor({ state: "hidden" });
      assert.equal(await page.locator(".menubar[inert], .menubar-menus[inert], .frames[inert]").count(), 0, "확인창을 닫으면 편집 화면을 다시 쓴다");
      if (mainApp) {
        // 메뉴 막대는 키보드만으로 열고 하위 메뉴까지 갈 수 있다 (Enter·Space·↓, →·←)
        for (const key of ["Enter", " ", "ArrowDown"]) {
          await page.evaluate(() => document.querySelector("button.menubar-item").focus());
          await page.keyboard.press(key === " " ? "Space" : key);
          await page.locator(".menubar-popup").first().waitFor({ state: "visible" });
          assert.ok(await page.evaluate(() => document.activeElement?.classList.contains("menubar-entry")), `${JSON.stringify(key)}로 연 메뉴의 첫 항목에 초점이 있다`);
          await page.keyboard.press("Escape");
          assert.equal(await page.locator(".menubar-popup").count(), 0);
        }
        await page.evaluate(() => document.querySelector("button.menubar-item").focus());
        await page.keyboard.press("Enter");
        const hasSub = await page.evaluate(() => {
          const entry = document.querySelector('.menubar-popup [aria-haspopup="menu"]');
          entry?.focus();
          return !!entry;
        });
        if (hasSub) {
          await page.keyboard.press("ArrowRight");
          assert.equal(await page.locator(".menubar-popup.is-sub").count(), 1, "→로 하위 메뉴를 연다");
          await page.keyboard.press("ArrowLeft");
          assert.equal(await page.locator(".menubar-popup.is-sub").count(), 0, "←로 하위 메뉴를 닫는다");
          assert.ok(await page.evaluate(() => document.activeElement?.getAttribute("aria-haspopup") === "menu"), "닫으면 항목으로 초점이 돌아온다");
        }
        await page.keyboard.press("Escape");
      }
      if (!mainApp) {
        await page.evaluate(() => {
          const host = window.wsheetHost || window.kodocsHost || window.wenoteHost;
          window.__webCheckAnswers = [];
          for (const message of ["첫 번째 확인", "두 번째 확인"]) {
            host.ask({ message, buttons: [{ id: "ok", label: "확인", primary: true }, { id: "cancel", label: "취소" }], cancelId: "cancel" }).then((answer) => window.__webCheckAnswers.push(answer));
          }
        });
        await page.getByRole("alertdialog", { name: "첫 번째 확인" }).waitFor();
        assert.equal(await dialog.count(), 1, "여러 확인창을 겹치지 않는다");
        await page.keyboard.press("Shift+Tab");
        assert.equal(await page.evaluate(() => document.activeElement.textContent), "취소");
        await page.keyboard.press("Escape");
        await page.getByRole("alertdialog", { name: "두 번째 확인" }).waitFor();
        await page.keyboard.press("Escape");
        await page.waitForFunction(() => window.__webCheckAnswers.length === 2);
        assert.deepEqual(await page.evaluate(() => window.__webCheckAnswers), ["cancel", "cancel"]);
      }
      assert.deepEqual(errors, [], "웹 화면 오류");
      console.log(`PASS ${name}: modal focus, shortcuts, accessible name, queued dialogs (${origin})`);
      await context.close();
    } finally {
      await browser.close();
    }
  }
} finally {
  await server?.close();
}
