# Minimal deployable realtime sidecar image (Railway/Render/other container host).
FROM oven/bun:1.4.5

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY index.ts ./

ENV NODE_ENV=production
EXPOSE 3003

CMD ["bun", "run", "start"]
