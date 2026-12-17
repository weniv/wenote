# wenote 웹판 이미지. 저장소 맨 위에서 빌드한다: docker build -f web/Dockerfile -t wenote-web .
# 화면만 담는다. 문서는 사용자 브라우저가 사용자 컴퓨터의 폴더에 바로 읽고 쓰므로 서버에는 저장하지 않는다.

FROM node:22-bookworm-slim AS build
WORKDIR /app
# 데스크톱 앱(Electron) 실행 파일은 웹판 빌드에 쓰지 않는다
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY editor ./editor
COPY desktop ./desktop
COPY web ./web
COPY vite.web.config.js LICENSE THIRD-PARTY-NOTICES.txt ./
RUN npx vite build -c vite.web.config.js

FROM nginx:1.27-alpine
COPY web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist-web /usr/share/nginx/html
EXPOSE 80
# 처음에는 1초마다 확인한다 (Traefik은 확인을 통과하기 전까지 연결하지 않으므로, 다시 올릴 때 끊기는 시간을 줄인다)
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --start-interval=1s CMD wget -qO- http://127.0.0.1/healthz || exit 1
