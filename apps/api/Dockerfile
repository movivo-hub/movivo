# syntax=docker/dockerfile:1.7

ARG NODE_VERSION=22.22.0
ARG PNPM_VERSION=11.15.1

FROM node:${NODE_VERSION}-bookworm-slim AS base
ARG PNPM_VERSION
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH \
    CI=true
RUN npm install -g "pnpm@${PNPM_VERSION}" && npm cache clean --force
WORKDIR /app

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --filter "@movivo/api..."

COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @movivo/shared run build \
 && pnpm --filter @movivo/api run build

FROM base AS prod
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN --mount=type=cache,id=pnpm-store,target=/pnpm/store \
    pnpm install --frozen-lockfile --prod --filter "@movivo/api..."

FROM node:${NODE_VERSION}-bookworm-slim AS runtime
ARG MOVIVO_REVISION=unknown
LABEL br.com.movivo.security.access-links="revocable-v1" \
      br.com.movivo.security.health-cipher="versioned-v1" \
      br.com.movivo.security.sensitive-content="encrypted-v1" \
      org.opencontainers.image.source="https://github.com/movivo-hub/movivo" \
      org.opencontainers.image.revision="${MOVIVO_REVISION}"
ENV NODE_ENV=production \
    TZ=America/Sao_Paulo \
    MALLOC_ARENA_MAX=2 \
    MOVIVO_REVISION=${MOVIVO_REVISION}
RUN apt-get update \
 && apt-get install -y --no-install-recommends tini \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY --from=prod --chown=node:node /app/node_modules ./node_modules
COPY --from=prod --chown=node:node /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=build --chown=node:node /app/packages/shared/package.json ./packages/shared/
COPY --from=build --chown=node:node /app/packages/shared/dist ./packages/shared/dist
COPY --from=prod --chown=node:node /app/apps/api/node_modules ./apps/api/node_modules
COPY --from=build --chown=node:node /app/apps/api/package.json ./apps/api/
COPY --from=build --chown=node:node /app/apps/api/dist ./apps/api/dist
COPY --from=build --chown=node:node /app/apps/api/drizzle ./apps/api/drizzle
COPY --from=build --chown=node:node /app/apps/api/assets ./apps/api/assets

WORKDIR /app/apps/api
RUN mkdir -p uploads/avatars && chown -R node:node uploads

USER node
EXPOSE 3001

HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.API_PORT||3001)+'/'+(process.env.API_GLOBAL_PREFIX||'api/v1')+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "--enable-source-maps", "dist/main.js"]
