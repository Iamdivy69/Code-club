FROM node:24-bookworm-slim AS workspaces
WORKDIR /app
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY shared/package.json ./shared/
RUN npm ci --no-audit --no-fund

FROM workspaces AS api
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates openssl \
    && rm -rf /var/lib/apt/lists/*
COPY shared ./shared
COPY backend ./backend
RUN npm run db:generate && npm run build -w @codeclub/backend
# Tooling is copied after the build so editing it does not invalidate the compile layer.
COPY scripts/catalogue-publish.mts ./scripts/
WORKDIR /app/backend
USER node
EXPOSE 5010
CMD ["node", "dist/index.js"]

FROM workspaces AS frontend-build
ARG VITE_FEEDBACK_URL=""
ENV VITE_FEEDBACK_URL=$VITE_FEEDBACK_URL
COPY frontend ./frontend
COPY shared ./shared
RUN npm run build -w @codeclub/frontend

FROM nginxinc/nginx-unprivileged:1.28-alpine AS web
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=frontend-build /app/frontend/dist /usr/share/nginx/html
EXPOSE 3010
