# Contribuir a MyOficina

¡Gracias por tu interés! / Thanks for your interest! (English below)

## Antes de tu primer pull request
- Firma el [CLA](CLA.md): el bot te lo pedirá en el PR; basta con comentar la frase que indica.
- Abre primero un issue si el cambio es grande, para acordar el enfoque.

## Entorno local (sin instalar Postgres)
```bash
cp .env.example .env        # y pon BETTER_AUTH_SECRET y ENCRYPTION_KEY aleatorios
npm install
npm run db:migrate          # crea la BD local en .data/ (PGlite)
npm run dev                 # http://localhost:3000
```

## Antes de enviar
```bash
npm run lint && npm run typecheck && npm test && npm run build
```
- Cambiaste `src/db/*-schema.ts` → `npm run db:generate` y commitea la migración de `drizzle/`.
- Ningún texto visible va escrito directamente en un componente: añade la clave en
  `src/i18n/dictionaries/es.ts` **y** en `en.ts` (el build falla si falta en inglés).
- Toda dependencia nueva debe tener licencia compatible con AGPL-3.0 (MIT, Apache-2.0, BSD, ISC…).

---

## English
1. Sign the [CLA](CLA.md) (the bot will ask on your PR).
2. Local setup: copy `.env.example` to `.env`, then `npm install`, `npm run db:migrate`, `npm run dev`.
3. Before pushing: `npm run lint && npm run typecheck && npm test && npm run build`.
4. Every user-facing string goes through `src/i18n/dictionaries/` (both `es.ts` and `en.ts`).

## Probar herramientas MCP en local
```bash
npm run mcp:dev    # servidor MCP de prueba en http://127.0.0.1:4100/mcp (sumar, crear_nota, listar_notas)
```
Añade `MYOFICINA_MCP_TRUSTED_ORIGINS=http://127.0.0.1:4100` a tu `.env` (y reinicia `npm run dev`); sin eso la
app lo bloquea a propósito (protección SSRF). Después, en MCP, añade `http://127.0.0.1:4100/mcp`, vincúlalo a un
agente demo y escribe en el chat `/local__crear_nota {"texto":"hola"}` para ver la petición de permiso.
