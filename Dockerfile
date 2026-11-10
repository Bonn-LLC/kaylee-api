# Stage 1: Build dependencies
FROM node:24-slim AS deps
WORKDIR /app

# OpenSSL cần thiết cho Prisma client sinh binary
RUN apt-get update && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*

# Copy package files và prisma schema (đáp ứng script postinstall: prisma generate)
COPY package.json package-lock.json* ./
COPY prisma ./prisma/

RUN npm ci

# Stage 2: Build source
FROM node:24-slim as builder
WORKDIR /app

RUN apt-get update && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Generate Prisma Client & Build TypeScript sang JavaScript
RUN npx prisma generate
RUN npm run build

# Stage 3: Run source
FROM node:24-slim as runner
WORKDIR /app

# Cài openssl ở runner để Prisma kết nối database
RUN apt-get update && apt-get install -y openssl && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production
ENV PORT=4567
ENV HOSTNAME="0.0.0.0"

# Add user bảo mật không chạy quyền root
RUN addgroup --system --gid 1001 nodejs && \
    adduser --system --uid 1001 --ingroup nodejs kaylee-api

COPY --from=builder --chown=kaylee-api:nodejs /app/node_modules ./node_modules
COPY --from=builder --chown=kaylee-api:nodejs /app/dist ./dist
COPY --from=builder --chown=kaylee-api:nodejs /app/prisma ./prisma
COPY --from=builder --chown=kaylee-api:nodejs /app/package.json ./package.json
COPY --from=builder --chown=kaylee-api:nodejs /app/tsconfig.json ./tsconfig.json

USER kaylee-api

EXPOSE 4567

# Chạy migration database, seed data rồi mới start NestJS API
CMD ["sh", "-c", "npx prisma migrate deploy && npx prisma db seed && node dist/main"]
