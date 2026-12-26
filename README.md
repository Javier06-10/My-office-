# MyOficina

**Tu oficina por departamentos, con equipos de agentes IA.** Crea departamentos (Programación, Vídeo,
Marketing…), añade equipos de agentes preconfigurados y hazlos más profesionales con skills y herramientas
(MCP). Open source bajo AGPL-3.0.

*Your office, organized by departments, staffed by AI agent teams. Open source (AGPL-3.0).*

> Estado: **MVP ampliado (fase 5 + extras)**, uso auto-alojado. Ya incluye:
> - Oficina visual en vivo por departamentos, organigrama y equipos por categoría (programación, marketing…).
> - Chat con cada agente: adjuntos (imágenes, PDF, texto), memoria entre conversaciones, conocimiento fijo y
>   conversión de una charla en tarea para un equipo.
> - Tareas de equipo con plan aprobado por ti, espacio de trabajo en sandbox y pull requests (GitHub App).
> - **Conectores** (Notion, Linear, Stripe, GitHub, Exa…) por equipo, con inicio de sesión OAuth o clave.
> - Autonomía controlada: los agentes leen solos y piden permiso para escribir; borrar o mover dinero pide
>   permiso **siempre**.
> - **Presidencia**: juntas de decisión con los equipos y gestión de la oficina (conectores, repos, tareas).
>
> - Consumo y costes estimados por agente y equipo, con **límite mensual de gasto** que pausa a los agentes.
> - Tareas programadas y avisos en Slack, Discord o webhooks.
>
> Pendiente: la versión alojada (fase 6: planes, créditos y cobro). Plan completo en [docs/plan.md](docs/plan.md).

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
