import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { preview } from 'vite';
import { chromium, firefox, webkit } from 'playwright';

const root = fileURLToPath(new URL('../', import.meta.url));
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wenote-web-'));
// Windows 메모장·한글에서 만든 문서처럼 BOM과 CRLF가 있고, 문단 안에서 줄을 바꿔 쓴 파일. 내려받아 저장해도 그대로여야 한다.
const name = '한국어 문서.md', source = '\uFEFF한국어 문서의 첫 줄\r\n둘째 줄 [메모] 9.1~9.30\r\n\r\n# 제목\r\n\r\n* 첫째\r\n* 둘째 😀\r\n';
const sample = path.join(temp, name); fs.writeFileSync(sample, source);
// 서식이 있어 "문서 모양 그대로" 여는 HTML 보고서. 빈 칸(Firefox는 편집 중 <br>을 넣는다)과 엔터티가 있다.
const htmlName = '보고서.html';
const htmlSource = '<!doctype html>\r\n<html lang="ko">\r\n<head>\r\n<meta charset="utf-8">\r\n<style>td { border: 1px solid #999; }</style>\r\n</head>\r\n<body>\r\n<h1>R&amp;R 정리</h1>\r\n<table><tr><td>소계</td><td></td><td>In&nbsp;[1]</td></tr></table>\r\n</body>\r\n</html>\r\n';
const htmlSample = path.join(temp, htmlName); fs.writeFileSync(htmlSample, htmlSource);
const server = await preview({ configFile: path.join(root, 'vite.web.config.js'), preview: { host: '127.0.0.1', port: Number(process.env.WENOTE_SMOKE_PORT) || 0, strictPort: !!process.env.WENOTE_SMOKE_PORT, open: false } });
try {
  for (const [kind, engine] of Object.entries({ chromium, firefox, webkit })) {
    const browser = await engine.launch();
    try {
      const page = await browser.newPage({ acceptDownloads: true });
      const errors = []; page.on('pageerror', e => errors.push(e.message));
      await page.addInitScript(() => { delete window.showOpenFilePicker; delete window.showSaveFilePicker; delete window.showDirectoryPicker; });
      // 느린 첫 접속에서도 예제 로딩이 사용자가 연 문서를 가로채지 않아야 한다.
      let releaseGuide, guideRequested;
      const guideGate = new Promise(resolve => { releaseGuide = resolve; });
      const requested = new Promise(resolve => { guideRequested = resolve; });
      if (kind === 'chromium') await page.route('**/bundled/guide.md', async route => {
        guideRequested();
        await guideGate;
        await route.continue();
      });
      // 예제 받기가 끝나지 않으면(끊긴 연결) 기다리다가 예제 없이 메뉴를 연다 (메뉴 없는 화면에 머물지 않는다)
      if (kind === 'firefox') await page.route('**/bundled/guide.md', () => new Promise(() => {}));
      await page.goto(server.resolvedUrls.local[0]);
      if (kind === 'chromium') {
        await requested;
        assert.equal(await page.getByRole('button', { name: '파일', exact: true }).count(), 0, '초기 문서 준비 후 파일 메뉴 활성화');
        releaseGuide();
      }
      const choose = async () => {
        await page.getByRole('button', { name: '파일', exact: true }).click();
        const chooser = page.waitForEvent('filechooser');
        await page.getByText('열기…', { exact: true }).click();
        return chooser;
      };
      await (await choose()).setFiles(sample);
      await page.waitForFunction(name => document.title.includes(name), name);
      let frame = await (await page.locator('iframe.doc-frame.is-active').elementHandle()).contentFrame();
      // 내용은 편집기가 뜬 다음 차례에 들어온다. 그 전에 커서를 옮기면 내용이 들어올 때 커서가 문서 끝으로 밀린다(느린 CI)
      await frame.locator('.ProseMirror', { hasText: '한국어 문서의 첫 줄' }).waitFor();
      await frame.locator('.ProseMirror').focus();
      const mod = process.platform === 'darwin' ? 'Meta' : 'Control';
      await page.keyboard.press(`${mod}+Home`);
      // Mac의 문서 첫머리 이동 키.
      if (process.platform === 'darwin') await page.keyboard.press('Meta+ArrowUp');
      // WebKit의 Home 동작은 실행 OS와 다를 수 있다. 이 시험은 원문 보존을 검증하므로 삽입 위치를 직접 정한다.
      await frame.locator('.ProseMirror').evaluate((element) => {
        const range = element.ownerDocument.createRange();
        range.selectNodeContents(element.firstElementChild || element);
        range.collapse(true);
        const selection = element.ownerDocument.getSelection();
        selection.removeAllRanges();
        selection.addRange(range);
        element.ownerDocument.dispatchEvent(new Event('selectionchange'));
      });
      await page.keyboard.insertText('저장검증 ');
      // 한글 조합 입력(IME): 조합을 마칠 때 화면 글을 다시 읽어도 문단 안 줄바꿈이 강제 줄바꿈("  " + 줄바꿈)이 되지 않아야 한다
      const composed = kind === 'chromium' ? '한' : '';
      if (composed) {
        const cdp = await page.context().newCDPSession(page);
        for (const step of ['ㅎ', '하', '한']) await cdp.send('Input.imeSetComposition', { text: step, selectionStart: step.length, selectionEnd: step.length });
        await cdp.send('Input.insertText', { text: composed });
      }
      const download = page.waitForEvent('download');
      await page.keyboard.press(`${mod}+s`);
      const saved = path.join(temp, `${kind}.md`); await (await download).saveAs(saved);
      // 고친 글자 말고는 한 바이트도 바뀌지 않는다 (BOM·CRLF·문단 안 줄바꿈·목록 기호·괄호 표기)
      assert.equal(fs.readFileSync(saved, 'utf8'), source.replace('한국어 문서의', `저장검증 ${composed}한국어 문서의`));
      await (await choose()).setFiles(saved);
      await page.waitForFunction(name => document.title.includes(name), `${kind}.md`);
      frame = await (await page.locator('iframe.doc-frame.is-active').elementHandle()).contentFrame();
      // 다시 연 문서에 고친 글자가 있다 (내용이 들어올 때까지 기다린다)
      await frame.locator('.ProseMirror', { hasText: '저장검증' }).waitFor({ timeout: 10000 });
      assert.equal(await page.locator('input[type=file]').count(), 0, '파일 입력 요소 정리');

      // HTML 문서(문서 모양 그대로): 고치면 저장하지 않은 표시(●)가 뜨고, 고친 글자 말고는 원문(&nbsp;·&amp;·빈 칸)이 그대로다
      await (await choose()).setFiles(htmlSample);
      await page.waitForFunction(name => document.title.includes(name), htmlName);
      frame = await (await page.locator('iframe.doc-frame.is-active').elementHandle()).contentFrame();
      // 문서 화면(iframe)이 다 그려질 때까지 기다린다 (frameLocator가 기다린다)
      await frame.frameLocator('iframe').first().locator('h1').click();
      await page.keyboard.press('End');
      await page.keyboard.insertText(' 고침');
      await page.waitForFunction(() => document.title.startsWith('●'), null, { timeout: 5000 });
      const htmlDownload = page.waitForEvent('download');
      // Safari(WebKit)는 문서 화면 안의 단축키를 바깥 화면에 알리지 않는다: 메뉴로 저장한다
      if (kind === 'webkit') {
        await page.getByRole('button', { name: '파일', exact: true }).click();
        await page.getByText('저장', { exact: true }).click();
      } else await page.keyboard.press(`${mod}+s`);
      const savedHtml = path.join(temp, `${kind}.html`); await (await htmlDownload).saveAs(savedHtml);
      assert.equal(fs.readFileSync(savedHtml, 'utf8'), htmlSource.replace('R&amp;R 정리', 'R&amp;R 정리 고침'));
      assert.deepEqual(errors, []);
      console.log(`PASS ${kind}: fallback picker, Korean edit${composed ? " (IME)" : ""}, byte-exact download, reopen, HTML page edit`);
    } finally { await browser.close(); }
  }
} finally { await server.close(); fs.rmSync(temp, { recursive: true, force: true, maxRetries: 3 }); }
