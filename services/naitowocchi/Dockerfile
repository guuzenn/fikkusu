# syntax=docker/dockerfile:1
# Build from the repo root:
#   docker build -f services/naitowocchi/Dockerfile --build-arg GIT_SHA=$(git rev-parse HEAD) .

FROM node:24-slim AS deps
RUN npm install -g pnpm@11.13.1
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/shop/package.json apps/shop/
COPY services/naitowocchi/package.json services/naitowocchi/
RUN pnpm install --frozen-lockfile --prod --filter naitowocchi

FROM node:24-slim
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=4200 \
    DB_PATH=/data/naitowocchi.sqlite \
    NODE_OPTIONS=--max-old-space-size=120
WORKDIR /repo
COPY --from=deps /repo/node_modules ./node_modules
COPY --from=deps /repo/services/naitowocchi/node_modules ./services/naitowocchi/node_modules
COPY services/naitowocchi/package.json services/naitowocchi/
COPY services/naitowocchi/src services/naitowocchi/src
RUN mkdir /data && chown node:node /data
WORKDIR /repo/services/naitowocchi
USER node

ARG GIT_SHA=dev
ENV RELEASE=$GIT_SHA
LABEL org.opencontainers.image.source=https://github.com/guuzenn/fikkusu \
      org.opencontainers.image.revision=$GIT_SHA

EXPOSE 4200
VOLUME /data
HEALTHCHECK --interval=15s --timeout=3s --start-period=10s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+process.env.PORT+'/healthz').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "src/server.ts"]
