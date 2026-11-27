import type { AgentState, OfficeEvent } from "./events";

/**
 * Estado vivo de cada agente a partir del bus de eventos (docs/eventos.md). Función pura: la usan el servidor
 * (estado inicial) y el navegador (eventos en vivo), así ambos interpretan los eventos igual.
 */
export type AgentLive = {
  state: AgentState;
  detail?: string;
  taskId?: string;
  /** Última línea de lo que produjo (vista previa). */
  preview?: string;
  at: string;
};

export type LiveMap = Record<string, AgentLive>;

/** Un `done` o `error` se muestra un rato y luego el agente vuelve a estar libre. */
export const SETTLE_MS = 6000;

export function applyEvent(map: LiveMap, e: OfficeEvent): LiveMap {
  if (!e.agentId) return map;
  const prev = map[e.agentId];
  switch (e.type) {
    case "agent.state": {
      const p = e.payload as { state: AgentState; detail?: string };
      return { ...map, [e.agentId]: { ...prev, state: p.state, detail: p.detail, taskId: e.taskId, at: e.createdAt } };
    }
    case "handoff":
      return { ...map, [e.agentId]: { ...prev, state: "handing_off", taskId: e.taskId, at: e.createdAt } };
    case "step.output": {
      const p = e.payload as { preview: string };
      return {
        ...map,
        [e.agentId]: {
          ...prev,
          state: prev?.state ?? "thinking",
          preview: p.preview,
          taskId: e.taskId,
          at: prev?.at ?? e.createdAt,
        },
      };
    }
    default:
      return map;
  }
}

export function reduceEvents(events: OfficeEvent[], initial: LiveMap = {}): LiveMap {
  return events.reduce(applyEvent, initial);
}

/** Estado que se pinta ahora: `done`/`error`/`handing_off` caducan a `idle` pasado SETTLE_MS. */
export function visibleState(live: AgentLive | undefined, now: number): AgentState {
  if (!live) return "idle";
  const transient = live.state === "done" || live.state === "error" || live.state === "handing_off";
  if (transient && now - Date.parse(live.at) > SETTLE_MS) return "idle";
  return live.state;
}
