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
- **PGlite = un solo proceso.** Con `npm run dev` abierto NO ejecutar `db:migrate` ni scripts contra
  `.data/`: parar el servidor primero (si no, la BD local queda inconsistente; ya pasó).
- `usePathname()`/`useSearchParams()` en Client Components = dato de la petición: envolver en `<Suspense>`
  o el build falla en rutas con parámetros. Next 16 conserva rutas previas ocultas (`<Activity>`):
  no usar `id` fijos en componentes que pueden convivir dos veces → `useId()`.

## Agentes y proveedores (fase 1)
- AI SDK v7: leer `node_modules/ai/docs/`. NUNCA usar el proveedor global ni modelos como string
  (`model: 'openai/...'` va al Vercel AI Gateway): instanciar `createAnthropic/createOpenAI({ apiKey })`
  por petición en `src/lib/providers/index.ts`.
- Clave: primero la de la organización (cifrada, `provider_credential`), si no la de la plataforma
  (`ANTHROPIC_API_KEY`/`OPENAI_API_KEY`). `ENCRYPTION_KEY` perdida = claves irrecuperables.
- Proveedor `demo` (eco, sin red): activo salvo en producción; sirve para probar sin claves.
- Todo acceso a datos de una organización pasa por `getOrgContext()` y filtra por `organizationId`.
  Las conversaciones son privadas de su usuario. `/api/chat` recibe solo el mensaje nuevo; el historial
  sale de la BD y el id del mensaje del usuario lo pone el servidor.

## Skills y MCP (fase 2)
- Skills = `SKILL.md` (frontmatter `name`/`description` + cuerpo). Al agente solo se le anuncian nombre y
  descripción; el cuerpo lo pide con la herramienta `load_skill` (sin aprobación: solo lectura).
- MCP: SOLO servidores remotos por HTTP (nunca stdio: ejecutaría comandos en el servidor). Toda conexión
  pasa por `openMcpClient` (`guarded-fetch`: bloquea IPs privadas/metadata, DNS rebinding, redirecciones).
  Excepción: `MYOFICINA_MCP_TRUSTED_ORIGINS` (del operador). Cabeceras de auth cifradas.
- Aprobación: por defecto TODA herramienta MCP pide permiso; `read_only_auto` solo relaja si la herramienta
  declara `readOnlyHint` (pista no fiable del servidor). El cliente manda solo `{id, approved}`; se aplican
  sobre la copia guardada en BD (`applyApprovals`), nunca sobre un mensaje del navegador.
- Probar sin claves: el modelo demo ejecuta `/herramienta {json}` (p. ej. `/load_skill nombre`).
- Panel del navegador OCULTO = `requestAnimationFrame` pausado → el contenido en streaming de Next/React se
  queda en «Cargando…». No es un bug de la app: mostrar el panel antes de verificar.

## Equipos y tareas (fase 3)
- Contrato de estados/eventos: `src/lib/office/events.ts` + `docs/eventos.md` (lo consume la fase 4).
  Cambiar el significado de un evento exige v2.
- Orquestador (`src/lib/office/orchestrator.ts`): cada fase es un trabajo de la cola en BD (`job`, `FOR UPDATE
  SKIP LOCKED`); sin reintentos automáticos (los pasos pueden tener efectos). Transiciones con `transition()`
  (condicional al estado actual: una cancelación gana a un paso en curso).
- Worker: en proceso vía `src/instrumentation.ts` (desactivar con `MYOFICINA_WORKER=off`) o `npm run worker`.
  En Vercel/serverless hace falta el worker aparte.
- Eventos en vivo: `GET /api/tasks/<id>/events` (SSE, sondeo de BD 1 s, reanuda con Last-Event-ID).
- Tests de integración con BD real: `pglite://memory://` + migraciones (ver `orchestrator.test.ts`);
  vitest sustituye `server-only` por un módulo vacío.

## Oficina visual (fase 4)
- `src/components/office-map/`: `scene.ts` (PixiJS 8, arte propio dibujado con formas: se puede cambiar por
  sprites sin tocar la lógica), `office-map.tsx` (carga PixiJS solo en el navegador), `office-view.tsx`
  (plano + panel + vista de lista accesible + anuncios aria-live).
- Lógica pura y probada: `src/lib/office/layout.ts` (salas/escritorios), `live-state.ts` (estado por agente a
  partir de eventos; lo usan servidor y navegador), `appearance.ts` (aspecto por defecto estable por id).
- Eventos de toda la organización: `GET /api/office/events` (SSE). Estado inicial: `officeSnapshot()`.
- PixiJS: geometría dibujada una vez, las animaciones solo transforman/muestran piezas. Respeta
  `prefers-reduced-motion`. Destruir siempre tras `init` (`initPromise.then(() => app.destroy(...))`).
- El lienzo no se pinta con el panel del navegador oculto (rAF pausado): para verificar, panel visible.

## Programación, GitHub y sandbox (fase 5)
- GitHub App (docs/github-app.md). La vinculación de una instalación exige `state` firmado + sesión del
  mismo admin + verificación OAuth de que el usuario tiene acceso a esa instalación (`/api/github/setup`).
  Nunca vincular un `installation_id` solo porque llega en la URL.
- Llamadas a GitHub siempre a api.github.com con `ghJson` (sin redirecciones; solo el tarball las sigue).
- Espacio de trabajo SIN estado entre trabajos: cada paso siembra el sandbox con repo@`task.baseSha` +
  `task_change`, y al terminar guarda el diff (`captureWorkspace`). El PR (Git Data API, un commit) sale de
  `task_change`. Por defecto el PR lo abre el usuario (botón); `team.autoPr` lo automatiza.
- Sandbox: `just-bash` (simulado, en proceso, sin red ni disco) o `vercel` (`MYOFICINA_SANDBOX`). La
  herramienta `bash` no pide permiso porque no sale del sandbox. NUNCA ejecutar código de agentes en el host.
- `createBashTool` es ASÍNCRONO (devuelve promesa): esperar antes de pasarlo como herramienta.
- Probar sin claves: el demo ejecuta la primera línea `/herramienta {json}` del mensaje; en tareas, pon el
  comando como encargo (p. ej. `/bash {"command":"echo hola > a.txt"}`).
- GitHub (ampliado): «Continuar con GitHub» (Better Auth, OAuth de la App, tokens cifrados), varias
  instalaciones por organización (`github_installation` PK org+installation) y `team.githubInstallationId`.
  Importar repo = verificar con el token del USUARIO instalación y repo antes de vincular.
- MCP de GitHub en tareas (`src/lib/github/mcp.ts`): solo lectura doble (cabecera + token de lectura limitado
  al repo). Sin verificar contra GitHub real si acepta tokens de instalación (cae al token del usuario).
- Oficina viva: el movimiento puro está en `office-map/motion.ts` (probado); la escena solo lo pinta.
- Oficina realista: cada agente sentado en su puesto (silla, escritorio, PC con pantalla visible: código en
  equipos de código). Solo se levanta para reuniones, para pasar trabajo y, rara vez (3–7 min, uno a la vez),
  a por café; nunca en `agent.focus` (modo enfoque, piloto rojo en su mesa).
- Reuniones (`src/lib/office/meetings.ts`, puro y probado): planificación desde `planning` hasta el plan listo
  (mín. 12 s; termina en el acto si la tarea arranca) y cierre de 6 s al completar. `task.status` lleva `teamId`.
- Vista de sala (`/office/rooms/<departmentId>`, `room-view.tsx`): clic en el suelo de una sala del plano.
  Plano grande en modo detallado, "quién hace qué" (`roomData().work`), aprobaciones de plan y de
  herramientas resolubles ahí, actividad y modo autónomo por equipo. Lógica viva compartida: `use-office-live.ts`.
  El plano solo se reconstruye si cambia `sceneKey` (refrescos con datos iguales no parpadean).
- Modo autónomo (`team.autonomous`): plan aprobado solo y PR automático. `team.autoApproveTools` (aparte,
  con aviso) aprueba también herramientas MCP; `bash` del sandbox nunca pide permiso.
- **No correr `next build` con `npm run dev` abierto**: el build escribe en `.next/` (incl. `standalone`) y el
  dev lo vigila → recompila y recarga las páginas en bucle (log: `✓ Compiled in 0ms` + `GET` sin parar). Arreglo:
  parar el dev, borrar `.next` ENTERO (no basta `.next/dev`) y arrancar. Lo mismo si Tailwind no recoge clases
  nuevas (p. ej. variantes `2xl:` que no aparecen en el CSS).
- Iconos: `lucide-react` (ISC). Nada de emojis como iconos. En componentes servidor → cliente se pasa la CLAVE del
  icono (string), no el componente (no es serializable).
- Logotipos de marcas: `<BrandLogo>` + `npm run logos` (`scripts/logos.mts` → `public/logos/`), no iconos sueltos.
- **Instalar dependencias en Windows puede romper el CI**: npm borra del `package-lock.json` entradas opcionales
  que Linux necesita (`@emnapi/*`) y `npm ci` falla con «Missing … from lock file». Antes de subir un lock nuevo:
  `npx -y npm@10 ci --dry-run --ignore-scripts --os=linux --cpu=x64` y revisar que el diff solo añade.

## Presidencia, skills y carga
- `team.presidentManaged` (por defecto sí): la Presidencia sustituye al usuario en plan, pasos fallidos y entrega.
  NO cambia permisos de herramientas ni PR. Preguntas y depuración de respuestas en `direction-rules.ts` (puro) y
  `direction.ts` (llamadas); los cambios de estado, solo en `orchestrator.ts`. Si no responde, decide el usuario:
  nunca se da por aprobado. Máx. `MAX_INTERVENTIONS` correcciones por tarea y después `needs_attention`.
- Reparto entre equipos: subtareas (`task.parentTaskId`, un solo nivel, `dependsOnTaskIds`); la principal no ocupa
  sitio y une resultados en `finalizeTask`. No se reparte entre equipos con el mismo repositorio.
- Turnos: `dispatch.ts` (`maxActiveTasks`, prioridad con envejecimiento). Toda salida de `planning`/`running` debe
  llamar a `freeSlot()`. Un agente = un paso a la vez (`claimStep`). Cola: prioridad → organización con menos trabajo.
- Tope por tarea (`budgetMicros`, común a sus subtareas): lo comprueba `meter.ts` antes de cada llamada. Con modelos sin
  tarifa conocida el coste es 0 y el tope no frena.
- Skills de un agente = suyas + de sus equipos (`team_skill`) + prestadas a la tarea (`task_skill`): `effectiveSkills()`.
- Esquemas para modelos: sin límites y con todos los campos obligatorios (`modelStepsSchema`); recortar después.
