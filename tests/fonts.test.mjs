import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import { createHash } from "node:crypto";
import { FONT_CHOICES, choicesFromLocalFonts, fontChoiceByKey, localFontChoice, fontLabelOf } from "../editor/lib/fontChoices.js";
import { docStyleToCss, normalizeDocStyle } from "../desktop/renderer/style/docStyle.js";

test("설치 글꼴 이름은 중복 없이 표시하고 재시작 후에도 문서 서식에 남는다", () => {
  const choices = choicesFromLocalFonts([{ family: "My Korean Font" }, { family: "My Korean Font" }, { family: "Pretendard" }, { family: "" }]);
  assert.equal(choices.length, 1);
  const style = normalizeDocStyle({ body: { font: choices[0].key } });
  assert.equal(style.body.font, "local:My Korean Font");
  assert.equal(fontChoiceByKey(style.body.font).family, '"My Korean Font", sans-serif');
  assert.match(docStyleToCss(style), /font-family: "My Korean Font", sans-serif !important/);
  assert.equal(fontLabelOf('"My Korean Font", sans-serif'), "My Korean Font");
});

test("설치 글꼴 이름으로 CSS·HTML을 삽입할 수 없다", () => {
  for (const name of ['a";color:red', "</style>", "x\ny", "x\\22", "x'", "x,y", "x".repeat(129)]) {
    assert.equal(localFontChoice(name), null);
    assert.equal(normalizeDocStyle({ h1: { font: `local:${name}` } }).h1.font, null);
  }
});

test("포함한 무료 글꼴은 기록한 원본 해시와 일치하며 라이선스가 함께 있다", () => {
  const manifest = JSON.parse(fs.readFileSync(new URL("../desktop/licenses/fonts.json", import.meta.url), "utf8"));
  assert.equal(manifest.length, 14);
  for (const font of manifest) {
    const bytes = fs.readFileSync(new URL(`../desktop/renderer/assets/fonts/${font.file}`, import.meta.url));
    assert.equal(createHash("sha256").update(bytes).digest("hex"), font.sha256);
    assert.equal(font.license, "OFL-1.1");
  }
  for (const name of ["Nanum", "NotoSansKR", "pretendard"]) {
    assert.match(fs.readFileSync(new URL(`../desktop/licenses/${name}-LICENSE.txt`, import.meta.url), "utf8"), /SIL OPEN FONT LICENSE Version 1.1/);
  }
  for (const name of ["NanumMyeongjo", "NanumPen", "NanumSquareNeo", "RIDIBatang", "Paperlogy", "D2Coding"]) {
    assert.match(fs.readFileSync(new URL(`../desktop/licenses/${name}-LICENSE.txt`, import.meta.url), "utf8"), /SIL Open Font License, Version 1\.1/i);
  }
});

test("목록의 앱 글꼴은 모두 앱에 넣은 @font-face 이름과 같다", () => {
  const source = fs.readFileSync(new URL("../desktop/renderer/bundledFonts.js", import.meta.url), "utf8");
  const bundled = new Set([...source.matchAll(/^\s*\["([^"]+)", \w+, "/gm)].map((match) => match[1]));
  for (const name of ["NanumMyeongjo", "RIDIBatang", "NanumSquare Neo", "Paperlogy", "Nanum Pen Script", "D2Coding"]) {
    assert.ok(bundled.has(name), name);
  }
  for (const key of ["nanum-myeongjo", "ridi-batang", "nanum-square-neo", "paperlogy", "nanum-pen", "d2coding"]) {
    const family = fontChoiceByKey(key).family.split(",")[0].replace(/"/g, "");
    assert.ok(bundled.has(family), key);
  }
  // 이전에 저장한 문서가 쓰는 키는 그대로 있다
  for (const key of ["pretendard", "noto-sans-kr", "nanum-gothic", "nanum-barun-gothic", "gothic", "myeongjo", "gulim", "dotum", "mono"]) {
    assert.ok(fontChoiceByKey(key), key);
  }
});

test("데스크톱 앱에만 넣은 글꼴은 bundled로 표시해 글꼴 파일이 없는 웹(host bundledFonts = false)에서 뺀다", () => {
  // wenote 기본 host는 모두 보인다. 위니버시티 웹 복사본의 host.js는 false다.
  assert.deepEqual(FONT_CHOICES.filter((choice) => choice.bundled).map((choice) => choice.key), ["nanum-square-neo", "paperlogy", "nanum-myeongjo", "ridi-batang", "nanum-pen", "d2coding"]);
  assert.equal(FONT_CHOICES.length, 15);
});
