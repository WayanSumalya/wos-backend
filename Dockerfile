# Dockerfile
FROM node:20-alpine

WORKDIR /app

# Install deps first (layer cache)
COPY package*.json ./
RUN npm ci --only=production

# Copy source
COPY src ./src

# Create uploads dir
RUN mkdir -p /app/uploads

# Run migration + start
CMD ["sh", "-c", "node src/utils/migrate.js && node src/utils/seed.js && node src/server.js"]

EXPOSE 3001
