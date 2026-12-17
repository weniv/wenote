// 브라우저에서 쓰는 node:path (POSIX). 웹판의 파일 경로는 모두 "/폴더이름/하위/문서.md" 모양이다 (shell/vfs.js).
// 데스크톱 메인 프로세스의 파일 모듈(desktop/main/*.cjs)을 고치지 않고 그대로 쓰려고 둔다.

const normalizeParts = (parts, absolute) => {
  const out = [];
  for (const part of parts) {
    if (!part || part === ".") continue;
    if (part === "..") {
      if (out.length && out[out.length - 1] !== "..") out.pop();
      else if (!absolute) out.push("..");
      continue;
    }
    out.push(part);
  }
  return out;
};

export const sep = "/";
export const delimiter = ":";

export const isAbsolute = (value) => String(value).startsWith("/");

export const normalize = (value) => {
  const text = String(value);
  if (!text) return ".";
  const absolute = isAbsolute(text);
  const trailing = text.endsWith("/");
  const joined = normalizeParts(text.split("/"), absolute).join("/");
  const result = `${absolute ? "/" : ""}${joined}`;
  if (!result) return absolute ? "/" : ".";
  return trailing && joined ? `${result}/` : result;
};

export const join = (...parts) => {
  const filtered = parts.filter((part) => part !== "" && part != null).map(String);
  return filtered.length ? normalize(filtered.join("/")) : ".";
};

export const resolve = (...parts) => {
  let resolved = "";
  for (let index = parts.length - 1; index >= 0 && !isAbsolute(resolved); index -= 1) {
    const part = String(parts[index] ?? "");
    if (!part) continue;
    resolved = resolved ? `${part}/${resolved}` : part;
  }
  const absolute = `/${normalizeParts(resolved.split("/"), true).join("/")}`;
  return absolute;
};

export const dirname = (value) => {
  const text = String(value).replace(/\/+$/, "");
  if (!text) return String(value).startsWith("/") ? "/" : ".";
  const index = text.lastIndexOf("/");
  if (index < 0) return ".";
  return index === 0 ? "/" : text.slice(0, index);
};

export const basename = (value, ext) => {
  const base = String(value).replace(/\/+$/, "").split("/").pop() || "";
  return ext && base.endsWith(ext) && base !== ext ? base.slice(0, -ext.length) : base;
};

export const extname = (value) => {
  const base = basename(value);
  const index = base.lastIndexOf(".");
  return index <= 0 ? "" : base.slice(index);
};

export const relative = (from, to) => {
  const fromParts = resolve(from).split("/").filter(Boolean);
  const toParts = resolve(to).split("/").filter(Boolean);
  let common = 0;
  while (common < fromParts.length && common < toParts.length && fromParts[common] === toParts[common]) common += 1;
  return [...fromParts.slice(common).map(() => ".."), ...toParts.slice(common)].join("/");
};

export const parse = (value) => {
  const base = basename(value);
  const ext = extname(value);
  return { root: isAbsolute(value) ? "/" : "", dir: dirname(value), base, ext, name: ext ? base.slice(0, -ext.length) : base };
};

const path = { sep, delimiter, isAbsolute, normalize, join, resolve, dirname, basename, extname, relative, parse };
path.posix = path;
export const posix = path;

export default path;
