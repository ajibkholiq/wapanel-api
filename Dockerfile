# Node 20 WAJIB
FROM node:22-slim

# Install build tools (penting untuk better-sqlite3)
RUN apt-get update && apt-get install -y \
    python3 \
    make \
    g++ \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Copy dependency files
COPY package*.json ./

# Install production dependencies
RUN npm install --omit=dev

# Copy source code
COPY . .
ENV NODE_ENV=production
ENV PORT=5000

EXPOSE 5000

VOLUME ["/app/data", "/app/sessions"]

CMD ["node", "server.js"]
