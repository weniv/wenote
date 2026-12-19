// 설정 파일 (F4): 쓰다 꺼져도 설정이 기본값으로 초기화되지 않고, 값 모양이 틀려도 예외가 나지 않는다
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";

const require = createRequire(import.meta.url);
const { createSettings } = require("../desktop/main/settings.cjs");

const withDir = (run) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "wenote-settings-"));
  try {
    run(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

test("저장한 설정은 다시 만들어도 그대로다 (임시 파일이 남지 않는다)", () => {
  withDir((dir) => {
    const settings = createSettings(dir);
    settings.setWorkspace("C:\\notes");
    settings.set("autoSave", true);
    const again = createSettings(dir);
    assert.equal(again.get("workspace"), "C:\\notes");
    assert.equal(again.get("autoSave"), true);
    assert.ok(!fs.existsSync(path.join(dir, "settings.json.tmp")));
  });
});

test("파일이 잘렸으면 깨진 것은 .bad로 비키고 직전 백업에서 되살린다", () => {
  withDir((dir) => {
    const settings = createSettings(dir);
    settings.setWorkspace("C:\\notes");
    settings.set("aiFolders", ["C:\\ai"]);
    const text = fs.readFileSync(path.join(dir, "settings.json"), "utf8");
    fs.writeFileSync(path.join(dir, "settings.json"), text.slice(0, text.length - 20));
    const again = createSettings(dir);
    assert.equal(again.get("workspace"), "C:\\notes");
    assert.ok(fs.existsSync(path.join(dir, "settings.json.bad")));
    // 다음 저장이 깨진 파일을 덮어쓰지 않는다
    again.set("autoSave", true);
    assert.ok(fs.readFileSync(path.join(dir, "settings.json.bad"), "utf8").length < text.length);
    assert.equal(createSettings(dir).get("autoSave"), true);
  });
});

test("백업도 없이 깨졌으면 기본값으로 시작하되 깨진 파일은 남긴다", () => {
  withDir((dir) => {
    fs.writeFileSync(path.join(dir, "settings.json"), "{ 깨짐");
    const settings = createSettings(dir);
    assert.equal(settings.get("workspace"), null);
    assert.deepEqual(settings.get("aiFolders"), []);
    assert.equal(fs.readFileSync(path.join(dir, "settings.json.bad"), "utf8"), "{ 깨짐");
  });
});

test("값 모양이 틀린 키만 기본값으로 돌리고 addRecent가 예외를 내지 않는다", () => {
  withDir((dir) => {
    fs.writeFileSync(
      path.join(dir, "settings.json"),
      JSON.stringify({ recentFiles: "abc", aiFolders: ["C:\\ai", 3], documentPages: [], sidebarWidth: "넓게", workspace: "C:\\keep", autoSave: true }),
    );
    const settings = createSettings(dir);
    assert.deepEqual(settings.get("recentFiles"), []);
    assert.deepEqual(settings.get("aiFolders"), ["C:\\ai"]);
    assert.deepEqual(settings.get("documentPages"), {});
    assert.equal(settings.get("sidebarWidth"), 260);
    assert.equal(settings.get("workspace"), "C:\\keep");
    assert.equal(settings.get("autoSave"), true);
    assert.doesNotThrow(() => settings.addRecent("C:\\a.md"));
    assert.deepEqual(settings.get("recentFiles"), ["C:\\a.md"]);
    assert.doesNotThrow(() => settings.setDocumentPage("C:\\a.md", { size: "A4" }));
  });
});
