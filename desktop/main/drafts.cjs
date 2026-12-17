// 작성 중인 글 자동 보관본을 사용자 데이터 폴더의 drafts/에 바로 쓴다.
// 편집기의 localDrafts.js가 쓰는 저장소(getItem·setItem·removeItem)를 데스크톱에서는 이 파일들로 둔다.
// localStorage는 앱이 강제로 꺼지면 마지막 몇 초가 디스크에 남지 않아서 쓰지 않는다.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

// 편집기가 14일 지난 보관본을 버리므로, 그보다 오래 손대지 않은 파일은 지운다
const MAX_AGE_MS = 15 * 24 * 60 * 60 * 1000;

const createDraftStore = (dir) => {
  const fileOf = (key) => path.join(dir, `${crypto.createHash("sha1").update(key).digest("hex")}.json`);

  const loadAll = () => {
    const items = {};
    let names = [];
    try {
      names = fs.readdirSync(dir).filter((name) => name.endsWith(".json"));
    } catch {
      return items;
    }
    for (const name of names) {
      const file = path.join(dir, name);
      try {
        if (Date.now() - fs.statSync(file).mtimeMs > MAX_AGE_MS) {
          fs.rmSync(file, { force: true });
          continue;
        }
        const { key, value } = JSON.parse(fs.readFileSync(file, "utf8"));
        if (typeof key === "string" && typeof value === "string") items[key] = value;
      } catch {
        // 깨진 파일은 건너뛴다
      }
    }
    return items;
  };

  const set = (key, value) => {
    const file = fileOf(key);
    const temp = `${file}.${process.pid}.tmp`;
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(temp, JSON.stringify({ key, value }));
      fs.renameSync(temp, file);
    } catch (error) {
      fs.rmSync(temp, { force: true });
      console.error("[wenote] 자동 보관본을 쓰지 못했어요.", error);
    }
  };

  const remove = (key) => fs.rmSync(fileOf(key), { force: true });

  return { loadAll, set, remove };
};

module.exports = { createDraftStore };
