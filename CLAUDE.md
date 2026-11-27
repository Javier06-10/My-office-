# My Oficina — contexto del proyecto

Oficina virtual open source con equipos de agentes IA por departamento. Idioma del proyecto: español.
Plan vivo: `docs/plan.md` (decisiones, arquitectura, fases, pendientes). Leerlo antes de proponer cambios de diseño.

## Decisiones fijas
- Stack: Next.js + TypeScript + PostgreSQL (Drizzle). Proveedores de modelos vía Vercel AI SDK; herramientas vía MCP.
- Open-core: auto-alojable con claves propias + versión alojada de pago.
- MVP: departamento Programación + oficina visual completa (PixiJS); proveedores Anthropic + OpenAI.
- Bilingüe ES/EN con i18n nativo (`src/i18n/`): ningún texto visible sin clave en `es.ts` Y `en.ts`.
- El PR del equipo de Programación pide aprobación por defecto (configurable por proyecto).
- Contribuciones externas exigen CLA.
- Arte de la oficina: original o con licencia compatible; nunca copiar el aspecto de un juego o app existente.
- Licencia AGPL-3.0 (`LICENSE`, texto oficial; no editarlo). Toda dependencia nueva debe ser compatible con AGPL.

## Reglas
- Las claves de proveedor nunca llegan al navegador y se guardan cifradas.
- El código que generan los agentes solo se ejecuta en sandbox, nunca en el servidor de la app.
- Commits: poner en stage archivos concretos, no `git add -A` a ciegas.

## Build y gotchas (Next 16)
- Verificar: `npm run lint && npm run typecheck && npm test && npm run build`, mirando el EXIT CODE.
- Next 16 difiere de lo conocido: leer `node_modules/next/dist/docs/` antes de usar APIs (ver `AGENTS.md`).
  `middleware` ahora es `src/proxy.ts`; `cacheComponents` activo → leer cookies/cabeceras/sesión SOLO dentro
  de un `<Suspense>` (si no, error de build).
- BD: `DATABASE_URL=pglite://...` (dev sin Postgres) o `postgres://...`. PGlite va en `serverExternalPackages`
  (empaquetado rompe su .wasm). Cambio de esquema → `npm run db:generate` + commitear `drizzle/`.
- `src/db/auth-schema.ts` replica las tablas de Better Auth a mano: al actualizar better-auth o añadir un
  plugin, comparar con `getAuthTables()` antes de migrar.
