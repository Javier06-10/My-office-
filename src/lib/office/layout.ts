/**
 * Distribución de la oficina visual en coordenadas de "mundo" (luego se escala al tamaño de la pantalla).
 * Una sala por departamento (en su orden) y una "Zona común" para los agentes que no están en ningún equipo.
 * Dentro de cada sala, un escritorio por agente en filas. Función pura.
 */
export type LayoutInput = {
  departments: { id: string; name: string; color: string; agentIds: string[] }[];
  /** Todos los agentes de la organización (los que no salgan en ningún departamento van a la zona común). */
  allAgentIds: string[];
  commonRoomName: string;
  commonRoomColor: string;
  /** Salas por fila. Por defecto: 1 si hay hasta 3 salas (se ven más grandes), 2 si hay más. */
  roomsPerRow?: number;
};

export type Room = { id: string; name: string; color: string; x: number; y: number; w: number; h: number };
export type Desk = { agentId: string; roomId: string; x: number; y: number };
export type OfficeLayout = { width: number; height: number; rooms: Room[]; desks: Desk[] };

export const LAYOUT = {
  deskW: 130,
  deskH: 120,
  perRow: 3,
  roomPad: 24,
  roomHeader: 40,
  gap: 28,
  roomsPerRow: 2,
  minRoomW: 3 * 130 + 2 * 24,
  /** Zona de reuniones a la derecha de los escritorios (mesa + sillas). */
  meetingW: 190,
} as const;

export const COMMON_ROOM_ID = "__common__";

export function computeLayout(input: LayoutInput): OfficeLayout {
  const seen = new Set<string>();
  const groups: { id: string; name: string; color: string; agentIds: string[] }[] = [];

  for (const d of input.departments) {
    const ids = d.agentIds.filter((id) => !seen.has(id));
    ids.forEach((id) => seen.add(id));
    groups.push({ ...d, agentIds: ids });
  }
  const loose = input.allAgentIds.filter((id) => !seen.has(id));
  if (loose.length > 0 || groups.length === 0) {
    groups.push({ id: COMMON_ROOM_ID, name: input.commonRoomName, color: input.commonRoomColor, agentIds: loose });
  }

  const sizeOf = (n: number) => {
    const rows = Math.max(1, Math.ceil(n / LAYOUT.perRow));
    return {
      w: LAYOUT.minRoomW + LAYOUT.meetingW,
      h: LAYOUT.roomHeader + rows * LAYOUT.deskH + LAYOUT.roomPad,
    };
  };

  const perRow = input.roomsPerRow ?? (groups.length <= 3 ? 1 : LAYOUT.roomsPerRow);
  const rooms: Room[] = [];
  const desks: Desk[] = [];
  let y = 0;
  for (let i = 0; i < groups.length; i += perRow) {
    const row = groups.slice(i, i + perRow);
    const rowH = Math.max(...row.map((g) => sizeOf(g.agentIds.length).h));
    row.forEach((g, j) => {
      const { w } = sizeOf(g.agentIds.length);
      const x = j * (w + LAYOUT.gap);
      rooms.push({ id: g.id, name: g.name, color: g.color, x, y, w, h: rowH });
      g.agentIds.forEach((agentId, k) => {
        desks.push({
          agentId,
          roomId: g.id,
          x: x + LAYOUT.roomPad + (k % LAYOUT.perRow) * LAYOUT.deskW + LAYOUT.deskW / 2,
          y: y + LAYOUT.roomHeader + Math.floor(k / LAYOUT.perRow) * LAYOUT.deskH + LAYOUT.deskH / 2,
        });
      });
    });
    y += rowH + LAYOUT.gap;
  }

  const width = rooms.length ? Math.max(...rooms.map((r) => r.x + r.w)) : LAYOUT.minRoomW + LAYOUT.meetingW;
  const height = Math.max(y - LAYOUT.gap, LAYOUT.roomHeader + LAYOUT.deskH);
  return { width, height, rooms, desks };
}
