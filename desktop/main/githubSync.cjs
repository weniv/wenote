// GitHub 저장소와 폴더 주고받기 (파일 → GitHub 저장소 → 올리기·내려받기).
// 로그인 대신 사용자가 GitHub에서 만든 접근 토큰을 받아 REST API를 부른다 (컴퓨터에 git이 없어도 된다).
// 마지막으로 주고받은 때 파일마다 git blob SHA를 기억해 두고(base), 내 쪽과 GitHub 쪽 중 어디가 바뀌었는지 가린다.
// 양쪽이 모두 고친 파일은 내 파일을 그대로 두고, GitHub 쪽 내용을 "이름 (GitHub 사본).확장자"로 옆에 남긴다.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");

// 주고받을 수 있는 파일 수와 파일 하나의 크기 (GitHub는 50MB가 넘는 파일에 경고하고 100MB부터 막는다)
const MAX_FILES = 3000;
const MAX_FILE_BYTES = 50 * 1024 * 1024;
const MAX_DEPTH = 12;
// 노트가 아닌 큰 폴더
const SKIP_DIRS = new Set(["node_modules", "__pycache__"]);
// 한 번에 이만큼 지우게 되면 먼저 묻는다 (폴더를 잘못 골랐거나 동기화 폴더가 비어 보일 때)
const DELETE_CONFIRM_MIN = 3;
// 동시에 부르는 GitHub 요청 수
const CONCURRENCY = 4;
const COPY_LABEL = "GitHub 사본";

class SyncError extends Error {
  constructor(message, { status = 0, code = "" } = {}) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/**
 * "owner/repo", "https://github.com/owner/repo(.git)", "git@github.com:owner/repo.git"을 { owner, repo }로. 아니면 null.
 */
const parseRepo = (input) => {
  const text = String(input || "").trim();
  const match =
    text.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s#?]+?)(?:\.git)?\/?(?:[#?].*)?$/i) ||
    text.match(/^git@github\.com:([^/\s]+)\/([^/\s]+?)(?:\.git)?$/i) ||
    text.match(/^([^/\s:]+)\/([^/\s:]+?)(?:\.git)?$/);
  if (!match) return null;
  const [, owner, repo] = match;
  if (!/^[A-Za-z0-9-]+$/.test(owner) || !/^[A-Za-z0-9._-]+$/.test(repo)) return null;
  return { owner, repo };
};

/** git이 파일 내용에 매기는 이름 (같은 내용이면 같은 값) */
const blobSha = (buffer) => crypto.createHash("sha1").update(`blob ${buffer.length}\0`).update(buffer).digest("hex");

const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;
const BAD_CHARS = /[<>:"|?*\\\u0000-\u001f]/;
/**
 * 저장소 안 경로(/로 나눔)를 주고받을지. 주고받으면 null, 아니면 까닭.
 * 숨은 파일·폴더(.git, .gitignore, .github …)는 양쪽 모두 건드리지 않는다.
 * Windows·Mac에서 쓸 수 없는 이름도 건너뛴다 (노트 폴더를 두 운영체제에서 함께 써도 되게 늘 같은 규칙).
 */
const skipReason = (rel) => {
  const parts = rel.split("/");
  if (parts.some((part) => !part || part.startsWith("."))) return "hidden";
  if (parts.slice(0, -1).some((part) => SKIP_DIRS.has(part))) return "hidden";
  if (parts.some((part) => BAD_CHARS.test(part) || /[. ]$/.test(part) || RESERVED.test(part))) return "name";
  return null;
};

const caseInsensitive = (platform) => platform === "win32" || platform === "darwin";
const foldKey = (key, platform) => (caseInsensitive(platform) ? key.toLowerCase() : key);

/** 폴더 안에 있는지 (자신 포함) */
const isInside = (parent, child, platform = process.platform) => {
  const relative = path.relative(foldKey(path.resolve(parent), platform), foldKey(path.resolve(child), platform));
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
};

/**
 * 폴더의 파일들. 키는 저장소 경로(/로 나눔, NFC). 숨은 파일·바로가기·큰 폴더는 뺀다.
 * @returns {Promise<{ files: Map<string, { abs: string, sha: string }>, skipped: { path: string, reason: string }[] }>}
 */
const scanFolder = async (root) => {
  const files = new Map();
  const skipped = [];
  let count = 0;
  const walk = async (dir, prefix, depth) => {
    let dirents;
    try {
      dirents = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (depth === 0) throw new SyncError(error.code === "ENOENT" ? "연결한 폴더를 찾지 못했어요." : "연결한 폴더를 읽지 못했어요.");
      skipped.push({ path: prefix.replace(/\/$/, ""), reason: "read" });
      return;
    }
    for (const entry of dirents) {
      if (entry.isSymbolicLink()) continue;
      const rel = `${prefix}${entry.name.normalize("NFC")}`;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith(".") || SKIP_DIRS.has(entry.name)) continue;
        if (depth >= MAX_DEPTH) {
          skipped.push({ path: rel, reason: "deep" });
          continue;
        }
        await walk(abs, `${rel}/`, depth + 1);
      } else if (entry.isFile()) {
        const reason = skipReason(rel);
        if (reason === "hidden") continue;
        count += 1;
        if (count > MAX_FILES) {
          throw new SyncError(`파일이 ${MAX_FILES}개가 넘어요. 노트만 담은 폴더를 연결해 주세요.`, { code: "too-many" });
        }
        if (reason) {
          skipped.push({ path: rel, reason });
          continue;
        }
        const stat = await fs.promises.stat(abs);
        if (stat.size > MAX_FILE_BYTES) {
          skipped.push({ path: rel, reason: "large" });
          continue;
        }
        files.set(rel, { abs, sha: blobSha(await fs.promises.readFile(abs)) });
      }
    }
  };
  await walk(root, "", 0);
  return { files, skipped };
};

/**
 * 내려받을 때 할 일. base·local·remote는 경로 → SHA.
 * - GitHub 쪽만 바뀜: 받아 쓴다(fetch) 또는 휴지통으로(trash)
 * - 내 쪽만 바뀜: 그대로 둔다 (올리기에서 보낸다)
 * - 양쪽이 다르게 바뀜: 내 파일은 그대로, GitHub 내용은 사본으로(copies). 내가 지운 파일을 GitHub에서 고쳤으면 되살린다(restored).
 *   GitHub에서 지운 파일을 내가 고쳤으면 내 파일을 남긴다(kept).
 * nextBase: 할 일을 마친 뒤 기억할 base. 사본은 새 파일이라 base에 없다.
 */
const planMerge = ({ base = {}, local = {}, remote = {} }) => {
  const plan = { fetch: [], trash: [], copies: [], restored: [], kept: [], nextBase: {} };
  const keys = [...new Set([...Object.keys(base), ...Object.keys(local), ...Object.keys(remote)])].sort();
  for (const key of keys) {
    const b = base[key];
    const l = local[key];
    const r = remote[key];
    let next = b;
    if (l === r) next = r;
    else if (r === b) next = b;
    else if (l === b) {
      plan[r === undefined ? "trash" : "fetch"].push(key);
      next = r;
    } else if (r === undefined) {
      plan.kept.push(key);
      next = undefined;
    } else if (l === undefined) {
      plan.fetch.push(key);
      plan.restored.push(key);
      next = r;
    } else {
      plan.copies.push(key);
      next = r;
    }
    if (next !== undefined) plan.nextBase[key] = next;
  }
  return plan;
};

/** 내려받기를 마친 뒤 올릴 것: GitHub와 다른 내 파일(put), 내가 지운 파일(remove) */
const planPush = ({ local = {}, remote = {} }) => {
  const put = Object.keys(local).filter((key) => local[key] !== remote[key]).sort();
  const remove = Object.keys(remote).filter((key) => local[key] === undefined).sort();
  return { put, remove };
};

/** n번째 사본 이름: "회의록 (GitHub 사본).md", "회의록 (GitHub 사본 2).md" … */
const copyCandidate = (key, n) => {
  const slash = key.lastIndexOf("/");
  const dir = key.slice(0, slash + 1);
  const file = key.slice(slash + 1);
  const dot = file.lastIndexOf(".");
  const stem = dot > 0 ? file.slice(0, dot) : file;
  const ext = dot > 0 ? file.slice(dot) : "";
  return `${dir}${stem} (${COPY_LABEL}${n > 1 ? ` ${n}` : ""})${ext}`;
};

/** 쓰지 않은 첫 사본 이름 */
const copyName = (key, taken) => {
  for (let n = 1; ; n += 1) {
    const candidate = copyCandidate(key, n);
    if (!taken(candidate)) return candidate;
  }
};

const runPool = async (items, worker, limit = CONCURRENCY) => {
  const results = new Array(items.length);
  let next = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      results[index] = await worker(items[index], index);
    }
  });
  await Promise.all(lanes);
  return results;
};

// ── GitHub REST API ─────────────────────────────────────────────────

const API = "https://api.github.com";
const encodePath = (value) => value.split("/").map(encodeURIComponent).join("/");

const httpError = (status, data, headers) => {
  const message = data?.message || "";
  if (status === 401) return new SyncError("토큰이 맞지 않거나 만료됐어요. GitHub에서 토큰을 새로 만들어 넣어 주세요.", { status });
  if ((status === 403 || status === 429) && (headers?.get?.("x-ratelimit-remaining") === "0" || /rate limit/i.test(message))) {
    return new SyncError("GitHub 요청 한도를 넘었어요. 잠시 뒤에 다시 해 주세요.", { status, code: "rate" });
  }
  if (status === 403) {
    return new SyncError("이 토큰으로는 저장소에 쓸 수 없어요. 토큰에 이 저장소의 Contents 읽기·쓰기 권한을 주세요.", { status, code: "forbidden" });
  }
  if (status === 404) return new SyncError("저장소를 찾지 못했어요. 저장소 이름과, 토큰이 이 저장소를 볼 수 있는지 확인해 주세요.", { status, code: "not-found" });
  if (status === 409) return new SyncError("저장소가 비어 있어요.", { status, code: "empty" });
  if (status === 422) return new SyncError(message || "GitHub가 요청을 받지 않았어요.", { status, code: "unprocessable" });
  return new SyncError(`GitHub에서 오류가 났어요 (${status}${message ? `: ${message}` : ""}).`, { status });
};

/**
 * 저장소 하나를 다루는 GitHub 요청들.
 * @param {{ token: string, owner: string, repo: string, fetch: typeof fetch }} options
 */
const createGitHubClient = ({ token, owner, repo, fetch }) => {
  const call = async (method, route, body) => {
    let response;
    try {
      response = await fetch(`${API}/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}${route}`, {
        method,
        headers: {
          Accept: "application/vnd.github+json",
          Authorization: `Bearer ${token}`,
          "X-GitHub-Api-Version": "2022-11-28",
          "User-Agent": "wenote",
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      throw new SyncError("GitHub에 연결하지 못했어요. 인터넷 연결을 확인해 주세요.", { code: "network" });
    }
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      // 본문이 JSON이 아니면 상태 코드로만 알린다
    }
    if (!response.ok) throw httpError(response.status, data, response.headers);
    return data;
  };

  return {
    /** { defaultBranch, canPush } */
    repoInfo: async () => {
      const data = await call("GET", "");
      return { defaultBranch: data.default_branch || "main", canPush: data.permissions ? !!data.permissions.push : true };
    },
    /** 가지 끝 커밋과 그 트리. 저장소가 비어 있으면 null */
    head: async (branch) => {
      let ref;
      try {
        ref = await call("GET", `/git/ref/heads/${encodePath(branch)}`);
      } catch (error) {
        if (error.code === "empty") return null;
        if (error.code === "not-found") throw new SyncError(`저장소에서 '${branch}' 가지를 찾지 못했어요.`, { status: 404, code: "no-branch" });
        throw error;
      }
      if (!ref?.object?.sha) throw new SyncError(`저장소에서 '${branch}' 가지를 찾지 못했어요.`, { code: "no-branch" });
      const commit = await call("GET", `/git/commits/${ref.object.sha}`);
      return { commit: ref.object.sha, tree: commit.tree.sha };
    },
    /** 트리의 파일들: 경로 → { sha, mode, size } (일반 파일만) */
    tree: async (sha) => {
      const data = await call("GET", `/git/trees/${sha}?recursive=1`);
      if (data.truncated) throw new SyncError("저장소가 너무 커서 한 번에 읽지 못했어요. 노트만 담은 저장소를 연결해 주세요.");
      const files = {};
      for (const item of data.tree || []) {
        if (item.type === "blob" && (item.mode === "100644" || item.mode === "100755")) files[item.path] = { sha: item.sha, mode: item.mode, size: item.size || 0 };
      }
      return files;
    },
    blob: async (sha) => {
      const data = await call("GET", `/git/blobs/${sha}`);
      return Buffer.from(data.content || "", data.encoding === "utf-8" ? "utf8" : "base64");
    },
    createBlob: async (buffer) => (await call("POST", "/git/blobs", { content: buffer.toString("base64"), encoding: "base64" })).sha,
    createTree: async (baseTree, entries) => (await call("POST", "/git/trees", { base_tree: baseTree, tree: entries })).sha,
    createCommit: async (message, tree, parents) => (await call("POST", "/git/commits", { message, tree, parents })).sha,
    /** 앞으로만 옮긴다. 그새 누가 올렸으면 code "behind" */
    updateRef: async (branch, sha) => {
      try {
        await call("PATCH", `/git/refs/heads/${encodePath(branch)}`, { sha, force: false });
      } catch (error) {
        if (error.code === "unprocessable") throw new SyncError("그새 GitHub에 새 내용이 올라왔어요. 한 번 더 올려 주세요.", { code: "behind" });
        throw error;
      }
    },
    /** 빈 저장소에 첫 파일을 넣는다 (빈 저장소에는 blob·트리를 만들 수 없다) */
    putFile: async (key, buffer, message, branch) => {
      await call("PUT", `/contents/${encodePath(key)}`, { message, content: buffer.toString("base64"), branch });
    },
  };
};

// ── 주고받기 ─────────────────────────────────────────────────────────

const writeAtomically = async (abs, buffer) => {
  await fs.promises.mkdir(path.dirname(abs), { recursive: true });
  const temp = path.join(path.dirname(abs), `.${path.basename(abs)}.wenote-${process.pid}-${crypto.randomUUID()}.tmp`);
  try {
    await fs.promises.writeFile(temp, buffer);
    await fs.promises.rename(temp, abs);
  } catch (error) {
    await fs.promises.rm(temp, { force: true }).catch(() => {});
    throw error;
  }
};

const toShaMap = (entries) => Object.fromEntries([...entries].map(([key, value]) => [key, value.sha]));
const withoutKeys = (map, keys) => Object.fromEntries(Object.entries(map).filter(([key]) => !keys.has(key)));

const commitMessage = (put, remove) => {
  const names = [...put, ...remove].map((key) => key.split("/").pop());
  if (!names.length) return "wenote에서 올림";
  return `wenote에서 올림: ${names[0]}${names.length > 1 ? ` 외 ${names.length - 1}개` : ""}`;
};

/**
 * 폴더와 저장소를 주고받는다. "download"는 받기만, "upload"는 먼저 받아 합친 뒤 올린다.
 * @param {object} options
 * @param {{ folder: string, branch: string, base?: { commit?: string, files?: Record<string,string> } }} options.link
 * @param {ReturnType<typeof createGitHubClient>} options.client
 * @param {"download"|"upload"} options.direction
 * @param {(abs: string) => Promise<void>} [options.trash] 지울 파일 (기본: 바로 지움. 앱은 휴지통으로)
 * @param {(ask: { side: "local"|"remote", paths: string[], total: number }) => Promise<boolean>} [options.confirmDelete]
 * @param {(base: object) => void} [options.saveBase] 내려받기를 마치면 한 번, 올리기를 마치면 한 번 부른다
 * @param {string} [options.platform]
 */
const syncFolder = async ({ link, client, direction, trash = (abs) => fs.promises.rm(abs, { force: true }), confirmDelete = async () => true, saveBase = () => {}, platform = process.platform }) => {
  const root = path.resolve(link.folder);
  const result = { direction, downloaded: [], removedLocal: [], copies: [], restored: [], kept: [], uploaded: [], removedRemote: [], skipped: [], commit: null };
  let base = { ...(link.base?.files || {}) };

  const readRemote = async () => {
    const head = await client.head(link.branch);
    const tree = head ? await client.tree(head.tree) : {};
    // 받을 수 없는 GitHub 파일(숨은 파일, 쓸 수 없는 이름, 너무 큼, 대소문자만 다른 이름)은 없는 것처럼 둔다
    const remote = {};
    const modes = {};
    const ignored = new Set();
    const skipped = [];
    const seen = new Set();
    for (const [key, item] of Object.entries(tree)) {
      const reason = skipReason(key);
      if (reason === "hidden") {
        ignored.add(key);
        continue;
      }
      const folded = foldKey(key, platform);
      if (reason || item.size > MAX_FILE_BYTES || seen.has(folded)) {
        ignored.add(key);
        skipped.push({ path: key, reason: reason || (seen.has(folded) ? "case" : "large"), side: "remote" });
        continue;
      }
      seen.add(folded);
      remote[key] = item.sha;
      modes[key] = item.mode;
    }
    return { head, remote, modes, ignored, skipped };
  };

  // 1. 받아 합치기
  let { head, remote, modes, ignored, skipped } = await readRemote();
  result.skipped.push(...skipped);
  const scan = await scanFolder(root);
  for (const item of scan.skipped) {
    ignored.add(item.path);
    result.skipped.push({ ...item, side: "local" });
  }
  const local = toShaMap(scan.files);
  // 건너뛴 파일의 base는 그대로 둔다 (다시 주고받을 수 있게 되면 이어서 쓴다)
  const ignoredBase = Object.fromEntries(Object.entries(base).filter(([key]) => ignored.has(key)));
  const plan = planMerge({ base: withoutKeys(base, ignored), local: withoutKeys(local, ignored), remote: withoutKeys(remote, ignored) });

  if (plan.trash.length >= DELETE_CONFIRM_MIN && plan.trash.length * 2 >= Object.keys(local).length) {
    if (!(await confirmDelete({ side: "local", paths: plan.trash, total: Object.keys(local).length }))) {
      throw new SyncError("내려받기를 그만뒀어요. 아무 파일도 바꾸지 않았어요.", { code: "cancelled" });
    }
  }

  const absOf = (key) => scan.files.get(key)?.abs || path.join(root, ...key.split("/"));
  const exists = (key) => fs.existsSync(path.join(root, ...key.split("/")));
  const after = { ...local };
  const nextBase = { ...plan.nextBase, ...ignoredBase };

  // GitHub 쪽 내용을 사본으로 둔다. 같은 내용의 사본이 이미 있으면(앞서 받다 멈췄거나 또 받음) 새로 만들지 않는다.
  const writeCopy = async (key) => {
    const sha = remote[key];
    const taken = (candidate) => exists(candidate) || after[candidate] !== undefined || remote[candidate] !== undefined;
    for (let n = 1; ; n += 1) {
      const candidate = copyCandidate(key, n);
      if (after[candidate] === sha) {
        result.copies.push({ path: key, copy: candidate });
        return;
      }
      if (!taken(candidate)) {
        after[candidate] = sha;
        await writeAtomically(path.join(root, ...candidate.split("/")), await client.blob(sha));
        result.copies.push({ path: key, copy: candidate });
        return;
      }
    }
  };

  await runPool(plan.fetch, async (key) => {
    // 대소문자·글자 조합만 다른 이름의 파일이 이미 있으면 덮지 않고 사본으로 둔다
    if (local[key] === undefined && exists(key)) {
      delete nextBase[key];
      await writeCopy(key);
      return;
    }
    await writeAtomically(absOf(key), await client.blob(remote[key]));
    after[key] = remote[key];
    result.downloaded.push(key);
  });
  for (const key of plan.trash) {
    try {
      await trash(absOf(key));
      delete after[key];
      result.removedLocal.push(key);
    } catch {
      // 지우지 못했으면 다음에 다시 지운다
      nextBase[key] = base[key];
    }
  }
  // 사본 이름이 서로 겹치지 않게 차례로 만든다
  for (const key of plan.copies) await writeCopy(key);
  result.restored = plan.restored;
  result.kept = plan.kept;
  base = nextBase;
  saveBase({ commit: head?.commit || null, files: base });

  if (direction !== "upload") return result;

  // 2. 올리기 (합친 뒤 GitHub와 다른 내 파일)
  const push = planPush({ local: withoutKeys(after, ignored), remote: withoutKeys(remote, ignored) });
  if (!push.put.length && !push.remove.length) return result;
  if (push.remove.length >= DELETE_CONFIRM_MIN && push.remove.length * 2 >= Object.keys(remote).length) {
    if (!(await confirmDelete({ side: "remote", paths: push.remove, total: Object.keys(remote).length }))) {
      throw new SyncError("올리기를 그만뒀어요. 받은 내용은 그대로 두었어요.", { code: "cancelled" });
    }
  }
  const message = commitMessage(push.put, push.remove);
  const read = (key) => fs.promises.readFile(absOf(key));

  if (!head) {
    // 빈 저장소: 첫 파일은 Contents API로 넣어 가지를 만든 뒤 나머지를 올린다
    const [first] = push.put;
    if (!first) return result;
    const buffer = await read(first);
    await client.putFile(first, buffer, message, link.branch);
    base[first] = blobSha(buffer);
    result.uploaded.push(first);
    ({ head, remote, modes, ignored } = await readRemote());
    for (const item of scan.skipped) ignored.add(item.path);
    const rest = planPush({ local: withoutKeys(after, ignored), remote: withoutKeys(remote, ignored) });
    push.put = rest.put;
    push.remove = rest.remove;
    if (!push.put.length && !push.remove.length) {
      saveBase({ commit: head?.commit || null, files: base });
      result.commit = head?.commit || null;
      return result;
    }
  }

  const uploaded = {};
  const entries = await runPool(push.put, async (key) => {
    const buffer = await read(key);
    const sha = await client.createBlob(buffer);
    uploaded[key] = sha;
    return { path: key, mode: modes[key] || "100644", type: "blob", sha };
  });
  for (const key of push.remove) entries.push({ path: key, mode: modes[key] || "100644", type: "blob", sha: null });
  const tree = await client.createTree(head.tree, entries);
  const commit = await client.createCommit(message, tree, [head.commit]);
  await client.updateRef(link.branch, commit);
  for (const [key, sha] of Object.entries(uploaded)) base[key] = sha;
  for (const key of push.remove) delete base[key];
  result.uploaded.push(...push.put);
  result.removedRemote = push.remove;
  result.commit = commit;
  saveBase({ commit, files: base });
  return result;
};

// ── 연결 정보와 토큰 ─────────────────────────────────────────────────

/**
 * 연결한 폴더들(github-sync.json)과 토큰(github-token, 운영체제 암호화).
 * 연결을 모두 풀면 토큰도 지운다 (로그아웃 같은 단계가 따로 없다).
 * @param {string} dir 사용자 데이터 폴더
 * @param {{ available: () => boolean, encrypt: (text: string) => Buffer, decrypt: (data: Buffer) => string }} cipher
 */
const createGitHubStore = (dir, cipher, platform = process.platform) => {
  const file = path.join(dir, "github-sync.json");
  const tokenFile = path.join(dir, "github-token");
  let data = { links: [] };
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (Array.isArray(parsed?.links)) data = { links: parsed.links.filter((link) => link && typeof link.folder === "string") };
  } catch {
    // 처음이거나 깨졌으면 빈 목록
  }
  const persist = () => {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(data, null, 2));
  };
  const same = (a, b) => foldKey(path.resolve(a), platform) === foldKey(path.resolve(b), platform);
  const find = (folder) => data.links.find((link) => same(link.folder, folder));

  return {
    hasToken: () => fs.existsSync(tokenFile),
    token: () => {
      try {
        return cipher.decrypt(fs.readFileSync(tokenFile));
      } catch {
        return "";
      }
    },
    setToken: (token) => {
      if (!cipher.available()) throw new SyncError("이 컴퓨터에서는 토큰을 안전하게 보관할 수 없어요.");
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(tokenFile, cipher.encrypt(token));
    },
    links: () => data.links.map(({ folder, owner, repo, branch }) => ({ folder, owner, repo, branch })),
    /** 이 파일·폴더가 들어 있는 연결 (가장 깊은 것) */
    linkFor: (target) => {
      if (!target) return null;
      const matches = data.links.filter((link) => isInside(link.folder, target, platform));
      return matches.sort((a, b) => b.folder.length - a.folder.length)[0] || null;
    },
    /** 연결을 더하거나 고친다. 저장소·가지가 바뀌면 기억한 base를 버린다. 다른 연결 안팎의 폴더는 막는다 */
    setLink: ({ folder, owner, repo, branch }) => {
      const nested = data.links.find((link) => !same(link.folder, folder) && (isInside(link.folder, folder, platform) || isInside(folder, link.folder, platform)));
      if (nested) throw new SyncError(`이미 연결한 폴더와 겹쳐요: ${nested.folder}`);
      const existing = find(folder);
      if (existing) {
        const changed = existing.owner !== owner || existing.repo !== repo || existing.branch !== branch;
        Object.assign(existing, { owner, repo, branch }, changed ? { base: null } : {});
      } else {
        data.links.push({ folder: path.resolve(folder), owner, repo, branch, base: null });
      }
      persist();
    },
    removeLink: (folder) => {
      data.links = data.links.filter((link) => !same(link.folder, folder));
      persist();
      if (!data.links.length) fs.rmSync(tokenFile, { force: true });
    },
    setBase: (folder, base) => {
      const link = find(folder);
      if (!link) return;
      link.base = base;
      persist();
    },
  };
};

module.exports = {
  COPY_LABEL,
  MAX_FILES,
  MAX_FILE_BYTES,
  SyncError,
  blobSha,
  copyName,
  createGitHubClient,
  createGitHubStore,
  isInside,
  parseRepo,
  planMerge,
  planPush,
  scanFolder,
  skipReason,
  syncFolder,
};
