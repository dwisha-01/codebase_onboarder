# API image: Node 22 + git (for cloning). Runs the TypeScript sources with tsx, as in development.
# Build from the repository root:  docker build -f docker/api.Dockerfile -t onboarder-api .
# Builds on x86-64 and on Arm64 (such as Oracle Cloud's Ampere servers): the native packages ship
# prebuilt binaries for both, and the compilers below are only a fallback for better-sqlite3.

FROM node:22-bookworm-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /app

FROM base AS deps
# Only used if better-sqlite3 has no prebuilt binary for this platform; not in the final image.
RUN apt-get update \
  && apt-get install -y --no-install-recommends python3 make g++ \
  && rm -rf /var/lib/apt/lists/*
# Manifests first, so dependency installs are cached until a package.json or the lockfile changes.
# Every workspace manifest is copied so the lockfile matches; --filter installs only the API's.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mobile/package.json apps/mobile/
COPY packages/shared/package.json packages/shared/
COPY packages/diagrams/package.json packages/diagrams/
RUN pnpm install --frozen-lockfile --prod --filter "@onboarder/api..."

FROM base AS runtime
# git clones repositories; ca-certificates for HTTPS to GitHub and Hugging Face. No compilers.
RUN apt-get update \
  && apt-get install -y --no-install-recommends git ca-certificates \
  && rm -rf /var/lib/apt/lists/*
COPY --from=deps /app /app
COPY packages/shared packages/shared
COPY apps/api apps/api
COPY demo/sample-repo demo/sample-repo
RUN rm -rf apps/api/test \
  && mkdir -p /data && chown -R node:node /data

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3001 \
    DATA_DIR=/data \
    MODEL_CACHE_DIR=/data/models \
    DEMO_REPO_DIR=/app/demo/sample-repo \
    MODELS_DOWNLOAD_COMMAND="docker compose run --rm api node --import tsx scripts/download-models.ts"
VOLUME ["/data"]
EXPOSE 3001
USER node
WORKDIR /app/apps/api

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3001) + '/healthz').then(r => process.exit(r.ok ? 0 : 1), () => process.exit(1))"

# Download models into the volume (once):  docker compose run --rm api node --import tsx scripts/download-models.ts
CMD ["node", "--import", "tsx", "src/server.ts"]
