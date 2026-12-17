// 임베드 블록(::embed{src="…"}, 위룸): 사람이 붙여 넣은 주소를 그 서비스의 '퍼가기' 주소로 바꾼다.
//
// 아는 서비스(아래 목록)만 iframe으로 그린다. 그 밖의 주소는 링크로만 보인다.
// 편집 화면(bookSyntax.js EmbedBlock)과 공개 화면(위룸 readMarkdown)이 이 함수 하나로 같은 주소를 만든다.
// 저장은 사람이 넣은 주소 그대로 한다 (서비스가 퍼가기 주소를 바꿔도 다시 계산하면 된다).
// 공개 화면 CSP(frame-src)에도 EMBED_FRAME_HOSTS를 그대로 넣는다.

/** iframe으로 여는 주소의 호스트 (공개 화면 CSP frame-src와 같아야 한다) */
export const EMBED_FRAME_HOSTS = [
  "https://www.youtube-nocookie.com",
  "https://player.vimeo.com",
  "https://www.google.com",
  "https://docs.google.com",
  "https://drive.google.com",
  "https://embed.figma.com",
  "https://codepen.io",
  "https://www.canva.com",
];

/** 메뉴·빈 블록 안내에 보이는 서비스 이름 */
export const EMBED_PROVIDER_NAMES = ["YouTube", "Vimeo", "구글 지도", "구글 문서·슬라이드·시트·설문", "구글 드라이브", "Figma", "CodePen", "Canva"];

const VIDEO = "16 / 9";

/** "1h2m3s", "90", "90s" → 초 */
const toSeconds = (value) => {
  if (!value) return 0;
  if (/^\d+$/.test(value)) return Number(value);
  const match = String(value).match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!match) return 0;
  return Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
};

/** 붙여 넣은 글에서 주소만: <iframe src="…"> 퍼가기 코드를 붙여 넣어도 src를 쓴다 */
export const embedSourceFrom = (input) => {
  const text = String(input || "").trim();
  const frame = text.match(/<iframe[^>]*\ssrc=["']([^"']+)["']/i);
  return (frame ? frame[1] : text).replace(/&amp;/g, "&").trim();
};

const parse = (input) => {
  try {
    const url = new URL(embedSourceFrom(input));
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
};

const YOUTUBE_ID = /^[\w-]{11}$/;

const youtube = (url, host) => {
  let id = null;
  if (host === "youtu.be") id = url.pathname.slice(1).split("/")[0];
  else if (["youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com"].includes(host)) {
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "watch") id = url.searchParams.get("v");
    else if (["embed", "shorts", "live", "v"].includes(parts[0])) id = parts[1];
    else if (parts[0] === "playlist" && url.searchParams.get("list")) {
      return { src: `https://www.youtube-nocookie.com/embed/videoseries?list=${encodeURIComponent(url.searchParams.get("list"))}`, provider: "YouTube", ratio: VIDEO };
    }
  } else return null;
  if (!id || !YOUTUBE_ID.test(id)) return null;
  const start = toSeconds(url.searchParams.get("t") || url.searchParams.get("start"));
  return { src: `https://www.youtube-nocookie.com/embed/${id}${start ? `?start=${start}` : ""}`, provider: "YouTube", ratio: VIDEO };
};

const vimeo = (url, host) => {
  if (host === "player.vimeo.com") {
    const id = url.pathname.match(/^\/video\/(\d+)/)?.[1];
    const hash = url.searchParams.get("h");
    return id ? { src: `https://player.vimeo.com/video/${id}${hash ? `?h=${encodeURIComponent(hash)}` : ""}`, provider: "Vimeo", ratio: VIDEO } : null;
  }
  if (host !== "vimeo.com") return null;
  const match = url.pathname.match(/^\/(?:channels\/[\w-]+\/)?(\d+)(?:\/([\da-f]+))?/);
  if (!match) return null;
  return { src: `https://player.vimeo.com/video/${match[1]}${match[2] ? `?h=${match[2]}` : ""}`, provider: "Vimeo", ratio: VIDEO };
};

const googleMaps = (url, host) => {
  if (!["google.com", "maps.google.com", "google.co.kr"].includes(host)) return null;
  const path = url.pathname;
  if (host !== "maps.google.com" && !path.startsWith("/maps")) return null;
  // 지도 '퍼가기'에서 복사한 주소는 그대로
  if (path.startsWith("/maps/embed")) {
    return url.searchParams.get("pb") ? { src: `https://www.google.com/maps/embed?pb=${encodeURIComponent(url.searchParams.get("pb"))}`, provider: "구글 지도", ratio: "4 / 3" } : null;
  }
  // 주소창 주소: /maps/place/이름/@위도,경도 · /maps/search/검색어 · ?q=검색어
  const place = path.match(/^\/maps\/(?:place|search)\/([^/@]+)/)?.[1];
  const at = path.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  const query = place ? decodeURIComponent(place.replace(/\+/g, " ")) : url.searchParams.get("q") || (at ? `${at[1]},${at[2]}` : "");
  if (!query) return null;
  return { src: `https://www.google.com/maps?q=${encodeURIComponent(query)}&output=embed`, provider: "구글 지도", ratio: "4 / 3" };
};

const GOOGLE_DOC_ID = "[\\w-]{20,}";

const googleDocs = (url, host) => {
  if (host !== "docs.google.com") return null;
  const path = url.pathname.replace(/^\/a\/[^/]+/, "");
  const match = path.match(new RegExp(`^/(document|presentation|spreadsheets|forms)/d/(e/)?(${GOOGLE_DOC_ID})`));
  if (!match) return null;
  const [, kind, published, id] = match;
  const base = `https://docs.google.com/${kind}/d/${published ? "e/" : ""}${id}`;
  if (kind === "presentation") return { src: `${base}/embed?start=false&loop=false`, provider: "구글 슬라이드", ratio: VIDEO };
  if (kind === "forms") return { src: `https://docs.google.com/forms/d/${published ? "e/" : ""}${id}/viewform?embedded=true`, provider: "구글 설문", height: 720 };
  if (kind === "spreadsheets") return { src: published ? `${base}/pubhtml?widget=true&headers=false` : `${base}/preview`, provider: "구글 시트", height: 520 };
  return { src: published ? `${base}/pub?embedded=true` : `${base}/preview`, provider: "구글 문서", height: 640 };
};

const googleDrive = (url, host) => {
  if (host !== "drive.google.com") return null;
  const id = url.pathname.match(new RegExp(`^/file/d/(${GOOGLE_DOC_ID})`))?.[1] || (url.pathname === "/open" ? url.searchParams.get("id") : null);
  if (!id || !new RegExp(`^${GOOGLE_DOC_ID}$`).test(id)) return null;
  return { src: `https://drive.google.com/file/d/${id}/preview`, provider: "구글 드라이브", ratio: "4 / 3" };
};

const FIGMA_KINDS = { file: "design", design: "design", proto: "proto", board: "board", slides: "slides", deck: "slides" };

const figma = (url, host) => {
  if (host !== "figma.com" && host !== "embed.figma.com") return null;
  const match = url.pathname.match(/^\/(file|design|proto|board|slides|deck)\/([\w-]+)(\/[^?#]*)?/);
  if (!match) return null;
  const kind = FIGMA_KINDS[match[1]];
  const params = new URLSearchParams();
  for (const key of ["node-id", "page-id", "starting-point-node-id", "scaling"]) {
    if (url.searchParams.get(key)) params.set(key, url.searchParams.get(key));
  }
  params.set("embed-host", "weroom");
  return { src: `https://embed.figma.com/${kind}/${match[2]}${match[3] || ""}?${params}`, provider: "Figma", ratio: kind === "proto" ? "4 / 3" : VIDEO };
};

const codepen = (url, host) => {
  if (host !== "codepen.io") return null;
  const match = url.pathname.match(/^\/([\w-]+)\/(?:pen|full|details|embed)\/([\w-]+)/);
  if (!match) return null;
  return { src: `https://codepen.io/${match[1]}/embed/${match[2]}?default-tab=result`, provider: "CodePen", height: 420 };
};

const canva = (url, host) => {
  if (host !== "canva.com") return null;
  const match = url.pathname.match(/^\/design\/([\w-]+)\/([\w-]+)\/(?:view|watch)/);
  if (!match) return null;
  return { src: `https://www.canva.com/design/${match[1]}/${match[2]}/view?embed`, provider: "Canva", ratio: VIDEO };
};

const PROVIDERS = [youtube, vimeo, googleMaps, googleDocs, googleDrive, figma, codepen, canva];

/**
 * 붙여 넣은 주소 → { src: 퍼가기 주소, provider: 서비스 이름, ratio?: "16 / 9", height?: px }.
 * 모르는 서비스·잘못된 주소면 null (링크로만 보인다).
 */
export const embedUrl = (input) => {
  const url = parse(input);
  if (!url) return null;
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  for (const provider of PROVIDERS) {
    const result = provider(url, host);
    if (result) return result;
  }
  return null;
};

/** iframe에 붙이는 속성 (편집 화면·공개 화면 공용) */
export const EMBED_FRAME_ATTRS = {
  loading: "lazy",
  // 전체 화면은 allow의 fullscreen으로 연다 (allowfullscreen 속성을 함께 쓰면 브라우저가 경고한다)
  allow: "fullscreen; picture-in-picture; encrypted-media; clipboard-write",
  // YouTube는 Referer가 없으면 재생하지 않는다(오류 153). 주소 전체가 아니라 출처만 보낸다
  referrerpolicy: "strict-origin-when-cross-origin",
  sandbox: "allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation allow-forms",
};
