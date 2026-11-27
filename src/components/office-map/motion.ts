import { LAYOUT, type Desk, type Room } from "@/lib/office/layout";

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
  /** Centro de la mesa de reuniones y asientos alrededor (en orden de ocupación). */
  table: Point;
  seats: Point[];
  /** Puntos de paseo (delante de cada mueble). */
  spots: { kind: "coffee" | "plant" | "board"; at: Point }[];
};

export function roomProps(r: Room): RoomProps {
  const coffee = { x: r.x + r.w - 26, y: r.y + r.h - 34 };
  const plant = { x: r.x + 22, y: r.y + r.h - 30 };
  // La pizarra va arriba a la derecha de la zona de escritorios (la de reuniones queda despejada).
  const board = { x: r.x + LAYOUT.minRoomW - 66, y: r.y + 8 };
  const table = { x: r.x + LAYOUT.minRoomW + LAYOUT.meetingW / 2 - 12, y: r.y + LAYOUT.roomHeader + 62 };
  // 6 sillas alrededor de una mesa ovalada; si el equipo es mayor, el resto se queda de pie en un segundo anillo.
  const seats: Point[] = [];
  for (let i = 0; i < 6; i++) {
    const ang = -Math.PI / 2 + (i * 2 * Math.PI) / 6;
    seats.push({ x: table.x + Math.cos(ang) * 62, y: table.y + Math.sin(ang) * 40 - 14 });
  }
  for (let i = 0; i < 6; i++) {
    const ang = -Math.PI / 2 + Math.PI / 6 + (i * 2 * Math.PI) / 6;
    seats.push({ x: table.x + Math.cos(ang) * 84, y: table.y + Math.sin(ang) * 56 - 14 });
  }
  return {
    coffee,
    plant,
    board,
    table,
    seats,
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
  // Casi siempre café (una pausa de verdad); de vez en cuando, una charla breve con un compañero.
  if (mates.length > 0 && rng() < 0.2) {
    const m = mates[Math.floor(rng() * mates.length)];
    return { kind: "chat", at: { x: m.x - 34, y: m.y - 22 }, withAgentId: m.agentId };
  }
  const s = props.spots.find((x) => x.kind === "coffee") ?? props.spots[0];
  return { kind: s.kind, at: s.at };
}

/**
 * Espera hasta la siguiente pausa: 3–7 minutos. La oficina está casi siempre quieta y trabajando; los agentes
 * solo se levantan para reuniones, para pasarse trabajo y, de vez en cuando, a por un café.
 */
export const WANDER_MIN_MS = 3 * 60_000;
export function nextWanderDelayMs(rng: () => number): number {
  return WANDER_MIN_MS + Math.floor(rng() * 4 * 60_000);
}
