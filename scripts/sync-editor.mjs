// wenote 편집기 본체를 이 프로젝트로 복사한다.
//
// 이 파일을 프로젝트의 scripts/sync-editor.mjs로 복사하고, 아래 "설정"만 프로젝트에 맞게 고친다.
// package.json에 "sync:editor": "node scripts/sync-editor.mjs"를 넣어 쓴다.
//
// - 원본은 wenote 저장소의 editor/ 폴더다. 편집기를 고칠 때는 wenote에서 고치고 이 스크립트로 가져온다.
// - 복사한 파일 첫 줄에 원본 경로를 남긴다. 복사본은 직접 고치지 않는다.
// - host.js(프로젝트별 기능)는 덮어쓰지 않는다. 프로젝트에 없을 때만 wenote의 기본값을 한 번 복사한다.
// - wenote에서 사라진 파일은 표시(첫 줄)가 있는 복사본만 지운다. 같은 폴더에 둔 프로젝트 파일은 건드리지 않는다.
//
// 사용법
//   npm run sync:editor            wenote에서 복사한다
//   npm run sync:editor -- --check 복사본이 원본과 같은지만 확인한다 (다르면 종료 코드 1)
//   WENOTE_SOURCE=경로             wenote 저장소 위치를 바꾼다
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ── 설정 ─────────────────────────────────────────────────────────────
// wenote 저장소 위치 (프로젝트 루트 기준)
const SOURCE = process.env.WENOTE_SOURCE || "../wenote";
// 편집기를 둘 폴더 (프로젝트 루트 기준)
const TARGET = "src/editor";
// 복사할 폴더. 프로젝트 사이트의 본문 서식을 쓰면 "styles"를 빼고 host.js에서 사이트 서식을 부른다.
const DIRS = ["lib", "components", "styles"];
// 프로젝트가 자기 것으로 갖는 파일 (없을 때만 기본값을 복사하고, 그 뒤로는 덮어쓰지 않는다)
const HOST_FILES = ["lib/host.js", "components/host.js"];
// ─────────────────────────────────────────────────────────────────────

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.resolve(root, SOURCE, "editor");
const target = path.resolve(root, TARGET);
const checkOnly = process.argv.includes("--check");

if (!fs.existsSync(source)) {
  console.error(`wenote 편집기를 찾지 못했습니다: ${source}\nWENOTE_SOURCE로 wenote 저장소 위치를 알려 주세요.`);
  process.exit(1);
}

const MARKER = "자동 복사 — 직접 고치지 말고 wenote에서 고친 뒤 npm run sync:editor";
const header = (relative) =>
  relative.endsWith(".css") ? `/* ${MARKER}: wenote/editor/${relative} */\n` : `// ${MARKER}: wenote/editor/${relative}\n`;
// 본체가 편집기 폴더 밖을 부르면 다른 프로젝트에서 빌드되지 않는다. 프로젝트 기능은 host.js를 거쳐야 한다.
const RELATIVE_IMPORT = /(?:from\s+|import\s*\(?\s*|@use\s+|@import\s+)["'](\.{1,2}\/[^"']*)["']/g;
const sameText = (a, b) => a.replace(/\r\n/g, "\n") === b.replace(/\r\n/g, "\n");

const files = new Map();
for (const dir of DIRS) {
  for (const name of fs.readdirSync(path.join(source, dir))) {
    const relative = `${dir}/${name}`;
    if (HOST_FILES.includes(relative)) continue;
    const text = fs.readFileSync(path.join(source, relative), "utf8");
    for (const [, specifier] of text.matchAll(RELATIVE_IMPORT)) {
      const resolved = path.relative(source, path.resolve(source, dir, specifier));
      const topDir = resolved.split(path.sep)[0];
      if (resolved.startsWith("..") || !DIRS.includes(topDir)) {
        throw new Error(`wenote/editor/${relative}: 복사하지 않는 곳(${specifier})을 부릅니다. DIRS 설정이나 원본을 확인해 주세요.`);
      }
    }
    files.set(relative, header(relative) + text);
  }
}

const changed = [];
for (const [relative, text] of files) {
  const file = path.join(target, relative);
  const current = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
  // git이 체크아웃할 때 줄바꿈을 CRLF로 바꾸는 환경이 있어 줄바꿈 차이는 같은 것으로 본다
  if (current !== null && sameText(current, text)) continue;
  changed.push(relative);
  if (!checkOnly) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
}

// host.js가 없으면 기본값을 한 번 복사한다 (표시를 남기지 않는다: 프로젝트가 고쳐 쓰는 파일)
const created = [];
for (const relative of HOST_FILES) {
  if (!DIRS.includes(relative.split("/")[0])) continue;
  const file = path.join(target, relative);
  if (fs.existsSync(file)) continue;
  created.push(relative);
  if (!checkOnly) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.copyFileSync(path.join(source, relative), file);
  }
}

// 원본에서 사라진 복사본을 지운다 (표시가 있는 파일만)
const stale = [];
for (const dir of DIRS) {
  const folder = path.join(target, dir);
  if (!fs.existsSync(folder)) continue;
  for (const name of fs.readdirSync(folder)) {
    const relative = `${dir}/${name}`;
    if (files.has(relative) || !fs.statSync(path.join(folder, name)).isFile()) continue;
    if (!fs.readFileSync(path.join(folder, name), "utf8").includes(MARKER)) continue;
    stale.push(relative);
    if (!checkOnly) fs.rmSync(path.join(folder, name));
  }
}

if (checkOnly) {
  const different = [...changed, ...created, ...stale];
  if (different.length) {
    console.error(`편집기 복사본이 wenote와 다릅니다: ${different.join(", ")}\nnpm run sync:editor 를 실행하세요.`);
    process.exit(1);
  }
  console.log("편집기 복사본이 wenote와 같습니다.");
} else {
  console.log(`복사 ${changed.length}개, 기본 host ${created.length}개, 삭제 ${stale.length}개 (원본: ${source})`);
  [...changed.map((f) => `  + ${f}`), ...created.map((f) => `  * ${f} (기본값, 프로젝트에 맞게 고칠 것)`), ...stale.map((f) => `  - ${f}`)].forEach(
    (line) => console.log(line)
  );
}
