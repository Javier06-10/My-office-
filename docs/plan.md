# My Oficina — plan inicial (v0.1, 27-nov-2026)

## 1. La idea en una frase
Una **oficina virtual por departamentos**: cada usuario monta su espacio de trabajo con **equipos de agentes IA**
(programación, vídeo, marketing…). Vienen equipos preconfigurados listos para usar, y quien quiera los
profesionaliza añadiendo **skills**, herramientas y parámetros. Open source, auto-alojable, y con una
versión alojada de pago.

## 2. Decisiones tomadas
| Tema | Decisión |
|---|---|
| Repo | Proyecto propio en `Desktop\MyOficina`, separado de PresuXcel |
| Stack | Next.js (App Router) + TypeScript + PostgreSQL |
| Modelo de negocio | **Open-core**: el código es libre (cada uno se auto-aloja con sus claves) + **versión alojada que cobra** (las claves las pone la plataforma) |
| MVP | Departamento **Programación** |
| Licencia | **AGPL-3.0** (27-nov): el código sigue abierto y quien lo ofrezca como servicio debe publicar sus cambios. Texto oficial en `LICENSE` |
| Contribuciones | **CLA** obligatorio desde el primer PR externo (permite licencia comercial / re-licenciar) |
| Nombre | **MyOficina**; repo y dominio `myoficina` (comprobar `myoficina.app` / `.com`) |
| Idioma | **Bilingüe ES/EN** desde el día uno (i18n en todos los textos; nada de cadenas sueltas en el código) |
| Proveedores MVP | **Anthropic + OpenAI** detrás de la capa común; Google/locales después |
| Interfaz | **Oficina visual completa en el MVP**: plano 2D con salas por departamento, escritorios, avatares animados según el estado de cada agente y personalización |
| Pull request | **Configurable por proyecto; por defecto pide aprobación** antes de abrirlo |

## 3. Aclaración técnica: MCP vs proveedores
- **Conectar con los modelos** (OpenAI, Anthropic, Google, modelos locales) se hace por su **API**, detrás de una
  capa común (Vercel AI SDK) para poder cambiar de proveedor por agente.
- **MCP** sirve para otra cosa: darle **herramientas** a los agentes (GitHub, sistema de archivos, navegador,
  Drive, Figma…). Es justo lo que hace "añadir su equipo completo": cada equipo trae sus servidores MCP.
- **Skills**: usar el formato abierto de carpeta con `SKILL.md` (instrucciones + archivos de apoyo), compatible con
  el ecosistema existente. Así se pueden importar skills ya publicadas.

## 4. Conceptos (modelo de dominio)
```
Organización ─┬─ Usuarios (roles: dueño, admin, miembro)
              └─ Oficina (workspace)
                  └─ Departamento (Programación, Vídeo…)  ← se crea desde una plantilla
                      └─ Equipo
                          └─ Agente = rol + modelo + prompt + skills + herramientas MCP + parámetros
                  └─ Tarea → Ejecución (run) → Pasos / mensajes / artefactos
                  └─ Conexiones (claves de proveedor cifradas, servidores MCP, GitHub…)
Facturación (solo versión alojada): plan, créditos, libro de consumo por ejecución
```

## 5. Arquitectura propuesta
| Capa | Elección | Por qué |
|---|---|---|
| Web | Next.js 15+, React, Tailwind, shadcn/ui | Estándar de la comunidad IA open source |
| Oficina visual | Motor 2D en canvas/WebGL (PixiJS, MIT) + eventos en vivo por SSE/WebSocket | Muchos avatares animados sin castigar el DOM |
| i18n | Nativo de Next (`app/[lang]` + diccionarios tipados + `next/root-params`) | Sin dependencia extra y compatible con Cache Components de Next 16; una clave que falte en inglés rompe el build |
| BD | PostgreSQL + Drizzle ORM | Portable (Docker, Neon, Supabase) sin atarse a un proveedor |
| Auth | Better Auth (o Auth.js) | Corre auto-alojado sin servicio externo |
| Modelos | Vercel AI SDK | Multi-proveedor, streaming, tool calling |
| Herramientas | SDK oficial de MCP (TypeScript) | Cliente MCP por agente |
| Ejecuciones largas | Cola de trabajos (pg-boss sobre el mismo Postgres) | Un equipo puede trabajar minutos; no cabe en una petición HTTP |
| Ejecución de código | Sandbox aislado (Docker local / proveedor de sandbox en la alojada) | Imprescindible para que el equipo de Programación pruebe lo que escribe |
| Despliegue | `docker compose up` para auto-alojar; Vercel/servidor propio para la alojada | Instalación en un comando |
| Cobro (alojada) | Stripe / Hotmart, por créditos | El coste real es el consumo de tokens |

## 6. MVP — Departamento de Programación
**Equipo preconfigurado**
1. **Jefe de proyecto / arquitecto**: entiende el pedido, lo parte en tareas, decide el plan.
2. **Desarrollador**: escribe el código en una rama.
3. **Revisor**: revisa el diff y devuelve observaciones.
4. **Tester**: ejecuta tests en el sandbox y reporta.

**Flujo mínimo**: el usuario conecta un repo de GitHub → escribe un pedido → el equipo planifica (el usuario
aprueba el plan) → desarrolla y revisa en bucle → pide aprobación (por defecto) → abre un **pull request**.

**La oficina visual (completa en el MVP)**
- Plano 2D con una **sala por departamento** y un **escritorio por agente**.
- **Avatares animados** según el estado del agente: esperando, pensando, escribiendo código, revisando,
  ejecutando tests, bloqueado (pide ayuda al usuario), terminado.
- Los agentes se "pasan" el trabajo de forma visible (el desarrollador lleva el diff al revisor).
- Clic en un agente → panel lateral con lo que está haciendo en vivo, su configuración y su historial.
- **Personalización**: nombre, avatar, colores y distribución de la sala.
- Arte **original y propio** (o de packs con licencia compatible con AGPL), nunca copiado de juegos u otras apps.
- Accesible: todo lo que muestra el plano también existe como lista/tablero para teclado y lectores de pantalla.

**Fuera del MVP**: otros departamentos, marketplace de skills, colaboración en tiempo real, app móvil,
proveedores distintos de Anthropic/OpenAI.

## 7. Fases
| Fase | Contenido | Resultado visible |
|---|---|---|
| 0 ✅ | Repo, CLA, Docker, auth, organizaciones, i18n ES/EN, CI | Login bilingüe y oficina vacía |
| 1 ✅ | Motor de agente único (Anthropic + OpenAI + demo): claves cifradas por organización, prompt, temperatura, streaming, historial | Chatear con agentes configurables (hecho 27-nov) |
| 2 ✅ | Herramientas MCP (remotas, anti-SSRF, aprobación humana) y skills SKILL.md por agente | El agente usa herramientas MCP y skills (hecho 27-nov) |
| 3 ✅ | Equipos y orquestación (cola en BD, plan aprobado por el usuario, pasos en orden, aprobación de herramientas) + **bus de eventos** (docs/eventos.md) | Varios agentes colaborando en una tarea (hecho 27-nov) |
| 4 ✅ | **Oficina visual** (PixiJS, arte propio en código): plano por departamentos, avatares animados por estado, traspasos, panel del agente, vista de lista accesible, personalización de aspecto y salas | La oficina cobra vida (hecho 27-nov) |
| 5 ✅ | Departamento Programación (plantilla de 4 agentes) + espacio de trabajo en sandbox (just-bash o Vercel Sandbox) + GitHub App + PR con aprobación | **MVP** (hecho 27-nov) |
| 5+ ✅ | Fuera del plan original (28-nov → 4-dic): equipos por categoría y organigrama, chat ampliado (adjuntos, memoria, conocimiento fijo, chat → tarea), **juntas con la Presidencia**, **Conectores** (catálogo, OAuth, por equipo, GitHub App con un clic), autonomía al leer con aprobaciones claras, permisos por herramienta, límites por turno y modelo de respaldo, Presidencia con acceso total y gestión | Oficina utilizable a diario (auto-alojada) |
| 5++ ✅ | 14 → 26-dic: proveedores Gemini, OpenRouter y compatibles con OpenAI; libro de consumo; plan de tareas en paralelo con revisión; tareas programadas y avisos por webhook; **tope mensual de gasto por organización** | El gasto se ve y se puede limitar |
| 6 | Versión alojada: planes, créditos, cobro | Primeros clientes de pago |
| 7 | Más departamentos (Vídeo, Marketing…) + plantillas compartibles | Crecimiento de la comunidad |

La fase 4 puede avanzar con eventos simulados mientras el motor real se construye: el contrato del bus de
eventos (estados y transiciones del agente) se define al inicio de la fase 3.

## 8. Riesgos a vigilar
> Revisión del 4-dic-2026 (análisis de la Presidencia). Estado de cada punto:
> - **Inyección de instrucciones** ✅ mitigado: borrar o escribir en un conector de dinero (Stripe, HubSpot)
>   pide permiso siempre; «Permitir siempre» no vale para eso (servidor y UI).
> - **Beta de Anthropic (`drop_block`)** ✅ vigilado: cuando Anthropic descarta un bloque de razonamiento queda
>   en el log (`[chat]`/`[tareas] … drop_block`). Si aparece a menudo, investigar por qué cambia el historial.
> - **Coste** ✅ tope mensual por organización (26-dic): se comprueba antes de CADA llamada a un modelo
>   (`src/lib/usage/meter.ts`) y pausa chats, tareas, juntas y programadas. Es una estimación con las tarifas de
>   `src/lib/usage/pricing.ts`: hay que mantenerlas al día. Faltan los créditos prepagados (fase 6).
> - **Despliegue** ⚠️ pendiente: el worker corre dentro del proceso y PGlite solo admite uno; en producción,
>   Postgres + un proceso worker aparte (`npm run worker`) en vez de serverless puro.
> - **Revisión humana** ⚠️ pendiente: trabajar por ramas y pull requests revisados antes de `main`.
> - **Credenciales de la GitHub App en fichero** ⚠️ aceptado en auto-alojado: van cifradas con
>   `ENCRYPTION_KEY`; si la clave vive en el mismo servidor, protegen poco frente a quien entre en él. En
>   producción, dar la App por variables de entorno de un gestor de secretos (mandan sobre el fichero).
- **Coste en la versión alojada**: si la plataforma pone las claves, un usuario puede gastar mucho. Hacen falta
  créditos prepagados, topes por ejecución y corte automático desde el día uno de la fase 5.
- **Seguridad de las claves** (auto-alojado): cifrarlas en reposo; nunca enviarlas al navegador.
- **Ejecución de código**: siempre en sandbox; un agente nunca corre comandos en el servidor de la app.
- **Herramientas MCP de terceros**: son código ajeno con permisos; pedir confirmación en acciones destructivas
  (borrar, publicar, pagar) y registrar todo lo que hace cada agente.
- **Licencia AGPL y contribuciones**: para poder ofrecer la versión alojada (o una licencia comercial) sin
  depender de cada contribuidor, pedir un acuerdo de contribución (CLA) o firma DCO desde el primer PR externo.
  Las dependencias deben ser compatibles con AGPL (MIT/Apache/BSD sí).

- **Alcance de la oficina visual**: es la pieza que más retrasa el MVP (arte, animación, rendimiento,
  accesibilidad). Mitigación: contrato de eventos temprano, desarrollo en paralelo con datos simulados y un
  presupuesto de arte cerrado (o un pack con licencia) antes de empezar la fase 4.

## 9. Decisiones
Todas las decisiones de arranque están cerradas (27-nov-2026); ver la tabla de la sección 2.
Pendientes operativas: registrar el dominio (`myoficina.app` estaba **disponible** en Vercel el 27-nov:
gratis con Pro o US$9,99/año; `.app` obliga a HTTPS, que Vercel ya da), elegir el texto del CLA (p. ej. el de
Apache o uno generado con CLA Assistant) y decidir si se encarga arte a medida para sustituir el dibujado en código (la escena admite cambiarlo sin tocar la lógica).
