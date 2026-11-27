import type { Desk, Room } from "@/lib/office/layout";

/** Movimiento de los avatares: piezas puras (sin PixiJS) para poder probarlas. */

export type Point = { x: number; y: number };

/** Velocidad al andar, en unidades de mundo por segundo. */
export const WALK_SPEED = 110;

/** Avanza `pos` hacia `target` como mucho `maxDist`. Devuelve la nueva posición y si ha llegado. */
export function stepToward(pos: Point, target: Point, maxDist: number): { pos: Point; arrived: boolean } {
  const dx = target.x - pos.x;
  const dy = target.y - pos.y;
  const dist = Math.hypot(dx, dy);
  if (dist <= maxDist || dist === 0) return { pos: { ...target }, arrived: true };
  return { pos: { x: pos.x + (dx / dist) * maxDist, y: pos.y + (dy / dist) * maxDist }, arrived: false };
}

/** Muebles de una sala: dónde se dibujan y a qué punto camina un avatar para usarlos. */
export type RoomProps = {
  coffee: Point;
  plant: Point;
  board: Point;
  /** Puntos de paseo (delante de cada mueble). */
  spots: { kind: "coffee" | "plant" | "board"; at: Point }[];
};

export function roomProps(r: Room): RoomProps {
  const coffee = { x: r.x + r.w - 26, y: r.y + r.h - 34 };
  const plant = { x: r.x + 22, y: r.y + r.h - 30 };
  const board = { x: r.x + r.w - 70, y: r.y + 14 };
  return {
    coffee,
    plant,
    board,
    spots: [
      { kind: "coffee", at: { x: coffee.x - 28, y: coffee.y - 6 } },
      { kind: "plant", at: { x: plant.x + 28, y: plant.y - 8 } },
      { kind: "board", at: { x: board.x + 20, y: board.y + 46 } },
    ],
  };
}

export type Wander =
  | { kind: "coffee" | "plant" | "board"; at: Point }
  | { kind: "chat"; at: Point; withAgentId: string };

/**
 * Siguiente paseo de un agente libre: a un mueble de su sala o a charlar con un compañero de sala.
 * `rng` inyectable (0..1) para tests deterministas.
 */
export function pickWander(desk: Desk, desks: Desk[], props: RoomProps, rng: () => number): Wander {
  const mates = desks.filter((d) => d.roomId === desk.roomId && d.agentId !== desk.agentId);
  if (mates.length > 0 && rng() < 0.35) {
    const m = mates[Math.floor(rng() * mates.length)];
    return { kind: "chat", at: { x: m.x - 34, y: m.y - 22 }, withAgentId: m.agentId };
  }
  const s = props.spots[Math.floor(rng() * props.spots.length)];
  return { kind: s.kind, at: s.at };
}

/** Espera hasta el siguiente paseo: 8–22 s, para que la oficina se mueva sin parecer un hormiguero. */
export function nextWanderDelayMs(rng: () => number): number {
  return 8000 + Math.floor(rng() * 14000);
}
