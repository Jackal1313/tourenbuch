# Tourenbuch – Produktions-Image (Next.js standalone), multi-stage.
# Build:  docker build -t tourenbuch .
# Run:    docker run -p 3000:3000 --env-file .env.production tourenbuch
# Migrationen laufen separat, nicht beim Containerstart:
#   - von Hand:  npm run db:migrate (gegen DATABASE_URL)
#   - im Stack:  Ziel "migrator" (docker build --target migrator), laeuft einmalig und beendet sich
#                (deploy/homeserver/docker-compose.yml, Dienst "migrate").

FROM node:24-alpine AS base
RUN apk add --no-cache libc6-compat
WORKDIR /app

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm run build

# Einmaliger Migrations-Job (Image getrennt vom schlanken Runtime-Image; braucht tsx + drizzle).
# Start: node_modules/.bin/tsx scripts/migrate.ts  (liest DATABASE_URL_MIGRATE bzw. DATABASE_URL aus der Umgebung)
FROM base AS migrator
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY drizzle ./drizzle
COPY scripts/migrate.ts ./scripts/migrate.ts
USER node
CMD ["node_modules/.bin/tsx", "scripts/migrate.ts"]

FROM base AS runner
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0
RUN addgroup -S -g 1001 nodejs && adduser -S -u 1001 -G nodejs nextjs
COPY --from=builder /app/public ./public
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
USER nextjs
EXPOSE 3000
CMD ["node", "server.js"]
