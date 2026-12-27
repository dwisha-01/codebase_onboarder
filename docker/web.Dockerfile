# Web image: production build of the React app, served by nginx, which also forwards /api and
# /healthz to the API container. Build from the repository root:
#   docker build -f docker/web.Dockerfile -t onboarder-web .
# To serve the web app separately from the API, pass --build-arg VITE_API_BASE_URL=https://api.example.com

FROM node:22-bookworm-slim AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable
WORKDIR /app
# Every workspace manifest is copied so the lockfile matches; --filter installs only the web app's.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY apps/mobile/package.json apps/mobile/
COPY packages/shared/package.json packages/shared/
COPY packages/diagrams/package.json packages/diagrams/
RUN pnpm install --frozen-lockfile --filter "@onboarder/web..."
COPY tsconfig.base.json ./
COPY packages/shared packages/shared
COPY packages/diagrams packages/diagrams
COPY apps/web apps/web
ARG VITE_API_BASE_URL=""
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL
RUN pnpm --filter @onboarder/web build

FROM nginx:1.29-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -qO /dev/null http://127.0.0.1/ || exit 1
