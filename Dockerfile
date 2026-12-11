# syntax=docker/dockerfile:1

# ---- Build: install, test, build the client ----
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --no-audit --no-fund
COPY . .
# The tests include the server over real sockets and short simulations. docs/reference/ is not in the
# build context (.dockerignore): the sprite step uses the committed cast grids.
RUN npm test && npm run build
# The commit for /health: from the .git files the build context lets through (HEAD and the refs),
# or from this argument when there are none.
ARG BUILD_COMMIT=
RUN BUILD_COMMIT="$BUILD_COMMIT" node --experimental-strip-types --no-warnings scripts/write-build-info.ts

# ---- Run: the server with its production dependencies and the built client ----
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8090 \
    LOG_DIR=/data
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY server/package.json server/
COPY client/package.json client/
RUN npm ci --omit=dev --no-audit --no-fund && npm cache clean --force
COPY shared/src shared/src
COPY server/src server/src
# The games: the server reads games/*/server.ts at start (their browser parts are in client/dist).
COPY games games
COPY --from=build /app/client/dist client/dist
COPY --from=build /app/build.json build.json
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME ["/data"]
EXPOSE 8090
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/health" || exit 1
CMD ["node", "--experimental-strip-types", "--no-warnings", "server/src/main.ts"]
