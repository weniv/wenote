// 새 첨부의 바이트 수는 링크 title에 보관한다. 주소와 기존 title은 바꾸지 않는다.
import { canAutoLoad } from "./assetTrust";

const SIZE_TITLE = /^wenote:file-size=(0|[1-9]\d*)$/;
const validSize = (size) => Number.isSafeInteger(size) && size >= 0;

export const fileSizeTitle = (size) => (validSize(size) ? `wenote:file-size=${size}` : null);

export const fileSizeFromTitle = (title) => {
  const match = typeof title === "string" && title.match(SIZE_TITLE);
  const size = match ? Number(match[1]) : null;
  return validSize(size) ? size : null;
};

export const formatFileSize = (size) => {
  if (!validSize(size)) return "";
  const units = ["B", "KB", "MB", "GB", "TB", "PB"];
  const unit = size ? Math.min(Math.floor(Math.log(size) / Math.log(1024)), units.length - 1) : 0;
  return `${Number((size / 1024 ** unit).toFixed(unit ? 1 : 0))}${units[unit]}`;
};

const contentLength = (value) => {
  if (typeof value !== "string" || !/^\d+$/.test(value.trim())) return null;
  const size = Number(value);
  return validSize(size) ? size : null;
};

const requestSize = async (href, range = false) => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  let response;
  try {
    // 다운로드와 같은 fetch. Referer가 빠지면 S3가 403을 돌려주므로 referrerPolicy는 지정하지 않는다.
    response = await fetch(href, {
      method: range ? "GET" : "HEAD",
      mode: "cors",
      credentials: "omit",
      signal: controller.signal,
      ...(range ? { headers: { Range: "bytes=0-0" } } : {}),
    });
    if (!response.ok) return null;
    // 206의 Content-Length는 일부 길이(보통 1)다. 반드시 Content-Range의 전체 길이를 쓴다.
    if (response.status === 206) {
      const match = response.headers.get("Content-Range")?.match(/^bytes\s+\d+-\d+\/(\d+)$/i);
      return match ? contentLength(match[1]) : null;
    }
    return contentLength(response.headers.get("Content-Length"));
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    // Range를 무시하고 200을 주는 서버에서도 본체를 끝까지 받지 않는다.
    if (range && response?.body) void response.body.cancel().catch(() => {});
  }
};

// 진행 중인 요청과 실패도 기억해 다시 그리거나 같은 첨부가 있어도 조회를 반복하지 않는다.
const sizes = new Map();

export const fetchFileSize = (href) => {
  // 제품이 정한 주소(자기 저장소)가 아니면 묻지 않는다: 남이 써 둔 주소로 요청이 저절로 나가지 않게 (크기는 비워 둔다)
  if (!canAutoLoad(href)) return Promise.resolve(null);
  if (!sizes.has(href)) {
    sizes.set(href, (async () => (await requestSize(href)) ?? (await requestSize(href, true)))());
  }
  return sizes.get(href);
};
