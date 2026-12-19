# syntax=docker/dockerfile:1.7
# Sede de Bebidas — single SvelteKit app (admin + caja, host-routed in
# hooks.server.ts), adapter-node. Build context: repo root.

FROM node:20-bookworm-slim AS deps
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@9.0.0 --activate
WORKDIR /app
COPY pnpm-workspace.yaml pnpm-lock.yaml package.json .npmrc ./
COPY apps/erp-frontend/package.json ./apps/erp-frontend/package.json
RUN pnpm install --frozen-lockfile

FROM node:20-bookworm-slim AS builder
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
RUN corepack enable && corepack prepare pnpm@9.0.0 --activate
WORKDIR /app
COPY --from=deps /app ./
COPY . .
RUN pnpm --filter erp-frontend build
RUN pnpm prune --prod

FROM node:20-bookworm-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV NODE_OPTIONS=--max-old-space-size=384
# Two hostnames (admin./caja.) share this one deploy — no fixed ORIGIN.
# adapter-node derives origin/CSRF-check from Traefik's forwarded headers instead.
ENV PROTOCOL_HEADER=x-forwarded-proto
ENV HOST_HEADER=x-forwarded-host
# Receipt scans send up to 9 MB base64 payloads; individual routes enforce tighter caps (4 KB–9 MB).
ENV BODY_SIZE_LIMIT=10M
RUN groupadd --system --gid 1001 nodejs \
 && useradd --system --uid 1001 --gid nodejs nodejs
# pnpm workspaces symlink each package's deps into ITS OWN node_modules (not
# just root) — Node's resolution walks up from build/index.js, so the whole
# workspace layout (root + apps/erp-frontend node_modules) has to survive,
# not just a cherry-picked ./node_modules.
COPY --from=builder --chown=nodejs:nodejs /app ./
USER nodejs
EXPOSE 3000
CMD ["node", "apps/erp-frontend/build/index.js"]
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/').then(r=>process.exit(0)).catch(()=>process.exit(1))"
