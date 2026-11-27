import { describe, expect, it } from "vitest";
import { defaultAppearance, resolveAppearance, resolveRoomColor } from "./appearance";
import type { OfficeEvent } from "./events";
import { COMMON_ROOM_ID, computeLayout, LAYOUT } from "./layout";
import { reduceEvents, SETTLE_MS, visibleState } from "./live-state";

describe("aspecto", () => {
  it("por defecto es estable para el mismo id y se respeta el guardado si es válido", () => {
    expect(defaultAppearance("a1")).toEqual(defaultAppearance("a1"));
    expect(resolveAppearance("a1", { color: "#112233", accessory: "cap" })).toEqual({ color: "#112233", accessory: "cap" });
    expect(resolveAppearance("a1", { color: "rojo", accessory: "cap" })).toEqual(defaultAppearance("a1"));
    expect(resolveRoomColor(0, "#abcdef")).toBe("#abcdef");
    expect(resolveRoomColor(0, "javascript:")).not.toBe("javascript:");
  });
});

describe("distribución", () => {
  const base = { commonRoomName: "Zona común", commonRoomColor: "#eeeeee" };

  it("una sala por departamento, escritorios dentro y zona común para los sueltos", () => {
    const l = computeLayout({
      ...base,
      departments: [
        { id: "d1", name: "Prog", color: "#fff", agentIds: ["a", "b", "c", "d"] },
        { id: "d2", name: "Vídeo", color: "#fff", agentIds: ["e", "a"] },
      ],
      allAgentIds: ["a", "b", "c", "d", "e", "f"],
      roomsPerRow: 2,
    });
    expect(l.rooms.map((r) => r.id)).toEqual(["d1", "d2", COMMON_ROOM_ID]);
    // "a" sale en dos departamentos: solo tiene un escritorio (el primero).
    expect(l.desks.filter((d) => d.agentId === "a").map((d) => d.roomId)).toEqual(["d1"]);
    expect(l.desks.find((d) => d.agentId === "f")?.roomId).toBe(COMMON_ROOM_ID);
    // Cada escritorio cae dentro de su sala.
    for (const d of l.desks) {
      const r = l.rooms.find((x) => x.id === d.roomId)!;
      expect(d.x).toBeGreaterThan(r.x);
      expect(d.x).toBeLessThan(r.x + r.w);
      expect(d.y).toBeGreaterThan(r.y);
      expect(d.y).toBeLessThan(r.y + r.h);
    }
    // 4 agentes en filas de 3 → la sala d1 tiene 2 filas.
    expect(l.rooms[0].h).toBe(LAYOUT.roomHeader + 2 * LAYOUT.deskH + LAYOUT.roomPad);
    // Dos salas por fila: la tercera baja.
    expect(l.rooms[2].y).toBeGreaterThan(l.rooms[0].y);
  });

  it("con pocas salas pone una por fila (se ven más grandes)", () => {
    const l = computeLayout({ ...base, departments: [{ id: "d1", name: "P", color: "#fff", agentIds: ["a"] }], allAgentIds: ["a", "b"] });
    expect(l.rooms.map((r) => r.x)).toEqual([0, 0]);
  });

  it("sin departamentos muestra solo la zona común", () => {
    const l = computeLayout({ ...base, departments: [], allAgentIds: [] });
    expect(l.rooms).toHaveLength(1);
    expect(l.rooms[0].id).toBe(COMMON_ROOM_ID);
  });
});

describe("estado vivo", () => {
  const ev = (id: number, type: OfficeEvent["type"], agentId: string, payload: unknown, createdAt = "2026-11-27T10:00:00Z") =>
    ({ id, taskId: "t1", agentId, type, payload, createdAt }) as OfficeEvent;

  it("aplica estados, traspasos y vistas previas en orden", () => {
    const m = reduceEvents([
      ev(1, "agent.state", "a", { state: "thinking" }),
      ev(2, "step.output", "a", { preview: "Diseño…" }),
      ev(3, "agent.state", "a", { state: "using_tool", detail: "gh__issue" }),
      ev(4, "handoff", "a", { toAgentId: "b" }),
      ev(5, "agent.state", "b", { state: "thinking" }),
    ]);
    expect(m.a.state).toBe("handing_off");
    expect(m.a.preview).toBe("Diseño…");
    expect(m.b.state).toBe("thinking");
  });

  it("done/error/handing_off caducan a idle; los demás estados no", () => {
    const at = "2026-11-27T10:00:00Z";
    const later = Date.parse(at) + SETTLE_MS + 1;
    expect(visibleState({ state: "done", at }, later)).toBe("idle");
    expect(visibleState({ state: "done", at }, Date.parse(at) + 100)).toBe("done");
    expect(visibleState({ state: "waiting_approval", at }, later)).toBe("waiting_approval");
    expect(visibleState(undefined, later)).toBe("idle");
  });
});
