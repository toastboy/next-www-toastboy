# syntax=docker/dockerfile:1.29

# Node.js major for the runtime image. distroless puts the major in the image
# name rather than the tag, so Renovate can't bump the image itself: it tracks
# this value instead (renovate.json), together with the build image below.
ARG NODE_MAJOR=24

FROM --platform=$BUILDPLATFORM node:24.24.0-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1 \
    npm_config_update_notifier=false \
    npm_config_fund=false

FROM base AS deps
RUN apt-get update && \
    # apt-get install -y --no-install-recommends build-essential ca-certificates openssl && \
    apt-get install -y --no-install-recommends openssl git && \
    rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM deps AS builder
# Not at /: Next.js finds proxy.ts by stripping the project directory from each
# file's path, and with a project directory of "/" that leaves "src/proxy.ts"
# with no leading slash, so it is not recognised and the proxy silently never
# runs (no /_middleware in functions-config-manifest.json).
WORKDIR /app
COPY --from=deps /node_modules ./node_modules
COPY . .
ARG DATABASE_URL
ARG AZURE_TENANT_ID
ARG STORAGE_CLIENT_ID
ARG STORAGE_CLIENT_SECRET
ARG BETTER_AUTH_SECRET
ARG BETTER_AUTH_URL
ARG NEXT_PUBLIC_SITE_URL
ARG CRON_SECRET
ARG AUTH_GOOGLE_CLIENT_ID
ARG AUTH_GOOGLE_CLIENT_SECRET
ARG AUTH_MICROSOFT_CLIENT_ID
ARG AUTH_MICROSOFT_CLIENT_SECRET
ARG SENTRY_AUTH_TOKEN
ARG MAIL_FROM_ADDRESS
ARG MAIL_FROM_NAME
ARG MAIL_GRAPH_CLIENT_ID
ARG MAIL_GRAPH_CLIENT_SECRET
ENV DATABASE_URL=${DATABASE_URL}
ENV AZURE_TENANT_ID=${AZURE_TENANT_ID}
ENV STORAGE_CLIENT_ID=${STORAGE_CLIENT_ID}
ENV STORAGE_CLIENT_SECRET=${STORAGE_CLIENT_SECRET}
ENV BETTER_AUTH_SECRET=${BETTER_AUTH_SECRET}
ENV BETTER_AUTH_URL=${BETTER_AUTH_URL}
ENV NEXT_PUBLIC_SITE_URL=${NEXT_PUBLIC_SITE_URL}
ENV CRON_SECRET=${CRON_SECRET}
ENV AUTH_GOOGLE_CLIENT_ID=${AUTH_GOOGLE_CLIENT_ID}
ENV AUTH_GOOGLE_CLIENT_SECRET=${AUTH_GOOGLE_CLIENT_SECRET}
ENV AUTH_MICROSOFT_CLIENT_ID=${AUTH_MICROSOFT_CLIENT_ID}
ENV AUTH_MICROSOFT_CLIENT_SECRET=${AUTH_MICROSOFT_CLIENT_SECRET}
ENV SENTRY_AUTH_TOKEN=${SENTRY_AUTH_TOKEN}
ENV MAIL_FROM_ADDRESS=${MAIL_FROM_ADDRESS}
ENV MAIL_FROM_NAME=${MAIL_FROM_NAME}
ENV MAIL_GRAPH_CLIENT_ID=${MAIL_GRAPH_CLIENT_ID}
ENV MAIL_GRAPH_CLIENT_SECRET=${MAIL_GRAPH_CLIENT_SECRET}
RUN npm run build

FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev

# Seed stage - includes dev dependencies for running TypeScript seed script
# Usage: op run --env-file ./.env -- docker compose -f docker-compose.prod.yml up --build seeder
FROM deps AS seeder
WORKDIR /app
COPY prisma ./prisma
COPY prisma.config.ts ./
COPY tsconfig.json tsconfig.scripts.json ./
COPY scripts/docker/seeder.sh /usr/local/seeder.sh
RUN chmod +x /usr/local/seeder.sh

ENV NODE_ENV=development
CMD ["/usr/local/seeder.sh"]

# distroless/nodejs is built on the "cc" image, which already bundles glibc,
# libstdc++ and libssl - no apt, no shell, no package manager, and no way to
# create a user, so unlike the previous debian-slim runner: no `apt-get
# install openssl` (already present), no `groupadd`/`useradd` (the :nonroot
# tag ships a built-in uid/gid 65532 - COPY --chown must reference it
# numerically, since that name only resolves via this stage's own
# /etc/passwd, which doesn't define it), and CMD/HEALTHCHECK must use exec
# form (no shell to interpret a string). ENTRYPOINT is preset to `node`, so
# CMD is arguments to node, not the "node" command itself.
FROM --platform=$TARGETPLATFORM gcr.io/distroless/nodejs${NODE_MAJOR}-debian13:nonroot@sha256:b8cec4b2f2126ff7bd034ec9ac207ffb3272667dfdc48376e3b035d3270549ba AS runner
WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000

COPY --from=prod-deps --chown=65532:65532 /node_modules ./node_modules
COPY --from=builder --chown=65532:65532 /app/package.json ./package.json
COPY --from=builder --chown=65532:65532 /app/package-lock.json ./package-lock.json
COPY --from=builder --chown=65532:65532 /app/next.config.mjs ./next.config.mjs
COPY --from=builder --chown=65532:65532 /app/public ./public
COPY --from=builder --chown=65532:65532 /app/.next ./.next
COPY --from=builder --chown=65532:65532 /app/prisma ./prisma
COPY --from=builder --chown=65532:65532 /app/prisma.config.ts ./prisma.config.ts
COPY --from=builder --chown=65532:65532 /app/sentry.edge.config.ts ./sentry.edge.config.ts
COPY --from=builder --chown=65532:65532 /app/sentry.server.config.ts ./sentry.server.config.ts

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
    CMD ["node", "-e", "require('http').get('http://localhost:3000/api/health', (r) => { process.exit(r.statusCode === 200 ? 0 : 1) }).on('error', () => process.exit(1))"]

CMD ["node_modules/next/dist/bin/next", "start"]
