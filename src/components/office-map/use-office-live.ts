"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import type { AgentState, OfficeEvent } from "@/lib/office/events";
import { applyEvent, visibleState, type LiveMap } from "@/lib/office/live-state";
import { activeMeetings, applyMeetingEvent, attendees, type MeetingMap } from "@/lib/office/meetings";
import type { OfficeSnapshot } from "@/lib/office/snapshot";

/**
 * Estado vivo de la oficina a partir de /api/office/events: estados de los agentes, reuniones, traspasos,
 * celebraciones, anuncios para lectores de pantalla y los últimos eventos. Lo usan la vista general y la de sala.
 */
export function useOfficeLive(
  snapshot: OfficeSnapshot,
  opts: { announce: string; states: Record<AgentState, string>; onEvent?: (e: OfficeEvent) => void },
) {
  const [live, setLive] = useState<LiveMap>(snapshot.live);
  const [now, setNow] = useState(() => Date.now());
  const [handoff, setHandoff] = useState<{ key: number; from: string; to: string } | null>(null);
  const [celebrate, setCelebrate] = useState<{ key: number; agentIds: string[] } | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [events, setEvents] = useState<OfficeEvent[]>([]);
  // Reuniones: las tareas que ya estaban planificándose al abrir la página, y luego por eventos.
  const [meetingMap, setMeetingMap] = useState<MeetingMap>(() => {
    const start = Date.now();
    const m: MeetingMap = {};
    for (const tk of snapshot.tasks) {
      if (tk.status === "planning") m[tk.id] = { taskId: tk.id, teamId: tk.teamId, kind: "planning", startedAt: start, endsAt: null };
    }
    return m;
  });
  // Equipo de cada tarea: las activas al abrir y las que llegan por eventos (task.status trae teamId).
  const [taskTeams, setTaskTeams] = useState<Record<string, string>>(() =>
    Object.fromEntries(snapshot.tasks.map((tk) => [tk.id, tk.teamId])),
  );
  const liveRef = useRef(live);
  const onEventRef = useRef(opts.onEvent);
  const lastAnnounced = useRef(0);
  useEffect(() => {
    liveRef.current = live;
    onEventRef.current = opts.onEvent;
  });
  const names = useMemo(() => new Map(snapshot.agents.map((a) => [a.id, a.name])), [snapshot.agents]);

  // Reloj para que done/error/handing_off caduquen a "libre" y para cerrar reuniones.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    const es = new EventSource(`/api/office/events?after=${snapshot.lastEventId}`);
    es.onmessage = (msg) => {
      const e = JSON.parse(msg.data) as OfficeEvent;
      setLive((prev) => applyEvent(prev, e));
      setMeetingMap((prev) => applyMeetingEvent(prev, e, Date.now()));
      const evTeam = e.type === "task.status" ? (e.payload as { teamId?: string }).teamId : undefined;
      if (evTeam) setTaskTeams((prev) => (prev[e.taskId] === evTeam ? prev : { ...prev, [e.taskId]: evTeam }));
      setEvents((prev) => (prev.some((p) => p.id === e.id) ? prev : [...prev.slice(-59), e]));
      if (e.type === "task.status" && (e.payload as { status: string }).status === "completed") {
        const ids = Object.entries(liveRef.current)
          .filter(([, v]) => v.taskId === e.taskId)
          .map(([id]) => id);
        if (ids.length) setCelebrate({ key: e.id, agentIds: ids });
      }
      if (e.type === "handoff" && e.agentId) {
        setHandoff({ key: e.id, from: e.agentId, to: (e.payload as { toAgentId: string }).toAgentId });
      }
      if (e.type === "agent.state" && e.agentId) {
        const st = (e.payload as { state: AgentState }).state;
        // Anuncia lo importante (permiso pedido, errores) siempre; el resto como mucho cada 4 s.
        const urgent = st === "waiting_approval" || st === "error";
        if (urgent || Date.now() - lastAnnounced.current > 4000) {
          lastAnnounced.current = Date.now();
          setAnnouncement(opts.announce.replace("{name}", names.get(e.agentId) ?? "").replace("{state}", opts.states[st]));
        }
      }
      onEventRef.current?.(e);
    };
    return () => es.close();
    // opts.announce/opts.states son textos estables del diccionario.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot.lastEventId, names]);

  const visible = useMemo(() => {
    const out: Record<string, AgentState> = {};
    for (const a of snapshot.agents) out[a.id] = visibleState(live[a.id], now);
    return out;
  }, [snapshot.agents, live, now]);

  // Asistentes de cada reunión: el equipo, salvo quien esté trabajando en otra cosa.
  const meetings = useMemo(
    () =>
      activeMeetings(meetingMap, now).map((m) => ({
        taskId: m.taskId,
        kind: m.kind,
        agentIds: attendees(snapshot.teams.find((tm) => tm.id === m.teamId)?.agentIds ?? [], (id) => {
          const st = visible[id];
          return (st === "thinking" || st === "using_tool" || st === "waiting_approval") && live[id]?.taskId !== m.taskId;
        }),
      })),
    [meetingMap, now, snapshot.teams, visible, live],
  );
  const inMeeting = (id: string) => meetings.some((m) => m.agentIds.includes(id));

  // Equipos trabajando ahora: los que tienen un agente con algo entre manos o están reunidos.
  const workingTeamIds = useMemo(() => {
    const ids = new Set<string>();
    for (const m of activeMeetings(meetingMap, now)) ids.add(m.teamId);
    for (const a of snapshot.agents) {
      const st = visible[a.id];
      const taskId = live[a.id]?.taskId;
      if (taskId && taskTeams[taskId] && (st === "thinking" || st === "using_tool" || st === "waiting_approval" || st === "handing_off")) {
        ids.add(taskTeams[taskId]);
      }
    }
    return [...ids];
  }, [meetingMap, now, snapshot.agents, visible, live, taskTeams]);

  return { live, visible, meetings, inMeeting, handoff, celebrate, announcement, events, now, workingTeamIds };
}
