# syntax=docker/dockerfile:1
FROM node:22-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci

# Etapa de compilación. También se usa (target: builder) para ejecutar las migraciones.
FROM node:22-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# Valores solo para compilar: las variables reales llegan en tiempo de ejecución.
ENV DATABASE_URL=postgres://build:build@localhost:5432/build \
    BETTER_AUTH_SECRET=build-time-placeholder-not-a-real-secret-000 \
    BETTER_AUTH_URL=http://localhost:3000 \
    ENCRYPTION_KEY=YnVpbGQtdGltZS1wbGFjZWhvbGRlci0zMi1ieXRlcyE \
    NEXT_TELEMETRY_DISABLED=1
# El repo no tiene carpeta public/ y la etapa final la copia: crearla vacía para que el build no falle.
RUN mkdir -p public && npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
# .data/ guarda la GitHub App creada con un clic (cifrada): el usuario app debe poder escribir ahí.
RUN addgroup -S app && adduser -S app -G app \
    && mkdir -p /app/.data && chown app:app /app/.data
COPY --from=builder --chown=app:app /app/.next/standalone ./
COPY --from=builder --chown=app:app /app/.next/static ./.next/static
COPY --from=builder --chown=app:app /app/public ./public
USER app
EXPOSE 3000
CMD ["node", "server.js"]
