# --- build stage ---
FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
ENV PUPPETEER_SKIP_DOWNLOAD=true
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# --- runtime stage ---
FROM node:24-alpine
WORKDIR /app

# Litestream: SQLiteのWALをGCSへ継続レプリケーションする（Cloud Runの使い捨てファイルシステム対策）。
# Cloud Runは --min-instances=1 --max-instances=1 で運用する前提（SQLiteは複数ライター非対応のため）。
RUN apk add --no-cache curl ca-certificates && \
    curl -fsSL https://github.com/benbjohnson/litestream/releases/download/v0.3.13/litestream-v0.3.13-linux-amd64.tar.gz \
      | tar xz -C /usr/local/bin && \
    apk del curl

# puppeteerのバンドル版ChromiumはAlpine(musl)で動かないため、Alpine版chromiumパッケージを使う。
# font-noto-cjkが無いと日本語が全く描画されず、PDF出力の日本語部分だけ空白になる。
RUN apk add --no-cache chromium font-noto-cjk
ENV PUPPETEER_SKIP_DOWNLOAD=true
ENV PUPPETEER_EXECUTABLE_PATH=/usr/bin/chromium-browser

ENV NODE_ENV=production
COPY package.json package-lock.json* ./
RUN npm ci --omit=dev
COPY --from=build /app/dist ./dist
COPY public ./public
COPY migrations ./migrations
COPY litestream.yml /etc/litestream.yml
COPY docker-entrypoint.sh ./
RUN chmod +x docker-entrypoint.sh

EXPOSE 8080
ENTRYPOINT ["./docker-entrypoint.sh"]
