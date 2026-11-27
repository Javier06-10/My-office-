import { describe, expect, it } from "vitest";
import type { Desk, Room } from "@/lib/office/layout";
import { nextWanderDelayMs, pickWander, roomProps, stepToward } from "./motion";

const room: Room = { id: "r", name: "Prog", color: "#fff", x: 0, y: 0, w: 438, h: 184 };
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
    for (const pt of [p.coffee, p.plant, p.board, ...p.spots.map((s) => s.at)]) {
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

  it("espera entre 8 y 22 segundos", () => {
    expect(nextWanderDelayMs(() => 0)).toBe(8000);
    expect(nextWanderDelayMs(() => 0.9999)).toBeLessThan(22000);
  });
});
