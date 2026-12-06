# Production Dockerfile for SmartFace Node.js API Gateway
FROM node:22-alpine

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=5000

COPY package*.json .npmrc ./
RUN npm install --omit=dev --no-audit --no-fund

COPY src ./src
COPY public ./public

EXPOSE 5000

CMD ["node", "src/server.js"]
