FROM node:24.18.0-bookworm-slim

WORKDIR /app
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3013

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund \
    && npm cache clean --force \
    && install -d -m 0750 -o node -g node /app/data

COPY backend ./backend
COPY frontend ./frontend
COPY design-assets/leaderboard/*.glb ./design-assets/leaderboard/

USER node
EXPOSE 3013
HEALTHCHECK --interval=15s --timeout=5s --start-period=5s --retries=3 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/state', { signal: AbortSignal.timeout(3500) }).then(response => process.exit(response.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "backend/server.mjs"]
