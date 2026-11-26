# =============================================================================
# Multi-stage Dockerfile for the Node.js app
#
# Stage 1 (deps):    install production dependencies only
# Stage 2 (runtime): copy deps + source into a clean image, run as non-root
#
# Multi-stage keeps the final image small: no npm cache, no dev dependencies,
# no build tooling.
# =============================================================================

# ---------- Stage 1: install production dependencies ----------
FROM node:18-alpine AS deps

WORKDIR /app

# Copy only the manifests first so Docker can cache this layer.
# Dependencies are reinstalled only when package*.json changes, not on every code change.
COPY app/package*.json ./

# npm ci = clean, reproducible install from package-lock.json.
# --omit=dev skips jest, supertest, nodemon, eslint.
RUN npm ci --omit=dev && npm cache clean --force


# ---------- Stage 2: minimal runtime image ----------
FROM node:18-alpine AS runtime

# Run in production mode (Express disables verbose errors, some libs optimize).
ENV NODE_ENV=production \
    PORT=3000

WORKDIR /app

# Copy installed dependencies from the deps stage.
COPY --from=deps --chown=node:node /app/node_modules ./node_modules

# Copy application source (tests and dev files are excluded via .dockerignore).
COPY --chown=node:node app/ ./

# Security: drop root privileges. The official node image ships a "node" user (uid 1000).
USER node

# Document the port the app listens on.
EXPOSE 3000

# Container-level health check (used by docker / docker-compose; K8s uses its own probes).
# Uses BusyBox wget, which is already in alpine, so nothing extra is installed.
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -qO- http://localhost:3000/health || exit 1

# Start the app directly with node (not npm) so SIGTERM reaches the process
# and the graceful shutdown handler in index.js runs.
CMD ["node", "index.js"]
