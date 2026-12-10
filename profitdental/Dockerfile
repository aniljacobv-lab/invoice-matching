# ProfitDental as one container: the API serves the screens too. Build from this folder:
#   docker build -t profitdental .        (or: gcloud run deploy profitdental --source .)

# ---- build the screens and the API ----
FROM node:22-slim AS build
WORKDIR /app
COPY api/package*.json api/
COPY web/package*.json web/
RUN npm --prefix api ci && npm --prefix web ci
COPY api api
COPY web web
RUN npm --prefix web run build && npm --prefix api run build

# ---- what runs ----
FROM node:22-slim
WORKDIR /app/api
ENV NODE_ENV=production
# only used when Spanner is not configured; a container's disk does not outlive it
ENV PROFITDENTAL_DATA_DIR=/tmp/profitdental
COPY api/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY --from=build /app/api/dist ./dist
COPY --from=build /app/web/dist ../web/dist
USER node
# Cloud Run sets PORT; elsewhere the server listens on 3002
CMD ["node", "dist/server.js"]
