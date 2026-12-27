# --- Build the React frontend ---
FROM node:22-alpine AS client-build
WORKDIR /app/client
COPY client/package.json client/package-lock.json ./
RUN npm ci
COPY client ./
RUN npm run build

# --- Runtime: Express API + built React app ---
FROM node:22-alpine

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY server ./server
COPY scripts ./scripts
COPY docs ./docs
COPY --from=client-build /app/client/dist ./client/dist

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV TRUST_PROXY=true
ENV DATA_DIR=/app/data
ENV DATA_SOURCE=mongodb
ENV PORT=10000
VOLUME ["/app/data"]

RUN mkdir -p /app/data && chown -R node:node /app
USER node

EXPOSE 10000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 10000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/index.js"]
