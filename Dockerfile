# TapGrow - single Node process serving the built SPA and the API.
# Free-tier friendly: no native modules (SQLite comes from node:sqlite), no build tools at runtime.
FROM node:22-slim AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build

FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/web/dist ./web/dist
COPY --from=build /app/db ./db
COPY --from=build /app/server ./server
EXPOSE 8787
# The server migrates and seeds on boot, so an ephemeral disk still comes up with demo data.
CMD ["node", "dist/server.cjs"]
