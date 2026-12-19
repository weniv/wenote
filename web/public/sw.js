// wenote 웹판 서비스 워커: 문서 옆 그림·서식 파일을 화면에 보여 준다.
//
// 브라우저는 사용자 폴더의 파일을 주소로 읽을 수 없다. 화면은 /__wenote/<바깥 틀 번호>/<경로> 주소를 쓰고
// (src/renderer/assetPaths.js), 이 워커가 그 요청을 받아 바깥 틀(src/shell/main.js)에 파일을 읽어 달라고 한다.
// 바깥 틀만 사용자가 고른 폴더의 손잡이를 쥐고 있다. 그 밖의 요청은 건드리지 않는다.

const PREFIX = "/__wenote/";
const ANSWER_TIMEOUT_MS = 8000;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

const ask = (client, request) =>
  new Promise((resolve, reject) => {
    const channel = new MessageChannel();
    const timer = setTimeout(() => reject(new Error("timeout")), ANSWER_TIMEOUT_MS);
    channel.port1.onmessage = ({ data }) => {
      clearTimeout(timer);
      if (data?.ok) resolve(data);
      else reject(new Error(data?.error || "not found"));
    };
    client.postMessage({ type: "wenote-asset", ...request }, [channel.port2]);
  });

const serve = async (url) => {
  const [shellId, ...rest] = url.pathname.slice(PREFIX.length).split("/");
  let filePath;
  try {
    filePath = `/${rest.filter(Boolean).map(decodeURIComponent).join("/")}`;
  } catch {
    return new Response("잘못된 주소", { status: 400 });
  }
  const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
  const shells = clients.filter((client) => client.frameType === "top-level");
  try {
    const answer = await Promise.any(shells.map((client) => ask(client, { shellId, path: filePath })));
    const contentType = answer.contentType || "application/octet-stream";
    // 스크립트가 돌 수 있는 형식(svg·html·xml·알 수 없는 형식)에만 막는다. PDF·영상·음악·그림은 새 탭 뷰어가 sandbox CSP에서 안 열릴 수 있어 건드리지 않는다.
    const risky = !/^(?:image\/(?:png|jpe?g|gif|webp|avif|bmp|x-icon)|application\/pdf|video\/|audio\/)/i.test(contentType);
    return new Response(answer.bytes, {
      headers: {
        "Content-Type": contentType,
        "Cache-Control": "no-store",
        ...(risky ? { "Content-Security-Policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:" } : {}),
        // 문서 옆 .svg 링크를 새 탭으로 열어도 그 안의 스크립트가 wenote 출처에서 돌지 않게 한다 (nginx의 CSP는 서비스 워커가 만든 응답에 붙지 않는다).
        // 그림·글꼴·스타일로 불러 쓰는 데에는 영향이 없다.
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response("없음", { status: 404, headers: { "Cache-Control": "no-store" } });
  }
};

// 이 사이트의 화면 파일. 그 밖의 같은 사이트 주소(문서 안 상대 주소가 화면 주소 기준으로 풀린 것: /images/a.png 등)는
// 문서 옆 파일 이름이 서버로 가지 않도록 서버에 묻지 않고 여기서 없다고 답한다.
const APP_FILE = /^\/(?:|index\.html|doc\.html|tabs\.html|sidebar\.html|sw\.js|favicon\.svg|healthz|assets\/[^/]+|bundled\/[^/]+|bundled\/images\/[^/]+)$/;

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith(PREFIX)) {
    event.respondWith(serve(url));
    return;
  }
  if (!APP_FILE.test(url.pathname)) event.respondWith(new Response("없음", { status: 404, headers: { "Cache-Control": "no-store" } }));
});
