# syntax=docker/dockerfile:1
# Build from the repo root: docker build -f apps/shop/Dockerfile --build-arg GIT_SHA=$(git rev-parse HEAD) .

FROM node:24-slim AS deps
RUN npm install -g pnpm@11.13.1
WORKDIR /repo
# Every workspace manifest is needed for --frozen-lockfile to match the lockfile.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/shop/package.json apps/shop/
COPY services/naitowocchi/package.json services/naitowocchi/
RUN pnpm install --frozen-lockfile --prod --filter shop

FROM node:24-slim
ENV NODE_ENV=production \
    APP_ENV=development \
    HOST=0.0.0.0 \
    PORT=4100 \
    DB_PATH=/data/shop.sqlite \
    # Keep the V8 heap well inside the container's 256 MB limit.
    NODE_OPTIONS=--max-old-space-size=160
WORKDIR /repo
COPY --from=deps /repo/node_modules ./node_modules
COPY --from=deps /repo/apps/shop/node_modules ./apps/shop/node_modules
COPY apps/shop/package.json apps/shop/
COPY apps/shop/src apps/shop/src
RUN mkdir /data && chown node:node /data
WORKDIR /repo/apps/shop
USER node

ARG GIT_SHA=dev
ENV SENTRY_RELEASE=$GIT_SHA
LABEL org.opencontainers.image.source=https://github.com/guuzenn/fikkusu \
      org.opencontainers.image.revision=$GIT_SHA

EXPOSE 4100
VOLUME /data
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "--import", "./src/instrument.ts", "src/server.ts"]
