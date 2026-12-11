# Build context: repository root (pharmaflow/). See docker-compose.yml.
FROM node:22-alpine AS build
RUN apk add --no-cache openssl
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared packages/shared
RUN npm ci --workspace @pharmaflow/api --workspace @pharmaflow/shared --include-workspace-root
COPY apps/api apps/api
RUN npm run build -w @pharmaflow/api

FROM node:22-alpine
RUN apk add --no-cache openssl
WORKDIR /app
ENV NODE_ENV=production
# shortcut: dev dependencies stay in the image so `prisma migrate deploy` and the dev seed can run; prune them once migrations run from CI.
COPY --from=build /app /app
WORKDIR /app/apps/api
USER node
EXPOSE 4000
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/main.js"]
