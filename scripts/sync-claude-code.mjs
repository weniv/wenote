// 네 AI 클라이언트의 연결 공통 파일을 wenote 가족 앱으로 복사한다 (절차: docs/claude-code-연결.md).
//
// 원본은 wenote다. 공통 파일은 다른 앱에서 직접 고치지 않는다. wenote에서 고치고 이 스크립트로 나눠 준다.
// 앱마다 다른 것(서버 이름·앱 이름)은 각 앱의 desktop/main/claudeCodeConfig.cjs 한 줄에만 둔다.
//
// 사용법
//   npm run sync:claude-code             네 앱에 복사한다
//   npm run check:ai-sync               복사본과 앱별 연결 구성을 확인한다 (다르면 종료 코드 1)
//   WENOTE_FAMILY=../a,../b              대상 앱 폴더를 바꾼다 (wenote 기준 상대 경로)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const FILES = ["desktop/main/claudeCode.cjs", "desktop/main/terminal.cjs", "desktop/main/aiConfig.cjs", "desktop/main/codex.cjs", "desktop/main/codexConnection.cjs", "tests/claude-code.test.mjs", "tests/ai-connection.test.mjs", "scripts/claude-code-check.mjs", "scripts/ai-smoke.cjs", "scripts/ai-connection-check.mjs", "scripts/smoke-errors.cjs"];
const TARGETS = (process.env.WENOTE_FAMILY || "../wesheet,../wepdf,../wedocs,../wecut").split(",").map((dir) => path.resolve(root, dir.trim()));
const checkOnly = process.argv.includes("--check");
const same = (a, b) => a.replace(/\r\n/g, "\n") === b.replace(/\r\n/g, "\n");

let problems = 0;
const problem = (message) => {
  problems += 1;
  console.log(`  ✗ ${message}`);
};

for (const target of TARGETS) {
  const name = path.basename(target);
  console.log(name);
  if (!fs.existsSync(path.join(target, "package.json"))) {
    problem(`앱 폴더가 없어요: ${target}`);
    continue;
  }
  for (const file of FILES) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    const destination = path.join(target, file);
    const current = fs.existsSync(destination) ? fs.readFileSync(destination, "utf8") : null;
    if (current !== null && same(current, source)) continue;
    if (checkOnly) {
      problem(`${file}: ${current === null ? "없어요" : "wenote 원본과 달라요"}`);
      continue;
    }
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, source);
    console.log(`  → ${file}`);
  }

  // 앱마다 갖출 것: 공통 모듈을 쓰는 앱 몫 파일과 점검 명령
  const config = path.join(target, "desktop/main/claudeCodeConfig.cjs");
  const configText = fs.existsSync(config) ? fs.readFileSync(config, "utf8") : "";
  if (!/require\("\.\/claudeCode\.cjs"\)\.createClaudeCode\(/.test(configText)) problem("desktop/main/claudeCodeConfig.cjs가 claudeCode.cjs의 createClaudeCode()를 쓰지 않아요");
  const pkg = JSON.parse(fs.readFileSync(path.join(target, "package.json"), "utf8"));
  if (pkg.scripts?.["check:claude-code"] !== "node scripts/claude-code-check.mjs") problem('package.json에 "check:claude-code": "node scripts/claude-code-check.mjs"가 없어요');
  if (pkg.scripts?.["check:ai"] !== "node scripts/ai-connection-check.mjs") problem('package.json에 "check:ai" 명령이 없어요');
  const codex = path.join(target, "desktop/main/codexConfig.cjs");
  if (!fs.existsSync(codex) || !fs.readFileSync(codex, "utf8").includes('.createCodex(')) problem("codexConfig.cjs가 공통 Codex 모듈을 쓰지 않아요");
  const menu = path.join(target, "desktop/main/menu.cjs");
  if (!fs.existsSync(menu) || !["actions.openClaudeCode", "actions.connectCodex", "actions.openCodex", "actions.disconnectCodex"].every((action) => fs.readFileSync(menu, "utf8").includes(action))) problem("AI 메뉴에 Claude Code 열기(actions.openClaudeCode)가 없어요");
}

if (problems) {
  console.log(`\n${problems}곳이 맞지 않아요.${checkOnly ? " npm run sync:claude-code로 복사하고, 앱 몫은 docs/claude-code-연결.md를 따라 갖춰 주세요." : ""}`);
  process.exit(1);
}
console.log(checkOnly ? "\n모두 wenote 원본과 같아요." : "\n복사했어요. 각 앱에서 npm test를 돌려 주세요.");
