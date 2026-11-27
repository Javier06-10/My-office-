# MyOficina

**Tu oficina por departamentos, con equipos de agentes IA.** Crea departamentos (Programación, Vídeo,
Marketing…), añade equipos de agentes preconfigurados y hazlos más profesionales con skills y herramientas
(MCP). Open source bajo AGPL-3.0.

*Your office, organized by departments, staffed by AI agent teams. Open source (AGPL-3.0).*

> Estado: **MVP (fase 5)**: oficina visual en vivo; departamento de Programación que trabaja en tu repo dentro de un sandbox y propone pull requests (GitHub App); agentes con chat, skills y MCP con aprobación humana. Plan completo en [docs/plan.md](docs/plan.md).

## Probarlo en local
```bash
cp .env.example .env      # pon BETTER_AUTH_SECRET y ENCRYPTION_KEY aleatorios
npm install
npm run db:migrate        # BD local embebida (PGlite), sin instalar Postgres
npm run dev               # http://localhost:3000
```

## Auto-alojarlo (Docker)
```bash
cp .env.example .env      # define BETTER_AUTH_SECRET, ENCRYPTION_KEY y, si quieres, POSTGRES_PASSWORD
docker compose up -d      # Postgres + migraciones + app en http://localhost:3000
```

## Stack
Next.js 16 · TypeScript · PostgreSQL + Drizzle · Better Auth (organizaciones) · Tailwind · i18n nativo ES/EN.

## Contribuir
Lee [CONTRIBUTING.md](CONTRIBUTING.md). Las contribuciones externas requieren firmar el [CLA](CLA.md).

## Licencia
[AGPL-3.0](LICENSE). Si ofreces MyOficina modificada como servicio, debes publicar tus cambios.
