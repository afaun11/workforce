# =====================================================================================================
# WFM Medika — satu image: frontend React (hasil build Vite) + backend Node.js/Express (backend/).
# Dilayani dari SATU port oleh Express:
#   /         -> dist/ (React)
#   /api/*    -> API
#   /health   -> cek kesehatan (HEALTHCHECK & deploy engine)
# Build: docker compose build
# =====================================================================================================

ARG NODE_IMAGE=node:24.11.0-bookworm-slim

# ---- 1. Build frontend ------------------------------------------------------------------------------
FROM ${NODE_IMAGE} AS frontend
WORKDIR /fe
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY index.html vite.config.js tailwind.config.js postcss.config.js ./
COPY public ./public
COPY src ./src
RUN npm run build

# ---- 2. Dependensi backend (produksi saja) -----------------------------------------------------------
FROM ${NODE_IMAGE} AS backend-deps
WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund

# ---- 3. Image akhir ----------------------------------------------------------------------------------
FROM ${NODE_IMAGE}
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    FRONTEND_DIR=/app/dist \
    TZ=Asia/Jakarta
WORKDIR /app/backend
COPY --from=backend-deps /app/backend/node_modules ./node_modules
COPY backend/package.json ./
COPY backend/src ./src
# Skrip ekspor/impor data aplikasi lama (dipakai saat cutover, lihat DEPLOY.md)
COPY backend/scripts ./scripts
COPY --from=frontend /fe/dist /app/dist
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "src/index.js"]
