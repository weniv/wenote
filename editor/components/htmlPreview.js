// HTML 코드 블록의 미리보기. 원문·문서에는 손대지 않고 별도 출처의 sandbox iframe에만 그린다.
import { htmlPreviewPolicies } from "../lib/htmlPreviewPolicy";

const MESSAGE_TYPE = "wenote:html-preview-size";
const MIN_HEIGHT = 80;
const MAX_HEIGHT = 640;
const DEFAULT_STYLE = "html{color-scheme:light;background:#fff;color:#121314}body{margin:16px;font-family:system-ui,sans-serif;overflow-wrap:anywhere}";
// noscript: 여기서 읽을 때(스크립트 꺼짐)와 틀 안에서 읽을 때(스크립트 켜짐) 안의 글이 다르게 읽혀, 지운 줄 알았던
// meta refresh 등이 틀 안에서 되살아난다. 어차피 틀 안에서는 그려지지 않으므로 통째로 지운다.
// mglyph·malignmark: MathML 안에서 HTML 요소를 다른 이름공간으로 읽히게 하는 데 쓰인다(같은 되살아나기).
const DISALLOWED = new Set(["script", "noscript", "base", "iframe", "frame", "frameset", "object", "embed", "portal", "fencedframe", "animate", "animatetransform", "animatemotion", "set", "discard", "mglyph", "malignmark"]);

// 미리보기가 불러올 수 있는 바깥 주소의 호스트들: 사람에게 "이 호스트들을 열까요"를 묻고, 허락하면 정책에 적는 목록이다.
// 넉넉하게 센다(요소의 모든 속성과 서식 글에서 //호스트 꼴을 모두). 누르는 링크(a·area의 href)만 뺀다.
// 여기서 세지 못한 꼴(역슬래시로 쓴 주소 등)은 허락 목록에 들어가지 않으므로 허락한 뒤에도 정책이 막는다.
const REMOTE_URL = /(?:https?:)?\/\/([^\s/"'<>()\\,;]+)/gi;
const remoteHosts = (doc, css) => {
  const hosts = new Set();
  const take = (text) => {
    for (const [, found] of String(text || "").matchAll(REMOTE_URL)) {
      // 주소 해석기가 읽는 호스트로 맞춘다(사용자 정보·대문자 등). 읽지 못하는 것은 세지 않는다
      try {
        hosts.add(new URL(`https://${found}`).host.toLowerCase());
      } catch {
        // 호스트가 아니다
      }
    }
  };
  const walk = (root) => {
    root.querySelectorAll("*").forEach((node) => {
      const tag = node.localName.toLowerCase();
      if (tag === "style") take(node.textContent);
      else if (tag === "template") walk(node.content);
      for (const name of node.getAttributeNames()) {
        if (!(name === "href" && (tag === "a" || tag === "area"))) take(node.getAttribute(name));
      }
    });
  };
  walk(doc);
  take(css);
  return [...hosts].sort();
};

// 세지 못했더라도 바깥 주소처럼 보이는 것이 있는지 (안내 줄을 띄울지 정하는 데만 쓴다. 막는 것은 이것과 관계없이 한다)
const SOME_REMOTE = /https?:|[\\/]{2}/i;
const looksRemote = (doc, css) => {
  if (SOME_REMOTE.test(String(css || ""))) return true;
  const walk = (root) =>
    [...root.querySelectorAll("*")].some((node) => {
      const tag = node.localName.toLowerCase();
      if (tag === "style") return SOME_REMOTE.test(node.textContent);
      if (tag === "template") return walk(node.content);
      // 누르는 링크의 주소는 저절로 불려 오지 않는다
      return node.getAttributeNames().some((name) => !(name === "href" && (tag === "a" || tag === "area")) && SOME_REMOTE.test(node.getAttribute(name) || ""));
    });
  return walk(doc);
};

// 중첩 문서·주소 이동·사용자 실행 코드는 표시용 사본에서 지운다. template 안에도 같은 규칙을 쓴다.
const isDropped = (node) => {
  const tag = node.localName.toLowerCase();
  return DISALLOWED.has(tag) || (tag === "meta" && node.hasAttribute("http-equiv")) || (tag === "link" && (node.getAttribute("rel") || "").toLowerCase() !== "stylesheet");
};
const clean = (root) => {
  root.querySelectorAll("*").forEach((node) => {
    const tag = node.localName.toLowerCase();
    if (isDropped(node)) {
      node.remove();
      return;
    }
    for (const name of node.getAttributeNames()) {
      if (/^on/i.test(name) || ["nonce", "autofocus", "target", "ping", "action", "formaction", "formtarget", "srcdoc", "shadowrootmode"].includes(name.toLowerCase())) node.removeAttribute(name);
    }
    if (["img", "link", "video", "audio", "source"].includes(tag)) node.setAttribute("referrerpolicy", "no-referrer");
    if (tag === "template") clean(node.content);
  });
};
// pre·textarea·listing은 읽을 때 맨 앞 줄바꿈 하나를 버린다. 글로 바꿀 때 하나를 더 붙여 두어야 다시 읽어도 같은 글이 된다
// (붙이지 않으면 다시 읽을 때마다 빈 줄이 하나씩 사라져, 빈 줄로 시작하는 코드가 다르게 그려지거나 끝내 같아지지 않는다).
const serialize = (doc) => {
  const padded = [];
  const pad = (root) => {
    root.querySelectorAll("pre, textarea, listing").forEach((node) => {
      // 맨 앞 줄바꿈을 버리는 것은 HTML 요소뿐이다. svg·math 안의 같은 이름 요소에 붙이면 다시 읽을 때마다 줄이 하나씩 늘어난다
      if (node.namespaceURI !== "http://www.w3.org/1999/xhtml") return;
      const first = node.firstChild;
      if (first?.nodeType === 3 && first.data.startsWith("\n")) {
        first.data = `\n${first.data}`;
        padded.push(first);
      }
    });
    root.querySelectorAll("template").forEach((node) => pad(node.content));
  };
  pad(doc);
  const html = `<!doctype html>\n${doc.documentElement.outerHTML}`;
  padded.forEach((text) => {
    text.data = text.data.slice(1);
  });
  return html;
};
const parse = (html) => new DOMParser().parseFromString(html, "text/html");

// 지운 문서를 글로 바꿨다가 다시 읽으면 다른 문서가 될 수 있다(table·MathML 등이 요소를 다른 자리로 옮겨, 글자였던
// <meta http-equiv=refresh>가 진짜 요소로 살아난다). 틀은 글을 다시 읽어 그리므로, 다시 읽어도 지울 것이 없을 때까지 되풀이한다.
// 몇 번을 해도 같아지지 않는 글은 그리지 않는다(null).
const settle = (doc) => {
  clean(doc);
  let html = serialize(doc);
  for (let round = 0; round < 5; round += 1) {
    const again = parse(html);
    clean(again);
    const next = serialize(again);
    if (next === html) return again;
    html = next;
  }
  return null;
};

// 다 만든 글을 한 번 더 읽어, 우리가 넣은 것 말고는 지웠어야 할 요소(주소 이동·스크립트·중첩 문서)가 없는지 본다
const isSafe = (html, policies, nonce) => {
  const doc = parse(html);
  const all = (root) => [...root.querySelectorAll("*")].flatMap((node) => (node.localName.toLowerCase() === "template" ? [node, ...all(node.content)] : [node]));
  const ours = (node) => {
    const tag = node.localName.toLowerCase();
    if (tag === "script") return node.getAttribute("nonce") === nonce;
    return tag === "meta" && node.httpEquiv === "Content-Security-Policy" && policies.includes(node.content);
  };
  const dropped = all(doc).filter(isDropped);
  return dropped.every(ours) && dropped.filter((node) => node.localName.toLowerCase() === "script").length === 1 && dropped.length === policies.length + 1;
};

const previewDocument = (source, nonce, { allowRemote, hosts = null, css, defaultStyle }) => {
  const doc = settle(source) || parse("<p>이 글은 미리보기로 그릴 수 없어요.</p>");
  const contents = htmlPreviewPolicies({ allowRemote, nonce, hosts });
  const policies = contents.map((content) => {
    const policy = doc.createElement("meta");
    policy.httpEquiv = "Content-Security-Policy";
    policy.content = content;
    return policy;
  });
  const charset = doc.createElement("meta");
  charset.setAttribute("charset", "utf-8");
  const viewport = doc.createElement("meta");
  viewport.name = "viewport";
  viewport.content = "width=device-width, initial-scale=1";
  const style = doc.createElement("style");
  style.textContent = defaultStyle;
  const script = doc.createElement("script");
  script.setAttribute("nonce", nonce);
  // 사용자가 쓴 JS는 실행하지 않는다. 높이를 알려 주는 이 코드만 nonce로 허용한다.
  script.textContent = `(() => {
    const report = () => {
      const body = document.body;
      const style = getComputedStyle(body);
      const box = body.getBoundingClientRect();
      // body.scrollHeight는 프레임의 이전 높이를 포함할 수 있어 내용이 줄어도 다시 작아지지 않는다.
      const contentHeight = [...body.children].reduce((height, child) => Math.max(height, child.getBoundingClientRect().bottom - box.top), box.height);
      // 첫·마지막 자식의 바깥 여백이 body 여백과 겹치면(margin collapse) 위 계산이 그만큼(p·ul은 16px, 제목은 더) 작게 나와
      // 틀 안에서 스크롤이 생긴다. 겹친 여백까지 든 문서(html) 전체 높이와 비교해 큰 쪽을 쓴다(위 계산보다 작아지지는 않는다).
      const root = document.documentElement;
      const base = Math.max(
        contentHeight + (parseFloat(style.marginTop) || 0) + (parseFloat(style.marginBottom) || 0),
        root.getBoundingClientRect().height,
      );
      // 절대 위치·transform으로 부모 밖(아래)으로 삐져나온 자손은 위 계산에 안 잡힌다. base보다 더 내려간 자손만 따져 넣되,
      // 스크롤 상자(overflow)에 잘리는 자손과 화면에 붙은(fixed) 요소는 뺀다(틀 높이를 따라 움직이거나 상자 안에서 스크롤되므로).
      let reach = 0;
      for (const el of body.querySelectorAll('*')) {
        const bottom = el.getBoundingClientRect().bottom + window.scrollY;
        if (bottom <= Math.max(base, reach)) continue;
        let skip = false;
        for (let node = el; node && node !== body; node = node.parentElement) {
          const look = getComputedStyle(node);
          if (look.position === 'fixed' || (node !== el && look.overflowY !== 'visible')) { skip = true; break; }
        }
        if (!skip) reach = bottom;
      }
      const height = Math.max(base, reach);
      parent.postMessage({ type: ${JSON.stringify(MESSAGE_TYPE)}, nonce: ${JSON.stringify(nonce)}, height }, '*');
    };
    document.addEventListener('click', (event) => {
      if (event.target.closest?.('a, area')) event.preventDefault();
    }, true);
    document.addEventListener('DOMContentLoaded', () => {
      // 겹친 바깥 여백은 body 크기를 바꾸지 않고 문서(html) 높이만 바꿀 수 있어(글꼴이 늦게 도착할 때 등) html도 함께 지켜본다.
      const observer = new ResizeObserver(report);
      observer.observe(document.body);
      observer.observe(document.documentElement);
      window.addEventListener('load', report);
      report();
    });
  })();`;
  doc.head.prepend(charset, ...policies, viewport, style, script);
  if (css) {
    const extraStyle = doc.createElement("style");
    // CSS 입력으로 style 요소를 닫아 meta refresh 등을 끼워 넣을 수 없게 한다.
    extraStyle.textContent = css.replace(/<\/style/gi, "<\\/style");
    doc.head.append(extraStyle);
  }
  const html = serialize(doc);
  if (isSafe(html, contents, nonce)) return html;
  // 여기까지 와서도 지웠어야 할 요소가 남는 글은 그리지 않는다 (본문만 비우고 같은 머리로)
  doc.body.replaceChildren();
  doc.body.textContent = "이 글은 미리보기로 그릴 수 없어요.";
  doc.head.querySelectorAll("*").forEach((node) => {
    if (![charset, ...policies, viewport, style, script].includes(node)) node.remove();
  });
  return serialize(doc);
};

// 교재 결과 화면은 기존 브라우저 기본 서식과 최소 높이를 그대로 쓴다.
// remote: 바깥 주소의 그림·서식·글꼴을 어떻게 여는지.
//   "auto"(기본) — credentialless 틀을 쓸 수 있으면 저절로 연다(지금까지의 동작).
//   "ask" — 사람이 allowRemote()를 부르기(단추를 누르기) 전에는 열지 않는다. 함께 쓰는 문서에서 남이 써 둔 주소로
//           읽는 사람의 접속 정보가 저절로 나가지 않게. 허락은 그때 본 호스트에만 미친다(뒤에 새 호스트가 들어오면 다시 묻는다).
// onRemoteChange({ blocked, hosts }): 막아 둔 바깥 주소가 있는지 알려 준다("ask"일 때만 blocked가 true가 된다).
//   hosts는 센 호스트들이고, 세지 못한 모양의 주소만 있으면 비어 있을 수 있다(그래도 막혀 있다).
// maxHeight: 틀이 내용에 맞춰 늘어나는 높이의 위쪽 끝(px). 기본은 MAX_HEIGHT. 넘치는 내용은 틀 안에서 스크롤한다.
//   (교재 읽기는 예제가 한 화면보다 길 수 있어 더 크게 준다. 끝없이 늘어나는 CSS를 막는 상한이므로 minHeight보다 작게 줄 수 없다.)
export const createHtmlPreview = ({ title = "HTML 미리보기", minHeight = MIN_HEIGHT, initialHeight = minHeight, defaultStyle = DEFAULT_STYLE, maxHeight = MAX_HEIGHT, remote = "auto", onRemoteChange = null } = {}) => {
  const dom = document.createElement("div");
  let frame = null;
  let renderedSource = null;
  let renderedCss = null;
  let renderNonce = null;
  // "ask": 사람이 한 번이라도 [불러오기]를 눌렀는지와 그때 허락한 호스트들
  let remoteAllowed = false;
  const allowedHosts = new Set();
  let pendingHosts = [];
  const onMessage = (event) => {
    if (!frame || event.source !== frame.contentWindow || event.data?.type !== MESSAGE_TYPE || event.data.nonce !== renderNonce) return;
    const height = event.data.height;
    if (typeof height !== "number" || !Number.isFinite(height)) return;
    frame.style.height = `${Math.max(minHeight, Math.min(maxHeight, Math.ceil(height)))}px`;
  };
  const clear = () => {
    window.removeEventListener("message", onMessage);
    frame?.remove();
    frame = null;
    renderedSource = null;
    renderedCss = null;
    renderNonce = null;
  };
  return {
    dom,
    render(source, css = "") {
      if (source === renderedSource && css === renderedCss) return;
      renderedSource = source;
      renderedCss = css;
      renderNonce = [...crypto.getRandomValues(new Uint32Array(4))].join("-");
      if (!frame) {
        frame = document.createElement("iframe");
        frame.title = title;
        // allow-same-origin을 주지 않아 위룸의 DOM·쿠키·저장 공간과 분리한다.
        frame.setAttribute("sandbox", "allow-scripts");
        frame.setAttribute("referrerpolicy", "no-referrer");
        frame.setAttribute("credentialless", "");
        if ("credentialless" in frame) frame.credentialless = true;
        frame.style.height = `${initialHeight}px`;
        window.addEventListener("message", onMessage);
      }
      // 연결 전에 속성·CSP·srcdoc를 모두 설정한다. 미지원에서는 HTTPS 그림·CSS도 CSP로 막는다.
      const supported = "credentialless" in frame && frame.credentialless === true;
      const doc = new DOMParser().parseFromString(source, "text/html");
      // "ask": 사람이 허락하기 전에는 무엇이 들었든 바깥 자산을 열지 않고, 허락한 뒤에는 허락한 호스트의 것만 연다(정책에
      // 호스트를 적는다). 바깥 주소를 세는 것(remoteHosts)이 놓쳐도 닫힌 쪽으로 남는다: 세지 못한 주소는 허락 목록에 없다.
      const asks = remote === "ask";
      pendingHosts = asks ? remoteHosts(doc, css).filter((host) => !allowedHosts.has(host)) : [];
      const allowRemote = supported && (!asks || remoteAllowed);
      // 안내를 띄울지: 아직 허락하지 않은 호스트가 있거나, 한 번도 허락하지 않았는데 바깥 주소처럼 보이는 것이 있으면
      // (없는데 띄우는 쪽이 놓치는 쪽보다 낫다)
      const asking = asks && (pendingHosts.length > 0 || (!remoteAllowed && looksRemote(doc, css)));
      frame.srcdoc = previewDocument(doc, renderNonce, { allowRemote, hosts: asks ? [...allowedHosts] : null, css, defaultStyle });
      if (!frame.parentNode) dom.append(frame);
      // 열 수 없는 브라우저에서는 묻지 않는다(눌러도 열리지 않는다)
      onRemoteChange?.({ blocked: supported && asking, hosts: pendingHosts });
    },
    /** 막아 둔 바깥 주소를 열고 다시 그린다 ("ask"에서 사람이 단추를 눌렀을 때). 허락은 지금 보이는 호스트에 미친다 */
    allowRemote() {
      if (remote !== "ask" || renderedSource === null) return;
      remoteAllowed = true;
      pendingHosts.forEach((host) => allowedHosts.add(host));
      const [source, css] = [renderedSource, renderedCss];
      renderedSource = null;
      this.render(source, css);
    },
    clear,
    destroy: clear,
  };
};
