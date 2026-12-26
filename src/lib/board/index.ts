import "server-only";
import { isStepCount, streamText } from "ai";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { agent, boardMeeting, boardMeetingMessage, boardMeetingTeam, office, team, teamMember } from "@/db/schema";
import { buildAgentToolkit } from "@/lib/agent-tools";
import { createAgent, defaultOfficeId } from "@/lib/agents";
import { resolveAppearance } from "@/lib/office/appearance";
import { createTask } from "@/lib/office/orchestrator";
import { getLanguageModel } from "@/lib/providers";
import { callSettings } from "@/lib/providers/params";
import { enqueue } from "@/lib/queue";
import { assertWithinBudget, budgetAlert } from "@/lib/usage/budget";
import { isBudgetExceeded } from "@/lib/usage/budget-rules";
import {
  mentionedSpeaker,
  opinionPrompt,
  openingPrompt,
  parseSynthesis,
  pickSpeakers,
  PRESIDENT_ROLE,
  replyPrompt,
  synthesisPrompt,
  type MeetingLine,
  type ProposedTask,
  type Speaker,
} from "./prompts";

/** Juntas de decisión. Toda función pública filtra por la organización del contexto verificado. */

type AgentRow = typeof agent.$inferSelect;
type MeetingRow = typeof boardMeeting.$inferSelect;

export const DEFAULT_PRESIDENT_PROMPT =
  "Eres la Presidencia de la empresa. Convocas y moderas juntas con los equipos para tomar decisiones: escuchas a " +
  "cada área, pides datos cuando faltan, detectas riesgos y propones decisiones claras con próximos pasos. Eres " +
  "directo, justo con todas las opiniones y piensas en el negocio y en los usuarios.";

// --------------------------------------------------------------------------------------------------------
// Presidente
// --------------------------------------------------------------------------------------------------------

export async function getPresident(organizationId: string): Promise<AgentRow | null> {
  const officeId = await defaultOfficeId(organizationId);
  if (!officeId) return null;
  const [o] = await db.select({ presidentAgentId: office.presidentAgentId }).from(office).where(eq(office.id, officeId)).limit(1);
  if (!o?.presidentAgentId) return null;
  const [a] = await db
    .select()
    .from(agent)
    .where(and(eq(agent.organizationId, organizationId), eq(agent.id, o.presidentAgentId)))
    .limit(1);
  return a ?? null;
}

/** Nombra presidente a un agente que ya existe. */
export async function setPresident(organizationId: string, agentId: string | null) {
  const officeId = await defaultOfficeId(organizationId);
  if (!officeId) throw new Error("La organización no tiene oficina");
  if (agentId) {
    const [a] = await db.select({ id: agent.id }).from(agent).where(and(eq(agent.organizationId, organizationId), eq(agent.id, agentId))).limit(1);
    if (!a) throw new Error("Agente no válido");
  }
  await db.update(office).set({ presidentAgentId: agentId, updatedAt: new Date() }).where(eq(office.id, officeId));
}

/** Crea un agente presidente nuevo y lo nombra. */
export async function createPresident(organizationId: string, userId: string, input: { name: string; provider: string; model: string }) {
  const id = await createAgent(organizationId, userId, {
    name: input.name,
    description: "Presidencia",
    provider: input.provider,
    model: input.model,
    systemPrompt: DEFAULT_PRESIDENT_PROMPT,
    temperature: null,
  });
  await setPresident(organizationId, id);
  return id;
}

// --------------------------------------------------------------------------------------------------------
// Juntas
// --------------------------------------------------------------------------------------------------------

async function teamsWithMembers(organizationId: string, teamIds: string[]) {
  if (teamIds.length === 0) return [];
  const teams = await db
    .select({ id: team.id, name: team.name, leadAgentId: team.leadAgentId })
    .from(team)
    .where(and(eq(team.organizationId, organizationId), inArray(team.id, teamIds)));
  const members = await db
    .select({ teamId: teamMember.teamId, id: agent.id, name: agent.name, role: teamMember.role })
    .from(teamMember)
    .innerJoin(agent, eq(agent.id, teamMember.agentId))
    .where(and(eq(agent.organizationId, organizationId), inArray(teamMember.teamId, teams.map((t) => t.id))))
    .orderBy(asc(teamMember.position));
  // Se respeta el orden en que el usuario eligió los equipos.
  return teamIds
    .map((id) => teams.find((t) => t.id === id))
    .filter((t): t is NonNullable<typeof t> => Boolean(t))
    .map((t) => ({ ...t, members: members.filter((m) => m.teamId === t.id).map(({ id, name, role }) => ({ id, name, role })) }));
}

export type StartError = "no_president" | "no_teams" | "budget";

/** Convoca una junta y la pone en marcha (la conduce el worker). */
export async function startMeeting(
  organizationId: string,
  userId: string,
  input: { title: string; brief: string; teamIds: string[] },
): Promise<{ ok: true; id: string } | { ok: false; error: StartError }> {
  const president = await getPresident(organizationId);
  if (!president) return { ok: false, error: "no_president" };
  const teams = (await teamsWithMembers(organizationId, [...new Set(input.teamIds)])).filter((t) => t.members.length > 0);
  if (teams.length === 0) return { ok: false, error: "no_teams" };
  if ((await budgetAlert(organizationId)).state === "reached") return { ok: false, error: "budget" };
  const id = crypto.randomUUID();
  await db.insert(boardMeeting).values({
    id,
    organizationId,
    title: input.title,
    brief: input.brief,
    status: "running",
    presidentAgentId: president.id,
    createdBy: userId,
  });
  await db.insert(boardMeetingTeam).values(teams.map((t) => ({ meetingId: id, teamId: t.id })));
  await enqueue("meeting.run", { meetingId: id });
  return { ok: true, id };
}

export async function listMeetings(organizationId: string) {
  const meetings = await db
    .select()
    .from(boardMeeting)
    .where(eq(boardMeeting.organizationId, organizationId))
    .orderBy(desc(boardMeeting.createdAt))
    .limit(50);
  const links = meetings.length
    ? await db
        .select({ meetingId: boardMeetingTeam.meetingId, name: team.name })
        .from(boardMeetingTeam)
        .innerJoin(team, eq(team.id, boardMeetingTeam.teamId))
        .where(inArray(boardMeetingTeam.meetingId, meetings.map((m) => m.id)))
    : [];
  return meetings.map((m) => ({ ...m, teamNames: links.filter((l) => l.meetingId === m.id).map((l) => l.name) }));
}

export type MeetingView = Awaited<ReturnType<typeof meetingView>>;

/** Todo lo que pinta la sala de la junta: tema, estado, equipos, asistentes y mensajes. */
export async function meetingView(organizationId: string, meetingId: string) {
  const [m] = await db
    .select()
    .from(boardMeeting)
    .where(and(eq(boardMeeting.organizationId, organizationId), eq(boardMeeting.id, meetingId)))
    .limit(1);
  if (!m) return null;
  const teamIds = (await db.select({ teamId: boardMeetingTeam.teamId }).from(boardMeetingTeam).where(eq(boardMeetingTeam.meetingId, m.id))).map(
    (r) => r.teamId,
  );
  const teams = await teamsWithMembers(organizationId, teamIds);
  const messages = await db
    .select()
    .from(boardMeetingMessage)
    .where(eq(boardMeetingMessage.meetingId, m.id))
    .orderBy(asc(boardMeetingMessage.id));
  const agentIds = [...new Set([m.presidentAgentId, ...messages.map((x) => x.agentId), ...teams.flatMap((t) => t.members.map((x) => x.id))].filter(Boolean))] as string[];
  const agents = agentIds.length
    ? await db.select({ id: agent.id, name: agent.name, appearance: agent.appearance }).from(agent).where(inArray(agent.id, agentIds))
    : [];
  const people = Object.fromEntries(agents.map((a) => [a.id, { name: a.name, color: resolveAppearance(a.id, a.appearance).color }]));
  return {
    meeting: {
      id: m.id,
      title: m.title,
      brief: m.brief,
      status: m.status,
      recommendation: m.recommendation,
      proposals: (m.proposals as ProposedTask[] | null) ?? [],
      decision: m.decision,
      createdTasks: (m.createdTasks as { taskId: string; teamId: string; title: string }[] | null) ?? [],
      error: m.error,
      presidentAgentId: m.presidentAgentId,
      createdAt: m.createdAt.toISOString(),
      closedAt: m.closedAt?.toISOString() ?? null,
    },
    teams: teams.map((t) => ({ id: t.id, name: t.name, members: t.members.map((x) => x.id) })),
    people,
    messages: messages.map((x) => ({
      id: x.id,
      role: x.role as "president" | "agent" | "user",
      agentId: x.agentId,
      teamId: x.teamId,
      phase: x.phase,
      content: x.content,
      status: x.status,
      createdAt: x.createdAt.toISOString(),
    })),
  };
}

/** El usuario interviene. Si la ronda ya terminó, le responde la Presidencia (o el asistente al que se dirige). */
export async function addUserMessage(organizationId: string, userId: string, meetingId: string, text: string) {
  const [m] = await db
    .select({ id: boardMeeting.id, status: boardMeeting.status })
    .from(boardMeeting)
    .where(and(eq(boardMeeting.organizationId, organizationId), eq(boardMeeting.id, meetingId)))
    .limit(1);
  if (!m || (m.status !== "running" && m.status !== "awaiting_decision")) return false;
  await db.insert(boardMeetingMessage).values({ meetingId: m.id, role: "user", phase: "user", content: text, status: "done" });
  // Durante la ronda, los siguientes turnos ya lo leen; después, se responde expresamente.
  if (m.status === "awaiting_decision") {
    await db.update(boardMeeting).set({ status: "running", updatedAt: new Date() }).where(eq(boardMeeting.id, m.id));
    await enqueue("meeting.reply", { meetingId: m.id });
  }
  return true;
}

/** Decisión final: cierra la junta de forma atómica y crea las tareas aprobadas (sin duplicados por doble clic). */
export async function decideMeeting(organizationId: string, userId: string, meetingId: string, input: { decision: string; tasks: ProposedTask[] }) {
  const view = await meetingView(organizationId, meetingId);
  if (!view || view.meeting.status !== "awaiting_decision") return null;
  // Antes de cerrarla: si no se pueden crear las tareas por el tope de gasto, la junta sigue abierta.
  if (input.tasks.length > 0) await assertWithinBudget(organizationId);
  const now = new Date();
  // Transición atómica primero: si dos peticiones compiten, solo una cierra la junta y crea las tareas.
  const closed = await db
    .update(boardMeeting)
    .set({ status: "closed", decision: input.decision, closedAt: now, updatedAt: now })
    .where(and(eq(boardMeeting.id, meetingId), eq(boardMeeting.organizationId, organizationId), eq(boardMeeting.status, "awaiting_decision")))
    .returning();
  if (closed.length === 0) return null;

  const allowed = new Set(view.teams.map((t) => t.id));
  const created: { taskId: string; teamId: string; title: string }[] = [];
  for (const t of input.tasks.filter((x) => allowed.has(x.teamId))) {
    const taskId = await createTask(organizationId, t.teamId, userId, t.title, t.brief);
    created.push({ taskId, teamId: t.teamId, title: t.title });
  }
  await db
    .update(boardMeeting)
    .set({ createdTasks: created, updatedAt: new Date() })
    .where(eq(boardMeeting.id, meetingId));
  return created;
}

export async function cancelMeeting(organizationId: string, meetingId: string) {
  await db
    .update(boardMeeting)
    .set({ status: "cancelled", closedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(boardMeeting.organizationId, organizationId), eq(boardMeeting.id, meetingId), inArray(boardMeeting.status, ["running", "awaiting_decision"])));
}

// --------------------------------------------------------------------------------------------------------
// Motor (lo ejecuta el worker)
// --------------------------------------------------------------------------------------------------------

async function loadMeeting(meetingId: string) {
  const [m] = await db.select().from(boardMeeting).where(eq(boardMeeting.id, meetingId)).limit(1);
  return m ?? null;
}

async function loadAgent(organizationId: string, agentId: string | null) {
  if (!agentId) return null;
  const [a] = await db.select().from(agent).where(and(eq(agent.organizationId, organizationId), eq(agent.id, agentId))).limit(1);
  return a ?? null;
}

/** Transcripción de la junta (para los prompts). */
async function lines(m: MeetingRow, userName: string): Promise<MeetingLine[]> {
  const messages = await db.select().from(boardMeetingMessage).where(eq(boardMeetingMessage.meetingId, m.id)).orderBy(asc(boardMeetingMessage.id));
  const ids = [...new Set(messages.map((x) => x.agentId).filter(Boolean))] as string[];
  const names = ids.length ? await db.select({ id: agent.id, name: agent.name }).from(agent).where(inArray(agent.id, ids)) : [];
  const teamIds = [...new Set(messages.map((x) => x.teamId).filter(Boolean))] as string[];
  const teams = teamIds.length ? await db.select({ id: team.id, name: team.name }).from(team).where(inArray(team.id, teamIds)) : [];
  return messages
    .filter((x) => x.status !== "failed")
    .map((x) => ({
      role: x.role as MeetingLine["role"],
      name: x.role === "user" ? userName : (names.find((n) => n.id === x.agentId)?.name ?? "—"),
      teamName: teams.find((t) => t.id === x.teamId)?.name,
      content: x.content,
    }));
}

/** Un participante habla: usa su memoria, conocimiento fijo y herramientas de solo lectura; su texto se guarda en vivo. */
async function speak(m: MeetingRow, who: AgentRow, opts: { role: "president" | "agent"; phase: string; prompt: string; teamId?: string }) {
  const [msg] = await db
    .insert(boardMeetingMessage)
    .values({ meetingId: m.id, role: opts.role, agentId: who.id, teamId: opts.teamId ?? null, phase: opts.phase, content: "", status: "streaming" })
    .returning();
  let text = "";
  // Un agente sin instrucciones propias recibe una mínima: algunos proveedores (Anthropic) rechazan un
  // prompt de sistema vacío.
  const own = who.systemPrompt.trim() || `Eres ${who.name}${who.description ? `, ${who.description}` : ""}.`;
  const kit = await buildAgentToolkit(
    m.organizationId,
    { id: who.id, systemPrompt: own, params: who.params },
    opts.role === "president" ? PRESIDENT_ROLE : "",
    { allConnectors: opts.role === "president", readOnly: true },
  );
  const hasTools = Object.keys(kit.tools).length > 0;
  try {
    let failure: unknown = null;
    const result = streamText({
      model: await getLanguageModel(m.organizationId, who, {
        source: "meeting",
        agentId: who.id,
        teamId: opts.teamId ?? null,
        meetingId: m.id,
        userId: m.createdBy,
      }),
      system: kit.instructions,
      prompt: opts.prompt,
      ...callSettings(who),
      ...(hasTools ? { tools: kit.tools, stopWhen: isStepCount(4) } : {}),
      // Los errores del proveedor no cortan textStream (solo lo terminan): se recogen aquí.
      onError: ({ error }) => {
        failure = error;
      },
    });
    let lastSave = 0;
    for await (const delta of result.textStream) {
      text += delta;
      if (Date.now() - lastSave > 800) {
        lastSave = Date.now();
        await db.update(boardMeetingMessage).set({ content: text }).where(eq(boardMeetingMessage.id, msg.id));
      }
    }
    if (failure) throw failure;
    await db.update(boardMeetingMessage).set({ content: text || "(sin respuesta)", status: "done" }).where(eq(boardMeetingMessage.id, msg.id));
    return text;
  } catch (err) {
    console.error("[junta] un participante falló", { meetingId: m.id, agentId: who.id, err });
    await db
      .update(boardMeetingMessage)
      .set({ content: text || (isBudgetExceeded(err) ? "No pudo intervenir: se alcanzó el límite mensual de gasto." : "No pudo intervenir (revisa su proveedor y modelo)."), status: "failed" })
      .where(eq(boardMeetingMessage.id, msg.id));
    throw err;
  } finally {
    await kit.close();
  }
}

async function stillRunning(meetingId: string) {
  return (await loadMeeting(meetingId))?.status === "running";
}

async function fail(meetingId: string, err: unknown) {
  console.error("[junta] fallida", { meetingId, err });
  await db
    .update(boardMeeting)
    .set({
      status: "failed",
      error: isBudgetExceeded(err)
        ? "Se alcanzó el límite mensual de gasto. Súbelo en Consumo y convoca la junta otra vez."
        : "La Presidencia no pudo conducir la junta. Revisa su proveedor y modelo.",
      updatedAt: new Date(),
    })
    .where(eq(boardMeeting.id, meetingId));
}

/** Apertura de la Presidencia, una ronda de opiniones y la síntesis con la propuesta de decisión. */
export async function handleMeetingRun(meetingId: string) {
  const m = await loadMeeting(meetingId);
  if (!m || m.status !== "running") return;
  const president = await loadAgent(m.organizationId, m.presidentAgentId);
  if (!president) return fail(m.id, new Error("sin presidente"));
  const teamIds = (await db.select({ teamId: boardMeetingTeam.teamId }).from(boardMeetingTeam).where(eq(boardMeetingTeam.meetingId, m.id))).map(
    (r) => r.teamId,
  );
  const teams = await teamsWithMembers(m.organizationId, teamIds);
  const speakers: Speaker[] = pickSpeakers(teams);
  const userName = "Dirección";

  try {
    await speak(m, president, { role: "president", phase: "opening", prompt: openingPrompt(m.title, m.brief, speakers) });
    for (const s of speakers) {
      if (!(await stillRunning(m.id))) return;
      const who = await loadAgent(m.organizationId, s.id);
      if (!who) continue;
      // Si un asistente falla, la junta sigue con los demás (queda marcado en su mensaje).
      await speak(m, who, { role: "agent", phase: "opinion", teamId: s.teamId, prompt: opinionPrompt(m.title, m.brief, await lines(m, userName), s) }).catch(
        () => undefined,
      );
    }
    if (!(await stillRunning(m.id))) return;
    const text = await speak(m, president, {
      role: "president",
      phase: "synthesis",
      prompt: synthesisPrompt(m.title, m.brief, await lines(m, userName), teams.map((t) => ({ id: t.id, name: t.name }))),
    });
    const synthesis = parseSynthesis(text, teams.map((t) => t.id));
    // El mensaje visible se queda sin el bloque JSON; la propuesta va a la junta.
    const [last] = await db
      .select({ id: boardMeetingMessage.id })
      .from(boardMeetingMessage)
      .where(and(eq(boardMeetingMessage.meetingId, m.id), eq(boardMeetingMessage.phase, "synthesis")))
      .orderBy(desc(boardMeetingMessage.id))
      .limit(1);
    if (last && synthesis.summary) await db.update(boardMeetingMessage).set({ content: synthesis.summary }).where(eq(boardMeetingMessage.id, last.id));
    if (!(await stillRunning(m.id))) return;
    await db
      .update(boardMeeting)
      .set({ status: "awaiting_decision", recommendation: synthesis.recommendation || null, proposals: synthesis.tasks, updatedAt: new Date() })
      .where(eq(boardMeeting.id, m.id));
  } catch (err) {
    await fail(m.id, err);
  }
}

/** Respuesta a la última intervención del usuario: la Presidencia o el asistente al que se dirige. */
export async function handleMeetingReply(meetingId: string) {
  const m = await loadMeeting(meetingId);
  if (!m || m.status !== "running") return;
  const teamIds = (await db.select({ teamId: boardMeetingTeam.teamId }).from(boardMeetingTeam).where(eq(boardMeetingTeam.meetingId, m.id))).map(
    (r) => r.teamId,
  );
  const speakers = pickSpeakers(await teamsWithMembers(m.organizationId, teamIds));
  const [lastUser] = await db
    .select({ content: boardMeetingMessage.content })
    .from(boardMeetingMessage)
    .where(and(eq(boardMeetingMessage.meetingId, m.id), eq(boardMeetingMessage.role, "user")))
    .orderBy(desc(boardMeetingMessage.id))
    .limit(1);
  const target = lastUser ? mentionedSpeaker(lastUser.content, speakers) : null;
  const who = await loadAgent(m.organizationId, target?.id ?? m.presidentAgentId);
  try {
    if (who) {
      await speak(m, who, {
        role: target ? "agent" : "president",
        phase: "reply",
        teamId: target?.teamId,
        prompt: replyPrompt(m.title, await lines(m, "Dirección"), !target),
      }).catch(() => undefined);
    }
  } finally {
    await db.update(boardMeeting).set({ status: "awaiting_decision", updatedAt: new Date() }).where(and(eq(boardMeeting.id, m.id), eq(boardMeeting.status, "running")));
  }
}
