# Production image for BOTH apps (API and batch). Same image, different command:
#   API   (default): node dist/apps/nestar-api/main
#   batch:           node dist/apps/nestar-batch/main
# Build:  docker build -t sme-backend .
ARG NODE_VERSION=25.4.0

# 1) production packages only (installed at build time)
FROM node:${NODE_VERSION}-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force

# 2) full install + compile both apps
FROM node:${NODE_VERSION}-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npx nest build nestar-api && npx nest build nestar-batch && npx tsc -p tsconfig.seed.json

# 3) small final image: prod packages + compiled code, runs as the non-root "node" user
FROM node:${NODE_VERSION}-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
COPY --chown=node:node scripts/healthcheck.js ./healthcheck.js
# the API serves old images from ./uploads: mount a volume here
RUN mkdir -p uploads && chown node:node uploads
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "healthcheck.js"]
CMD ["node", "dist/apps/nestar-api/main"]
