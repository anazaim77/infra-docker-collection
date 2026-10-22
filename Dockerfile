# syntax=docker/dockerfile:1
# Strapi 5 production image (multi-stage). Registry/tag convention for M1.3: ghcr.io/<owner>/cms:<env>-<sha>.

FROM node:22-alpine AS build
WORKDIR /app
ENV CI=true
# NODE_ENV=production must NOT be set before npm ci (devDependencies are needed for the admin build).
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ENV NODE_ENV=production
RUN npm run build && npm prune --omit=dev

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build --chown=node:node /app ./
RUN mkdir -p public/uploads && chown node:node public/uploads
USER node
EXPOSE 1337
HEALTHCHECK --interval=30s --timeout=10s --start-period=40s --retries=3 \
  CMD wget -q --spider http://127.0.0.1:1337/_health || exit 1
CMD ["npm", "run", "start"]
