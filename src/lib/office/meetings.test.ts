import { describe, expect, it } from "vitest";
import type { OfficeEvent } from "./events";
import { activeMeetings, applyMeetingEvent, attendees, CLOSING_MS, MIN_MEETING_MS, type MeetingMap } from "./meetings";

const ev = (status: string, teamId?: string, auto?: boolean): OfficeEvent =>
  ({ id: 1, taskId: "t1", agentId: null, type: "task.status", payload: { status, teamId, auto }, createdAt: "" }) as OfficeEvent;

describe("reuniones", () => {
  it("planificación: empieza en planning y dura al menos el mínimo aunque el plan sea instantáneo", () => {
    let m: MeetingMap = {};
    m = applyMeetingEvent(m, ev("planning", "team1"), 1000);
    expect(activeMeetings(m, 1500)).toHaveLength(1);
    m = applyMeetingEvent(m, ev("awaiting_plan_approval", "team1"), 1200);
    expect(m.t1.endsAt).toBe(1000 + MIN_MEETING_MS);
    expect(activeMeetings(m, 1000 + MIN_MEETING_MS - 1)).toHaveLength(1);
    expect(activeMeetings(m, 1000 + MIN_MEETING_MS + 1)).toHaveLength(0);
  });

  it("si la planificación tarda más que el mínimo, acaba cuando acaba", () => {
    let m = applyMeetingEvent({}, ev("planning", "team1"), 0);
    m = applyMeetingEvent(m, ev("awaiting_plan_approval", "team1"), 20_000);
    expect(m.t1.endsAt).toBe(20_000);
  });

  it("cierre al completar, aunque el evento antiguo no traiga teamId", () => {
    let m = applyMeetingEvent({}, ev("planning", "team1"), 0);
    m = applyMeetingEvent(m, ev("completed"), 50_000);
    expect(m.t1).toMatchObject({ kind: "closing", teamId: "team1", endsAt: 50_000 + CLOSING_MS });
  });

  it("al arrancar la tarea, la reunión de planificación acaba en el acto", () => {
    let m = applyMeetingEvent({}, ev("planning", "team1"), 0);
    m = applyMeetingEvent(m, ev("awaiting_plan_approval", "team1"), 100);
    m = applyMeetingEvent(m, ev("running", "team1"), 2000);
    expect(activeMeetings(m, 2001)).toHaveLength(0);
  });

  it("modo autónomo: el plan se aprueba solo y aun así la reunión se ve el mínimo", () => {
    let m = applyMeetingEvent({}, ev("planning", "team1"), 0);
    m = applyMeetingEvent(m, ev("awaiting_plan_approval", "team1"), 300);
    m = applyMeetingEvent(m, ev("running", "team1", true), 310);
    expect(activeMeetings(m, MIN_MEETING_MS - 1)).toHaveLength(1);
    expect(activeMeetings(m, MIN_MEETING_MS + 1)).toHaveLength(0);
  });

  it("otros eventos no cambian nada", () => {
    const m = applyMeetingEvent({}, { ...ev("x"), type: "agent.state" } as OfficeEvent, 0);
    expect(m).toEqual({});
  });

  it("no van a la reunión los que están trabajando", () => {
    expect(attendees(["a", "b", "c"], (id) => id === "b")).toEqual(["a", "c"]);
  });
});
