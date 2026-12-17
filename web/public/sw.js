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
    return new Response(answer.bytes, {
      headers: { "Content-Type": answer.contentType || "application/octet-stream", "Cache-Control": "no-store" },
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
