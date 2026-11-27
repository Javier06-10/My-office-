import { describe, expect, it } from "vitest";
import type { Desk, Room } from "@/lib/office/layout";
import { LAYOUT } from "@/lib/office/layout";
import { nextWanderDelayMs, pickWander, roomProps, stepToward, WANDER_MIN_MS } from "./motion";

const room: Room = { id: "r", name: "Prog", color: "#fff", x: 0, y: 0, w: LAYOUT.minRoomW + LAYOUT.meetingW, h: 184 };
const desks: Desk[] = [
  { agentId: "a", roomId: "r", x: 89, y: 100 },
  { agentId: "b", roomId: "r", x: 219, y: 100 },
  { agentId: "c", roomId: "otra", x: 600, y: 100 },
];

describe("stepToward", () => {
  it("avanza sin pasarse y llega exacto", () => {
    expect(stepToward({ x: 0, y: 0 }, { x: 10, y: 0 }, 4)).toEqual({ pos: { x: 4, y: 0 }, arrived: false });
    expect(stepToward({ x: 8, y: 0 }, { x: 10, y: 0 }, 4)).toEqual({ pos: { x: 10, y: 0 }, arrived: true });
  });
});

describe("muebles y paseos", () => {
  it("los muebles y sus puntos de paseo quedan dentro de la sala", () => {
    const p = roomProps(room);
    for (const pt of [p.coffee, p.plant, p.board, p.table, ...p.seats, ...p.spots.map((s) => s.at)]) {
      expect(pt.x).toBeGreaterThan(room.x);
      expect(pt.x).toBeLessThan(room.x + room.w);
      expect(pt.y).toBeGreaterThan(room.y);
      expect(pt.y).toBeLessThan(room.y + room.h);
    }
  });

  it("solo charla con compañeros de su sala; si no, va a un mueble", () => {
    const p = roomProps(room);
    expect(pickWander(desks[0], desks, p, () => 0.1)).toMatchObject({ kind: "chat", withAgentId: "b" });
    const alone = pickWander(desks[2], desks, roomProps({ ...room, id: "otra" }), () => 0.1);
    expect(alone.kind).not.toBe("chat");
    expect(pickWander(desks[0], desks, p, () => 0.9).kind).not.toBe("chat");
  });

  it("las pausas son raras: entre 3 y 7 minutos, y casi siempre a por café", () => {
    expect(nextWanderDelayMs(() => 0)).toBe(WANDER_MIN_MS);
    expect(nextWanderDelayMs(() => 0.9999)).toBeLessThan(7 * 60_000);
    expect(pickWander(desks[0], desks, roomProps(room), () => 0.5).kind).toBe("coffee");
  });

  it("la zona de reuniones queda a la derecha de los escritorios y los asientos no se repiten", () => {
    const p = roomProps(room);
    expect(p.table.x).toBeGreaterThan(Math.max(...desks.filter((d) => d.roomId === "r").map((d) => d.x)));
    expect(new Set(p.seats.map((s) => `${Math.round(s.x)},${Math.round(s.y)}`)).size).toBe(p.seats.length);
  });
});
