# Bus de eventos de la oficina (v1)

Contrato entre el **orquestador de tareas** (fase 3) y quien pinta el estado: la vista de seguimiento de una
tarea y la **oficina visual** (fase 4). Tipos en `src/lib/office/events.ts`.

## Cómo se consume
- `GET /api/tasks/<taskId>/events?after=<id>` → **Server-Sent Events**. Cada evento llega como
  `data: <JSON de OfficeEvent>` con `id: <id>`. Al reconectar, el navegador reenvía `Last-Event-ID` y no se
  pierde nada. Solo miembros de la organización de la tarea.
- Los eventos se guardan en la tabla `office_event` (ordenados por `id`). El endpoint sondea la BD cada ~1 s:
  funciona igual con PostgreSQL y con PGlite, sin LISTEN/NOTIFY.

## Estados de un agente (`agent.state`)
| Estado | Significado | Pista visual (fase 4) |
|---|---|---|
| `idle` | Libre | Sentado, quieto |
| `thinking` | El modelo genera | Burbuja «…» |
| `using_tool` | Ejecuta una herramienta | Teclea / usa el ordenador |
| `waiting_approval` | Espera permiso humano | Levanta la mano, aviso |
| `handing_off` | Pasa el trabajo al siguiente | Camina hacia el siguiente escritorio |
| `done` | Terminó su parte | Gesto de «listo» |
| `error` | Falló | Señal roja |

## Ciclo de una tarea
```
queued → planning → awaiting_plan_approval → running ⇄ awaiting_approval → completed
            └──────────────┴────────────────┴───────────→ needs_attention / failed / cancelled
```
- `queued` (v1.2): el equipo está al máximo de tareas (`team.maxActiveTasks`) o espera a otra subtarea.
- `needs_attention` (v1.2): parada a la espera del usuario (tope de gasto de la tarea, intentos de la Presidencia
  agotados o entrega no aceptada). Se reanuda, se acepta o se cancela.
- `planning`: el **líder** del equipo propone un plan (pasos asignados a miembros).
- `awaiting_plan_approval`: el usuario aprueba el plan (o cancela). Nada se ejecuta antes.
- `running`: los pasos se ejecutan según sus dependencias (en paralelo si no dependen entre sí); cada uno ve el encargo, el plan y lo que hicieron los
  anteriores. Entre pasos se emite `handoff`.
- `awaiting_approval`: un paso pidió una herramienta que necesita permiso; se reanuda al responder.
- Al terminar, el líder escribe el **resumen final**.

## Tipos de evento
| `type` | `payload` |
|---|---|
| `task.status` | `{ status, teamId, auto? }` (`teamId` desde v1.1: la oficina junta al equipo en la mesa de reuniones; `auto: true` en `running` cuando el plan lo aprobó el propio equipo en modo autónomo) |
| `agent.state` | `{ state, detail? }` (con `agentId`) |
| `step.status` | `{ stepId, status }` (`pending`, `running`, `awaiting_approval`, `completed`, `failed`, `skipped`) |
| `step.output` | `{ stepId, preview }` — fragmento corto, no el resultado completo. Mientras escribe es el FINAL de lo escrito (`…texto`); al terminar, el principio del resultado. El texto completo en curso se lee en `GET /api/office/agents/{id}/live` |
| `tool.called` | `{ stepId, tool, needsApproval, summary? }` (`summary`: el comando de bash o los datos resumidos) |
| `president.decision` | `{ action, reason, skills? }` (v1.2; `action`: `approved`, `revised`, `split`, `retried`, `replanned`, `accepted`, `returned`, `stopped`) |
| `handoff` | `{ fromAgentId, toAgentId, stepId }` |

Ejemplo:
```json
{ "id": 42, "taskId": "…", "agentId": "…", "type": "agent.state",
  "payload": { "state": "using_tool", "detail": "github__create_issue" }, "createdAt": "2026-11-27T21:00:00Z" }
```

## Reglas
- Inmutables y ordenados por `id`. Nunca llevan secretos ni resultados completos de herramientas.
- Añadir un tipo nuevo es compatible; cambiar el significado de uno existente exige `v2`.
