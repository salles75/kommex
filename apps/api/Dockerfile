FROM node:22.19-alpine AS build
RUN corepack enable && corepack prepare pnpm@10.15.1 --activate \
    && apk add --no-cache python3 make g++
WORKDIR /workspace
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN pnpm install --frozen-lockfile
COPY packages/contracts packages/contracts
COPY apps/api apps/api
RUN rm -rf apps/api/dist apps/api/tsconfig.tsbuildinfo \
    && pnpm --filter @kommex/contracts build \
    && pnpm --filter @kommex/api build \
    && pnpm --filter @kommex/api deploy --prod --legacy /production/api

FROM node:22.19-alpine
ARG KOMMEX_VERSION=0.1.0
ENV NODE_ENV=production
ENV KOMMEX_VERSION=$KOMMEX_VERSION
RUN addgroup -S kommex && adduser -S -G kommex -u 10001 kommex
WORKDIR /app
COPY --from=build --chown=kommex:kommex /production/api ./
USER kommex
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/actuator/health >/dev/null || exit 1
CMD ["node", "dist/main.js"]
