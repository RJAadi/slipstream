# Multi-stage build for Slipstream

# Build stage
FROM node:24-alpine AS builder

WORKDIR /build

# Copy package files
COPY package.json package-lock.json ./
COPY shared/package.json ./shared/
COPY server/package.json ./server/
COPY web/package.json ./web/

# Install all dependencies
RUN npm ci

# Copy source code
COPY . .

# Build the web if it exists, otherwise continue without it
RUN npm run build:web || true

# Build the server (always required)
RUN npm run build:server

# Ensure server/public exists (even if empty) for the COPY step
RUN mkdir -p server/public

# Prune dev dependencies
RUN npm prune --omit=dev

# Runtime stage
FROM node:24-alpine

# Create data directory with correct ownership before switching to node user
RUN mkdir -p /data && chown -R node:node /data

# Switch to node user
USER node
WORKDIR /app

# Copy production dependencies
COPY --chown=node:node --from=builder /build/node_modules ./node_modules
COPY --chown=node:node --from=builder /build/package.json ./

# Copy built artifacts
COPY --chown=node:node --from=builder /build/server/dist ./server/dist
COPY --chown=node:node --from=builder /build/server/public ./server/public

# Environment defaults
ENV HOST=0.0.0.0 \
    PORT=4780 \
    DATA_DIR=/data \
    NODE_ENV=production

# Data volume
VOLUME /data

# Expose port
EXPOSE 4780

# Health check
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD wget -qO- http://127.0.0.1:4780/api/health || exit 1

# Start the server
CMD ["node", "server/dist/main.js"]
