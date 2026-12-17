// 편집기 본체가 다른 프로젝트에 복사해도 빌드되는지 확인한다.
// - 상대 경로 import는 editor/ 폴더 안에만 닿아야 한다.
// - 패키지 import는 package.json dependencies에 있어야 한다 (가져다 쓰는 프로젝트가 설치할 목록).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const editor = path.join(root, "editor");
const { dependencies } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
const IMPORT = /(?:from\s+|import\s*\(?\s*|@use\s+|@import\s+)["']([^"']+)["']/g;
const packageName = (specifier) => specifier.split("/").slice(0, specifier.startsWith("@") ? 2 : 1).join("/");

const sourceFiles = fs
  .readdirSync(editor, { recursive: true })
  .filter((file) => /\.(jsx?|s?css)$/.test(file))
  .map((file) => path.join(editor, file));

test("editor files only import inside editor/ or listed dependencies", () => {
  const problems = [];
  for (const file of sourceFiles) {
    const text = fs.readFileSync(file, "utf8");
    for (const [, specifier] of text.matchAll(IMPORT)) {
      if (specifier.startsWith("sass:")) continue;
      if (specifier.startsWith(".")) {
        const resolved = path.relative(editor, path.resolve(path.dirname(file), specifier));
        if (resolved.startsWith("..")) problems.push(`${path.relative(root, file)}: ${specifier}`);
      } else if (!dependencies[packageName(specifier)]) {
        problems.push(`${path.relative(root, file)}: ${specifier} (package.json dependencies에 없음)`);
      }
    }
  }
  assert.deepEqual(problems, []);
});
