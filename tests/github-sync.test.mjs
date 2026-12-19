// GitHub 저장소 주고받기(desktop/main/githubSync.cjs): 어느 쪽이 바뀌었는지 가리기, 양쪽 사본, 숨은 파일, 지우기 확인
import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  blobSha,
  copyName,
  createGitHubClient,
  createGitHubStore,
  parseRepo,
  planMerge,
  planPush,
  skipReason,
  syncFolder,
} = require("../desktop/main/githubSync.cjs");

const created = [];
test.after(() => created.forEach((dir) => fs.rmSync(dir, { recursive: true, force: true })));
const tempDir = (prefix = "wenote-github-") => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  created.push(dir);
  return dir;
};
const makeFolder = (files) => {
  const root = tempDir();
  writeFiles(root, files);
  return root;
};
const writeFiles = (root, files) => {
  for (const [file, text] of Object.entries(files)) {
    const full = path.join(root, ...file.split("/"));
    if (text === null) {
      fs.rmSync(full, { force: true });
      continue;
    }
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, text);
  }
};
const readFolder = (root, prefix = "") => {
  const out = {};
  for (const entry of fs.readdirSync(path.join(root, prefix), { withFileTypes: true })) {
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(out, readFolder(root, rel));
    else out[rel] = fs.readFileSync(path.join(root, rel), "utf8");
  }
  return out;
};

/** 메모리 안의 GitHub 저장소 (createGitHubClient와 같은 모양) */
const fakeGitHub = (initial = null) => {
  const blobs = new Map();
  const trees = new Map();
  const commits = new Map();
  const messages = [];
  let head = null;
  let counter = 0;
  const putBlob = (buffer) => {
    const sha = blobSha(buffer);
    blobs.set(sha, Buffer.from(buffer));
    return sha;
  };
  const makeCommit = (files) => {
    counter += 1;
    const tree = `tree${counter}`;
    trees.set(tree, files);
    const commit = `commit${counter}`;
    commits.set(commit, tree);
    return commit;
  };
  const currentFiles = () => (head ? { ...trees.get(commits.get(head)) } : {});
  const entryOf = (text) => {
    const buffer = Buffer.from(text);
    return { sha: putBlob(buffer), mode: "100644", size: buffer.length };
  };
  if (initial) head = makeCommit(Object.fromEntries(Object.entries(initial).map(([key, text]) => [key, entryOf(text)])));

  const client = {
    head: async () => (head ? { commit: head, tree: commits.get(head) } : null),
    tree: async (sha) => ({ ...trees.get(sha) }),
    blob: async (sha) => Buffer.from(blobs.get(sha)),
    createBlob: async (buffer) => {
      if (!head) throw Object.assign(new Error("empty"), { code: "empty" });
      return putBlob(buffer);
    },
    createTree: async (baseTree, entries) => {
      const files = { ...trees.get(baseTree) };
      for (const entry of entries) {
        if (entry.sha === null) delete files[entry.path];
        else files[entry.path] = { sha: entry.sha, mode: entry.mode, size: blobs.get(entry.sha).length };
      }
      counter += 1;
      const tree = `tree${counter}`;
      trees.set(tree, files);
      return tree;
    },
    createCommit: async (message, tree, parents) => {
      messages.push(message);
      counter += 1;
      const commit = `commit${counter}`;
      commits.set(commit, tree);
      commits.set(`${commit}:parent`, parents[0]);
      return commit;
    },
    updateRef: async (_branch, sha) => {
      if (commits.get(`${sha}:parent`) !== head) throw Object.assign(new Error("behind"), { code: "behind" });
      head = sha;
    },
    putFile: async (key, buffer, message) => {
      messages.push(message);
      const files = currentFiles();
      files[key] = { sha: putBlob(buffer), mode: "100644", size: buffer.length };
      head = makeCommit(files);
    },
  };
  return {
    client,
    messages,
    /** 다른 사람이 GitHub에서 고친 것처럼 (null이면 지움) */
    edit: (changes) => {
      const files = currentFiles();
      for (const [key, text] of Object.entries(changes)) {
        if (text === null) delete files[key];
        else files[key] = entryOf(text);
      }
      head = makeCommit(files);
    },
    files: () => Object.fromEntries(Object.entries(currentFiles()).map(([key, item]) => [key, blobs.get(item.sha).toString("utf8")])),
  };
};

/** 연결 하나로 계속 주고받는다 (base를 기억해 둔다) */
const linked = (folder, github, options = {}) => {
  const link = { folder, branch: "main", base: null };
  const run = (direction, extra = {}) =>
    syncFolder({
      link,
      client: github.client,
      direction,
      saveBase: (base) => {
        link.base = base;
      },
      ...options,
      ...extra,
    });
  return { link, upload: (extra) => run("upload", extra), download: (extra) => run("download", extra) };
};

test("저장소 이름: owner/repo, 주소, git@ 주소를 알아듣고 이상한 값은 받지 않는다", () => {
  assert.deepEqual(parseRepo("weniv/notes"), { owner: "weniv", repo: "notes" });
  assert.deepEqual(parseRepo(" https://github.com/weniv/notes.git "), { owner: "weniv", repo: "notes" });
  assert.deepEqual(parseRepo("https://github.com/weniv/my.notes/"), { owner: "weniv", repo: "my.notes" });
  assert.deepEqual(parseRepo("git@github.com:weniv/notes.git"), { owner: "weniv", repo: "notes" });
  assert.equal(parseRepo("notes"), null);
  assert.equal(parseRepo("https://gitlab.com/weniv/notes"), null);
  assert.equal(parseRepo("we niv/notes"), null);
});

test("blob SHA는 git과 같다", () => {
  // git hash-object로 확인한 값
  assert.equal(blobSha(Buffer.from("hello\n")), "ce013625030ba8dba906f756967f9e9ca394464a");
  assert.equal(blobSha(Buffer.alloc(0)), "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391");
});

test("숨은 파일과 Windows·Mac에서 쓸 수 없는 이름은 주고받지 않는다", () => {
  assert.equal(skipReason("노트/회의록.md"), null);
  assert.equal(skipReason("images/그림.png"), null);
  assert.equal(skipReason(".gitignore"), "hidden");
  assert.equal(skipReason(".github/workflows/a.yml"), "hidden");
  assert.equal(skipReason("node_modules/a/index.js"), "hidden");
  assert.equal(skipReason("a:b.md"), "name");
  assert.equal(skipReason("CON.md"), "name");
  assert.equal(skipReason("끝에 점."), "name");
});

test("사본 이름은 확장자 앞에 붙이고, 이미 있으면 번호를 붙인다", () => {
  assert.equal(copyName("회의록.md", () => false), "회의록 (GitHub 사본).md");
  assert.equal(copyName("노트/README", () => false), "노트/README (GitHub 사본)");
  const taken = new Set(["a (GitHub 사본).md"]);
  assert.equal(copyName("a.md", (name) => taken.has(name)), "a (GitHub 사본 2).md");
});

test("planMerge: 바뀐 쪽을 가려 받고, 양쪽이 다르게 고친 것만 사본으로 둔다", () => {
  const plan = planMerge({
    base: { same: "1", localEdit: "1", remoteEdit: "1", both: "1", remoteDel: "1", localDel: "1", localDelRemoteEdit: "1", remoteDelLocalEdit: "1", sameEdit: "1" },
    local: { same: "1", localEdit: "2", remoteEdit: "1", both: "2", remoteDel: "1", localDelRemoteEdit: undefined, remoteDelLocalEdit: "2", sameEdit: "5", newLocal: "9", newBoth: "a" },
    remote: { same: "1", localEdit: "1", remoteEdit: "3", both: "3", localDel: "1", localDelRemoteEdit: "3", sameEdit: "5", newRemote: "7", newBoth: "b" },
  });
  assert.deepEqual(plan.fetch, ["localDelRemoteEdit", "newRemote", "remoteEdit"]);
  assert.deepEqual(plan.trash, ["remoteDel"]);
  assert.deepEqual(plan.copies, ["both", "newBoth"]);
  assert.deepEqual(plan.restored, ["localDelRemoteEdit"]);
  assert.deepEqual(plan.kept, ["remoteDelLocalEdit"]);
  assert.deepEqual(plan.nextBase, {
    same: "1",
    localEdit: "1",
    remoteEdit: "3",
    both: "3",
    localDel: "1",
    localDelRemoteEdit: "3",
    sameEdit: "5",
    newRemote: "7",
    newBoth: "b",
  });
  assert.deepEqual(planPush({ local: { a: "1", b: "2" }, remote: { a: "1", b: "3", c: "4" } }), { put: ["b"], remove: ["c"] });
});

test("빈 저장소에 처음 올리면 폴더의 문서와 그림이 모두 올라간다", async () => {
  const folder = makeFolder({ "회의록.md": "# 회의록\n", "images/a.png": "PNG", "하위/메모.md": "메모" });
  const github = fakeGitHub();
  const sync = linked(folder, github);
  const result = await sync.upload();
  assert.deepEqual(github.files(), { "회의록.md": "# 회의록\n", "images/a.png": "PNG", "하위/메모.md": "메모" });
  assert.deepEqual(result.uploaded.sort(), ["images/a.png", "하위/메모.md", "회의록.md"].sort());
  assert.ok(sync.link.base.commit);
  // 바뀐 게 없으면 다시 올려도 커밋을 만들지 않는다
  const before = github.messages.length;
  const again = await sync.upload();
  assert.equal(github.messages.length, before);
  assert.deepEqual(again.uploaded, []);
});

test("GitHub에서만 고친 문서는 받아 쓰고, 내 쪽만 고친 문서는 올린다", async () => {
  const github = fakeGitHub({ "a.md": "A1", "b.md": "B1" });
  const folder = makeFolder({});
  const sync = linked(folder, github);
  await sync.download();
  assert.deepEqual(readFolder(folder), { "a.md": "A1", "b.md": "B1" });

  github.edit({ "a.md": "A2", "c.md": "C1" });
  writeFiles(folder, { "b.md": "B2" });
  const down = await sync.download();
  assert.deepEqual(down.downloaded.sort(), ["a.md", "c.md"]);
  assert.deepEqual(readFolder(folder), { "a.md": "A2", "b.md": "B2", "c.md": "C1" });
  // 받기만 했으니 내 쪽 고침은 아직 GitHub에 없다
  assert.equal(github.files()["b.md"], "B1");

  const up = await sync.upload();
  assert.deepEqual(up.uploaded, ["b.md"]);
  assert.deepEqual(github.files(), { "a.md": "A2", "b.md": "B2", "c.md": "C1" });
  assert.match(github.messages.at(-1), /^wenote에서 올림: b\.md$/);
});

test("양쪽이 모두 고치면 내 문서는 그대로 두고 GitHub 쪽을 사본으로 남긴 뒤, 올리면 둘 다 올라간다", async () => {
  const github = fakeGitHub({ "회의록.md": "처음" });
  const folder = makeFolder({});
  const sync = linked(folder, github);
  await sync.download();

  github.edit({ "회의록.md": "GitHub에서 고침" });
  writeFiles(folder, { "회의록.md": "내가 고침" });
  const result = await sync.upload();
  assert.deepEqual(result.copies, [{ path: "회의록.md", copy: "회의록 (GitHub 사본).md" }]);
  assert.deepEqual(readFolder(folder), { "회의록.md": "내가 고침", "회의록 (GitHub 사본).md": "GitHub에서 고침" });
  assert.deepEqual(github.files(), { "회의록.md": "내가 고침", "회의록 (GitHub 사본).md": "GitHub에서 고침" });
});

test("양쪽 사본을 남긴 뒤 다시 받아도 사본을 또 만들지 않는다", async () => {
  const github = fakeGitHub({ "a.md": "0" });
  const folder = makeFolder({});
  const sync = linked(folder, github);
  await sync.download();
  github.edit({ "a.md": "remote" });
  writeFiles(folder, { "a.md": "local" });
  await sync.download();
  const again = await sync.download();
  assert.deepEqual(again.copies, []);
  assert.deepEqual(readFolder(folder), { "a.md": "local", "a (GitHub 사본).md": "remote" });
});

test("처음 연결할 때 같은 이름의 다른 문서가 양쪽에 있으면 사본으로 남긴다", async () => {
  const github = fakeGitHub({ "README.md": "저장소 설명", "a.md": "같음" });
  const folder = makeFolder({ "README.md": "내 설명", "a.md": "같음", "b.md": "내 것" });
  const sync = linked(folder, github);
  const result = await sync.upload();
  assert.deepEqual(result.copies, [{ path: "README.md", copy: "README (GitHub 사본).md" }]);
  assert.deepEqual(github.files(), { "README.md": "내 설명", "README (GitHub 사본).md": "저장소 설명", "a.md": "같음", "b.md": "내 것" });
});

test("한쪽에서 지운 파일은 다른 쪽에서도 지운다 (내 쪽은 trash로)", async () => {
  const github = fakeGitHub({ "a.md": "A", "b.md": "B", "c.md": "C", "d.md": "D" });
  const folder = makeFolder({});
  const trashed = [];
  const sync = linked(folder, github, {
    trash: async (abs) => {
      trashed.push(path.basename(abs));
      fs.rmSync(abs);
    },
  });
  await sync.download();
  github.edit({ "a.md": null });
  writeFiles(folder, { "b.md": null });
  const result = await sync.upload();
  assert.deepEqual(trashed, ["a.md"]);
  assert.deepEqual(result.removedLocal, ["a.md"]);
  assert.deepEqual(result.removedRemote, ["b.md"]);
  assert.deepEqual(github.files(), { "c.md": "C", "d.md": "D" });
  assert.deepEqual(readFolder(folder), { "c.md": "C", "d.md": "D" });
});

test("내가 지운 파일을 GitHub에서 고쳤으면 되살리고, GitHub에서 지운 파일을 내가 고쳤으면 남긴다", async () => {
  const github = fakeGitHub({ "a.md": "A", "b.md": "B" });
  const folder = makeFolder({});
  const sync = linked(folder, github);
  await sync.download();
  writeFiles(folder, { "a.md": null, "b.md": "B 고침" });
  github.edit({ "a.md": "A 고침", "b.md": null });
  const result = await sync.upload();
  assert.deepEqual(result.restored, ["a.md"]);
  assert.deepEqual(result.kept, ["b.md"]);
  assert.deepEqual(readFolder(folder), { "a.md": "A 고침", "b.md": "B 고침" });
  assert.deepEqual(github.files(), { "a.md": "A 고침", "b.md": "B 고침" });
});

test("숨은 파일은 올리지도 지우지도 않는다 (.gitignore, .github, 저장 중 임시 파일)", async () => {
  const github = fakeGitHub({ ".gitignore": "node_modules\n", ".github/x.yml": "y", "a.md": "A" });
  const folder = makeFolder({ ".a.md.wenote-1-x.tmp": "임시", "node_modules/p/index.js": "x" });
  const sync = linked(folder, github);
  await sync.upload();
  assert.deepEqual(readFolder(folder), { ".a.md.wenote-1-x.tmp": "임시", "a.md": "A", "node_modules/p/index.js": "x" });
  writeFiles(folder, { "b.md": "B" });
  await sync.upload();
  assert.deepEqual(github.files(), { ".gitignore": "node_modules\n", ".github/x.yml": "y", "a.md": "A", "b.md": "B" });
});

test("한 번에 많이 지우게 되면 먼저 묻고, 그만두면 아무것도 바꾸지 않는다", async () => {
  const github = fakeGitHub({ "a.md": "A", "b.md": "B", "c.md": "C", "d.md": "D" });
  const folder = makeFolder({});
  const sync = linked(folder, github);
  await sync.download();
  // 폴더를 비웠다 (동기화 폴더가 비어 보이는 경우 등)
  writeFiles(folder, { "a.md": null, "b.md": null, "c.md": null });
  const asked = [];
  await assert.rejects(
    sync.upload({
      confirmDelete: async (ask) => {
        asked.push(ask);
        return false;
      },
    }),
    (error) => error.code === "cancelled"
  );
  assert.equal(asked[0].side, "remote");
  assert.deepEqual(asked[0].paths, ["a.md", "b.md", "c.md"]);
  assert.equal(Object.keys(github.files()).length, 4);
});

test("store: 겹치는 폴더는 막고, 문서가 든 연결을 찾고, 연결을 모두 풀면 토큰도 지운다", () => {
  const dir = tempDir("wenote-github-store-");
  const cipher = { available: () => true, encrypt: (text) => Buffer.from(`x${text}`), decrypt: (data) => data.toString().slice(1) };
  const store = createGitHubStore(dir, cipher, "linux");
  const notes = path.join(dir, "notes");
  store.setToken("ghp_secret");
  assert.equal(store.token(), "ghp_secret");
  assert.ok(!fs.readFileSync(path.join(dir, "github-token"), "utf8").startsWith("ghp_"));
  store.setLink({ folder: notes, owner: "weniv", repo: "notes", branch: "main" });
  assert.throws(() => store.setLink({ folder: path.join(notes, "하위"), owner: "a", repo: "b", branch: "main" }), /겹쳐요/);
  assert.equal(store.linkFor(path.join(notes, "하위", "a.md")).repo, "notes");
  assert.equal(store.linkFor(path.join(dir, "다른.md")), null);

  store.setBase(notes, { commit: "c1", files: { "a.md": "1" } });
  // 같은 저장소면 base를 지키고, 저장소를 바꾸면 버린다
  store.setLink({ folder: notes, owner: "weniv", repo: "notes", branch: "main" });
  assert.equal(createGitHubStore(dir, cipher, "linux").linkFor(notes).base.commit, "c1");
  store.setLink({ folder: notes, owner: "weniv", repo: "other", branch: "main" });
  assert.equal(store.linkFor(notes).base, null);

  store.removeLink(notes);
  assert.equal(store.links().length, 0);
  assert.equal(store.hasToken(), false);
});

test("client: 토큰 오류·연결 실패를 알아듣는 말로 바꾸고, 빈 저장소는 null", async () => {
  const respond = (status, body, headers = {}) => async () => ({
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
    headers: { get: (name) => headers[name] ?? null },
  });
  const make = (fetch) => createGitHubClient({ token: "t", owner: "weniv", repo: "notes", fetch });
  await assert.rejects(make(respond(401, { message: "Bad credentials" })).repoInfo(), /토큰이 맞지 않거나/);
  await assert.rejects(make(respond(403, { message: "API rate limit exceeded" }, { "x-ratelimit-remaining": "0" })).repoInfo(), /한도/);
  await assert.rejects(make(respond(403, { message: "Resource not accessible" })).repoInfo(), /Contents 읽기·쓰기/);
  await assert.rejects(make(async () => { throw new Error("offline"); }).repoInfo(), /인터넷 연결/);
  assert.equal(await make(respond(409, { message: "Git Repository is empty." })).head("main"), null);
  await assert.rejects(make(respond(404, { message: "Not Found" })).head("dev"), /'dev' 가지/);

  const calls = [];
  const client = make(async (url, init) => {
    calls.push({ url, init });
    return { ok: true, status: 200, text: async () => JSON.stringify({ default_branch: "main", permissions: { push: true } }), headers: { get: () => null } };
  });
  assert.deepEqual(await client.repoInfo(), { defaultBranch: "main", canPush: true });
  assert.equal(calls[0].url, "https://api.github.com/repos/weniv/notes");
  assert.equal(calls[0].init.headers.Authorization, "Bearer t");
});

test("R7: 이름이 아주 긴 파일(200자)도 받을 수 있다 (임시 파일 이름이 원본 이름에 길어지지 않는다)", async () => {
  const name = `${"a".repeat(200)}.md`;
  const github = fakeGitHub({ [name]: "긴 이름", "b.md": "B" });
  const folder = makeFolder({});
  await linked(folder, github).download();
  assert.deepEqual(readFolder(folder), { [name]: "긴 이름", "b.md": "B" });
});
