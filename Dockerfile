# syntax=docker/dockerfile:1
# icebreaker: one small node server that hands out the game and runs the games between two devices.

# ---- stage 1: the gate. a red type check or test stops the build, so it never deploys ----
FROM node:24-slim AS build
WORKDIR /src
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run check
RUN npm run build

# ---- stage 2: runtime. the bundle has no dependencies left, so nothing else is copied ----
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /src/dist ./dist
COPY --from=build /src/package.json ./package.json
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=4s --start-period=5s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:8080/healthz').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "dist/server/main.js"]
