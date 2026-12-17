// 데스크톱 앱(desktop/)에서 Electron 없이 검사할 수 있는 부분: 파일 줄바꿈·BOM 보존, 이미지 저장 이름, 이미지 주소 변환
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createRequire } from "node:module";
import {
  assetBaseUrl,
  assetUrlToPath,
  dirnameOf,
  fileUrlToPath,
  pathToFileUrl,
  restoreAssetUrls,
  toAssetUrl,
  toLinkUrl,
} from "../desktop/renderer/assetPaths.js";

const require = createRequire(import.meta.url);
const { decodeBytes, decodeText, encodeBytes, encodeText, isMarkdownPath } = require("../desktop/main/textFile.cjs");
const { copyDocumentImages, imageFileName, relativeImagePaths, saveDocumentImage } = require("../desktop/main/images.cjs");
const { createDraftStore } = require("../desktop/main/drafts.cjs");

test("CRLF·BOM 파일은 편집기에 \\n으로 주고, 저장할 때 원래대로 되돌린다", () => {
  for (const raw of ["# 제목\r\n\r\n본문\r\n", "\uFEFF# 제목\n본문\n", "# 제목\n본문", ""]) {
    const { content, format } = decodeText(raw);
    assert.ok(!content.includes("\r"));
    assert.equal(encodeText(content, format), raw);
  }
});

test("CRLF 파일에 새로 쓴 줄도 CRLF로 저장한다", () => {
  const { content, format } = decodeText("가\r\n나\r\n");
  assert.equal(encodeText(`${content}다\n`, format), "가\r\n나\r\n다\r\n");
});

test("줄바꿈이 섞인 파일: 고치지 않으면 한 바이트도 바뀌지 않고, 고친 뒤에도 다른 줄의 줄바꿈은 그대로다", () => {
  // 한글·워드에서 옮긴 문서처럼 거의 LF인데 몇 줄만 CRLF인 파일
  const lines = Array.from({ length: 40 }, (_, index) => `줄 ${index}`);
  const raw = lines.map((line, index) => line + (index === 3 || index === 20 ? "\r\n" : "\n")).join("");
  const { content, format } = decodeText(raw);
  assert.equal(format.eol, "\n", "많은 쪽 줄바꿈을 기본으로");
  assert.ok(!content.includes("\r"));
  assert.equal(encodeText(content, format), raw);
  assert.deepEqual(encodeBytes(content, format), Buffer.from(raw));

  // 가운데 줄 하나를 고치고, 새 줄을 넣고, 한 줄을 지운다
  const edited = content.replace("줄 10\n", "고친 줄 10\n새 줄\n").replace("줄 30\n", "");
  const expected = raw.replace("줄 10\n", "고친 줄 10\n새 줄\n").replace("줄 30\n", "");
  assert.equal(encodeText(edited, format), expected);
  // 줄 20의 CRLF는 앞뒤가 바뀌어도 그 줄을 따라간다
  assert.match(encodeText(`머리\n${edited}`, format), /줄 20\r\n/);
  // CRLF였던 줄을 고쳐도 그 줄은 CRLF 그대로다 (한 줄이 한 줄을 대신할 때)
  assert.equal(encodeText(content.replace("줄 20\n", "고친 줄 20\n"), format), raw.replace("줄 20\r\n", "고친 줄 20\r\n"));
  // 거의 CRLF인 파일의 LF 한 줄도 지킨다
  const crlf = "가\r\n나\n다\r\n라\r\n";
  const decoded = decodeText(crlf);
  assert.equal(decoded.format.eol, "\r\n");
  assert.equal(encodeText(decoded.content, decoded.format), crlf);
  assert.equal(encodeText(`${decoded.content}마\n`, decoded.format), `${crlf}마\r\n`);
});

test("마크다운 확장자", () => {
  assert.ok(isMarkdownPath("C:\\문서\\README.MD"));
  assert.ok(isMarkdownPath("/a/b.markdown"));
  assert.ok(!isMarkdownPath("/a/b.png"));
});

test("이미지 파일 이름: 마크다운 주소를 깨는 글자는 바꾸고, 클립보드 이미지는 시각으로 이름 붙인다", () => {
  const date = new Date(2026, 9, 4, 9, 5, 7);
  assert.equal(imageFileName("image.png", "image/png", date), "image-20261004-090507.png");
  assert.equal(imageFileName("", "image/jpeg", date), "image-20261004-090507.jpg");
  assert.equal(imageFileName("내 사진 (1).PNG", "image/png", date), "내-사진-1.png");
  assert.equal(imageFileName("a[b]#c.webp", "", date), "a-b-c.webp");
});

test("같은 이름 이미지는 -1, -2를 붙여 저장하고 문서 기준 상대 경로를 돌려준다", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wenote-"));
  try {
    const doc = path.join(dir, "글.md");
    const bytes = new Uint8Array([1, 2, 3]);
    assert.equal(await saveDocumentImage(doc, { name: "그림.png", type: "image/png", bytes }), "images/그림.png");
    assert.equal(await saveDocumentImage(doc, { name: "그림.png", type: "image/png", bytes }), "images/그림-1.png");
    assert.deepEqual([...fs.readFileSync(path.join(dir, "images", "그림-1.png"))], [1, 2, 3]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("자동 보관본은 디스크에 바로 쓰고 다시 읽는다", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wenote-drafts-"));
  try {
    const store = createDraftStore(dir);
    store.set("editor-draft:desktop-file:C:\\글.md", "내용");
    assert.deepEqual(createDraftStore(dir).loadAll(), { "editor-draft:desktop-file:C:\\글.md": "내용" });
    store.remove("editor-draft:desktop-file:C:\\글.md");
    assert.deepEqual(createDraftStore(dir).loadAll(), {});
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("문서 기준 이미지 주소를 화면 주소로 바꾼다", () => {
  const dir = "C:/Users/me/글";
  const asset = (filePath) => `wenote-asset://file/${encodeURIComponent(filePath)}`;
  assert.equal(toAssetUrl("images/a%20b.png", dir), asset("C:/Users/me/글/images/a b.png"));
  assert.equal(toAssetUrl("./images/그림.png?v=1", dir), asset("C:/Users/me/글/./images/그림.png"));
  assert.equal(toAssetUrl("C:\\pics\\a.png", dir), asset("C:/pics/a.png"));
  assert.equal(toAssetUrl("file:///Users/me/a%20b.png", dir), asset("/Users/me/a b.png"));
  assert.equal(toAssetUrl("/Users/me/a.png", ""), asset("/Users/me/a.png"));
  // 바꾸지 않는 주소
  for (const src of ["https://weniv.co.kr/a.png", "data:image/png;base64,AAAA", "blob:abc", "#x"]) {
    assert.equal(toAssetUrl(src, dir), src);
  }
  // 새 문서(폴더 없음)는 상대 경로를 그대로 둔다
  assert.equal(toAssetUrl("images/a.png", ""), "images/a.png");
});

test("화면 주소가 본문에 들어오면 저장 전에 상대 경로로 되돌린다", () => {
  const dir = "C:/Users/me/글";
  const markdown = `![a](${toAssetUrl("images/a b.png", dir)}) ![b](${toAssetUrl("D:/other/b.png", dir)})`;
  assert.equal(restoreAssetUrls(markdown, dir), "![a](images/a%20b.png) ![b](file:///D:/other/b.png)");
  assert.equal(restoreAssetUrls("그대로", dir), "그대로");
});

test("미리보기 링크: 상대 경로는 file: 주소로, 인터넷 주소는 그대로", () => {
  assert.equal(toLinkUrl("다른 글.md", "C:/docs"), "file:///C:/docs/%EB%8B%A4%EB%A5%B8%20%EA%B8%80.md");
  assert.equal(toLinkUrl("https://weniv.co.kr", "C:/docs"), "https://weniv.co.kr");
  assert.equal(toLinkUrl("#제목", "C:/docs"), "#제목");
  assert.equal(fileUrlToPath(pathToFileUrl("C:/docs/다른 글.md")), "C:/docs/다른 글.md");
  assert.equal(fileUrlToPath(pathToFileUrl("/Users/me/a b.md")), "/Users/me/a b.md");
});

test("경로의 폴더", () => {
  assert.equal(dirnameOf("C:\\Users\\me\\a.md"), "C:/Users/me");
  assert.equal(dirnameOf("/Users/me/a.md"), "/Users/me");
  assert.equal(dirnameOf("/a.md"), "/");
});

test("UTF-16 파일은 같은 인코딩으로, UTF-8 파일은 바이트 그대로 저장한다", () => {
  for (const bytes of [
    Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("# 제목\r\n본문\r\n", "utf16le")]),
    Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from("# 제목\n", "utf16le").swap16()]),
    Buffer.from("\uFEFF# 제목\n본문\n", "utf8"),
    Buffer.from("# 제목\n본문\n", "utf8"),
  ]) {
    const { content, format, notice } = decodeBytes(bytes);
    assert.match(content, /^# 제목\n/);
    assert.equal(notice, undefined);
    assert.deepEqual(encodeBytes(content, format), bytes);
  }
});

test("예전 한국어 인코딩(EUC-KR) 파일은 읽고, 저장하면 UTF-8이 된다고 알린다", () => {
  // "안녕" (EUC-KR)
  const { content, format, notice } = decodeBytes(Buffer.from([0xbe, 0xc8, 0xb3, 0xe7, 0x0a]));
  assert.equal(content, "안녕\n");
  assert.match(notice, /UTF-8/);
  assert.deepEqual(encodeBytes(content, format), Buffer.from("안녕\n", "utf8"));
});

test("글자 파일이 아니면 열지 않는다", () => {
  assert.throws(() => decodeBytes(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x00, 0x1a])), /글자로 된 문서가 아니에요/);
});

test("네트워크 공유 폴더의 문서도 옆 그림 주소를 되살린다", () => {
  const dir = "//nas/팀/문서";
  const src = toAssetUrl("images/a.png", dir);
  assert.equal(assetUrlToPath(src), "//nas/팀/문서/images/a.png");
  assert.equal(toAssetUrl("//cdn.example.com/a.png", dir), "https://cdn.example.com/a.png");
  const base = assetBaseUrl("\\\\nas\\팀\\문서");
  assert.match(base, /^wenote-asset:\/\/local\/UNC\/nas\//);
  assert.equal(assetUrlToPath(new URL("images/a.png", base).href), "//nas/팀/문서/images/a.png");
  assert.equal(assetUrlToPath(new URL("a.png", assetBaseUrl("C:/Users/me")).href), "C:/Users/me/a.png");
});

test("다른 이름으로 저장하면 문서 옆 그림을 새 폴더로 복사한다 (인터넷·절대 경로·폴더 밖은 빼고)", async () => {
  const content = [
    "![a](images/a.png)",
    '![공백](images/b%20c.png "제목")',
    "![웹](https://weniv.co.kr/x.png) ![밖](../out.png) ![절대](/abs/y.png)",
    '<img src="./images/d.jpg" width="100">',
    "[참조]: images/e.gif",
    "![글](notes.md)",
  ].join("\n\n");
  assert.deepEqual(relativeImagePaths(content).sort(), ["images/a.png", "images/b c.png", "images/d.jpg", "images/e.gif"]);

  const from = fs.mkdtempSync(path.join(os.tmpdir(), "wenote-from-"));
  const to = fs.mkdtempSync(path.join(os.tmpdir(), "wenote-to-"));
  fs.mkdirSync(path.join(from, "images"));
  for (const name of ["a.png", "b c.png", "d.jpg"]) fs.writeFileSync(path.join(from, "images", name), name);
  // 새 자리에 이미 있는 파일은 덮어쓰지 않는다
  fs.mkdirSync(path.join(to, "images"));
  fs.writeFileSync(path.join(to, "images", "d.jpg"), "existing");
  assert.equal(await copyDocumentImages(content, from, to), 2);
  assert.equal(fs.readFileSync(path.join(to, "images", "b c.png"), "utf8"), "b c.png");
  assert.equal(fs.readFileSync(path.join(to, "images", "d.jpg"), "utf8"), "existing");
  assert.equal(await copyDocumentImages(content, from, from), 0);
  fs.rmSync(from, { recursive: true, force: true });
  fs.rmSync(to, { recursive: true, force: true });
});

test("Windows 설치 화면의 사용권은 UTF-8 BOM·CRLF 사본을 써서 한글이 깨지지 않는다", async () => {
  const { installerLicense, INSTALLER_LICENSE } = await import("../scripts/installer-license.mjs");
  const bytes = installerLicense("wenote 개인 무료 사용 라이선스\n둘째 줄\r\n셋째 줄\n");
  assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.equal(bytes.subarray(3).toString("utf8"), "wenote 개인 무료 사용 라이선스\r\n둘째 줄\r\n셋째 줄\r\n");
  assert.equal(installerLicense("﻿가").subarray(3).toString("utf8"), "가", "BOM을 두 번 붙이지 않는다");
  const builder = (await import("node:fs")).readFileSync(new URL("../electron-builder.yml", import.meta.url), "utf8");
  const nsis = builder.slice(builder.indexOf("nsis:"));
  assert.ok(nsis.includes(`license: ${INSTALLER_LICENSE}`), "nsis.license가 사본을 가리킨다");
});
