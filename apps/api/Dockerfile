# Build from the repo root: docker build -f apps/api/Dockerfile .
FROM node:22-alpine AS build
RUN corepack enable
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile --filter @taskflow/api... \
 && pnpm --filter @taskflow/shared build \
 && pnpm --filter @taskflow/api build \
 && pnpm deploy --filter @taskflow/api --prod --legacy /out \
 && cp -r apps/api/dist apps/api/prisma /out/ \
 && cd /out && ./node_modules/.bin/prisma generate

FROM node:22-alpine
WORKDIR /app
COPY --from=build /out .
ENV NODE_ENV=production PORT=4000
EXPOSE 4000
# The pinned Prisma CLI is a production dependency, so this never downloads another version.
CMD ["sh", "-c", "./node_modules/.bin/prisma migrate deploy && node dist/main.js"]
