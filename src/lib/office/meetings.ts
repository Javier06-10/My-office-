import type { OfficeEvent, TaskStatus } from "./events";

/**
 * Reuniones de equipo en la oficina visual, derivadas del bus de eventos (función pura):
 * - "planning": el equipo se reúne mientras el líder prepara el plan (desde `planning` hasta el plan listo).
 * - "closing": breve reunión de cierre cuando la tarea se completa.
 * Una reunión dura al menos MIN_MEETING_MS aunque la planificación sea instantánea (si no, ni se vería),
 * también en modo autónomo, donde el plan se aprueba solo al instante.
 */
export type MeetingKind = "planning" | "closing";
export type Meeting = { taskId: string; teamId: string; kind: MeetingKind; startedAt: number; endsAt: number | null };
export type MeetingMap = Record<string, Meeting>;

/** Incluye el tiempo de ir a la mesa (unos segundos): así la reunión se ve sentados. */
export const MIN_MEETING_MS = 12_000;
export const CLOSING_MS = 6000;

export function applyMeetingEvent(map: MeetingMap, e: OfficeEvent, now: number): MeetingMap {
  if (e.type !== "task.status") return map;
  const { status, teamId, auto } = e.payload as { status: TaskStatus; teamId?: string; auto?: boolean };
  const current = map[e.taskId];
  if (status === "planning" && teamId) {
    return { ...map, [e.taskId]: { taskId: e.taskId, teamId, kind: "planning", startedAt: now, endsAt: null } };
  }
  if (status === "completed" && (teamId ?? current?.teamId)) {
    const team = (teamId ?? current?.teamId)!;
    return { ...map, [e.taskId]: { taskId: e.taskId, teamId: team, kind: "closing", startedAt: now, endsAt: now + CLOSING_MS } };
  }
  // Si la tarea arranca (plan aprobado por el usuario), la reunión acaba ya: cada uno vuelve a su PC.
  // Si la aprobó el propio equipo (modo autónomo, `auto`), la reunión se ve al menos MIN_MEETING_MS.
  if (current?.kind === "planning" && status === "running") {
    const endsAt = auto ? Math.max(now, current.startedAt + MIN_MEETING_MS) : now;
    return { ...map, [e.taskId]: { ...current, endsAt: Math.min(current.endsAt ?? endsAt, endsAt) } };
  }
  if (current?.kind === "planning" && current.endsAt === null && status !== "planning") {
    return { ...map, [e.taskId]: { ...current, endsAt: Math.max(now, current.startedAt + MIN_MEETING_MS) } };
  }
  return map;
}

/** Reuniones que deben verse ahora (y limpieza de las acabadas). */
export function activeMeetings(map: MeetingMap, now: number): Meeting[] {
  return Object.values(map).filter((m) => m.endsAt === null || now < m.endsAt);
}

/**
 * Asistentes de una reunión: miembros del equipo, salvo los que estén trabajando en otra cosa
 * (un agente no deja su paso a medias para ir a una reunión).
 */
export function attendees(teamAgentIds: string[], busy: (agentId: string) => boolean): string[] {
  return teamAgentIds.filter((id) => !busy(id));
}
