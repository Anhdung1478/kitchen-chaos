# syntax=docker/dockerfile:1
# Kitchen Chaos production images, built by docker-compose.prod.yml:
#   target "runtime": the game server (Express + Socket.IO on one port), which also serves the
#                     built web app. Only what it needs to run.
#   target "migrate": the Prisma CLI, run once before the server to apply migrations.
# No secret is baked in: DATABASE_URL and the rest come from the environment at run time.

ARG NODE_IMAGE=node:24-bookworm-slim

# Prisma's schema engine (migrations) looks for OpenSSL; the server itself does not need it.
FROM ${NODE_IMAGE} AS node-openssl
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl \
    && rm -rf /var/lib/apt/lists/*

FROM node-openssl AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0 \
    CI=true
RUN corepack enable
WORKDIR /app

# The workspace manifests, the lockfile and what the root postinstall needs (prisma generate), so
# the install layers are reused until one of them changes.
FROM base AS manifests
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# pnpm at the exact version of package.json's packageManager field.
RUN corepack install
COPY apps/server/package.json apps/server/
COPY apps/web/package.json apps/web/
COPY packages/game-content/package.json packages/game-content/
COPY packages/game-core/package.json packages/game-core/
COPY packages/game-renderer/package.json packages/game-renderer/
COPY packages/shared/package.json packages/shared/
COPY scripts/postinstall.mjs scripts/
COPY prisma.config.ts ./
COPY prisma prisma

# Builds the web app. NODE_ENV=production is set here, so no .env file (none is in the build
# context anyway) can turn it into a development build; the check fails the build if it did.
FROM manifests AS web
RUN --mount=type=cache,id=kc-pnpm-store,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir /pnpm-store
COPY . .
ENV NODE_ENV=production
RUN pnpm --filter @kc/web build && node scripts/check-web-bundle.mjs apps/web/dist

# The root's dependencies: the Prisma CLI for migrations. The root postinstall also generates the
# Prisma client the server imports.
FROM manifests AS root-deps
RUN --mount=type=cache,id=kc-pnpm-store,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir /pnpm-store --filter kitchen-chaos

# The server and its workspace packages with their dependencies (tsx runs the TypeScript sources).
FROM manifests AS server-deps
RUN --mount=type=cache,id=kc-pnpm-store,target=/pnpm-store \
    pnpm install --frozen-lockfile --store-dir /pnpm-store --filter "@kc/server..."

FROM node-openssl AS migrate
ENV NODE_ENV=production \
    CHECKPOINT_DISABLE=1 \
    PRISMA_HIDE_UPDATE_MESSAGE=1
WORKDIR /app
COPY --from=root-deps /app/package.json /app/prisma.config.ts ./
COPY --from=root-deps /app/prisma ./prisma
COPY --from=root-deps /app/node_modules ./node_modules
USER node
# Applies pending migrations and exits: 0 when the database is up to date, non-zero on failure.
CMD ["node", "node_modules/prisma/build/index.js", "migrate", "deploy"]

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    PORT=8080 \
    WEB_DIST_DIR=/app/apps/web/dist
WORKDIR /app
# Owned by root and read-only to the server's user.
COPY --from=server-deps /app/node_modules ./node_modules
COPY --from=server-deps /app/apps/server/node_modules ./apps/server/node_modules
COPY --from=server-deps /app/packages/shared/node_modules ./packages/shared/node_modules
COPY --from=server-deps /app/packages/game-core/node_modules ./packages/game-core/node_modules
COPY --from=server-deps /app/packages/game-content/node_modules ./packages/game-content/node_modules
COPY --from=root-deps /app/apps/server/src/generated ./apps/server/src/generated
COPY package.json tsconfig.base.json ./
COPY apps/server/package.json apps/server/tsconfig.json ./apps/server/
COPY apps/server/src ./apps/server/src
COPY packages/shared/package.json ./packages/shared/
COPY packages/shared/src ./packages/shared/src
COPY packages/game-core/package.json ./packages/game-core/
COPY packages/game-core/src ./packages/game-core/src
COPY packages/game-content/package.json ./packages/game-content/
COPY packages/game-content/src ./packages/game-content/src
COPY --from=web /app/apps/web/dist ./apps/web/dist
USER node
WORKDIR /app/apps/server
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
# Node itself is the process (PID 1, or under the compose file's init): it receives SIGTERM and
# shuts down cleanly. Not through pnpm or a shell, which would not pass the signal on.
CMD ["node", "--import", "tsx", "src/server.ts"]
