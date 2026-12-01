/**
 * Juntas de decisión: textos que se mandan a cada participante y lectura de la síntesis del presidente.
 * Funciones puras (probadas en prompts.test.ts).
 */

export type Speaker = { id: string; name: string; role: string; teamId: string; teamName: string };
export type MeetingLine = { role: "president" | "agent" | "user"; name: string; teamName?: string; content: string };
export type ProposedTask = { teamId: string; title: string; brief: string };
export type Synthesis = { summary: string; recommendation: string; tasks: ProposedTask[] };

/** Máximo de asistentes que opinan en una ronda (coste y duración acotados). */
export const MAX_SPEAKERS = 12;

/** Transcripción legible de la junta para los prompts. */
export function transcript(lines: MeetingLine[]): string {
  return lines
    .filter((l) => l.content.trim())
    .map((l) => {
      const who = l.role === "user" ? `${l.name} (quien convoca la junta)` : l.role === "president" ? `${l.name} (Presidencia)` : `${l.name}${l.teamName ? ` (${l.teamName})` : ""}`;
      return `### ${who}\n${l.content.trim()}`;
    })
    .join("\n\n");
}

const participantsList = (speakers: Speaker[]) => speakers.map((s) => `- ${s.name} — ${s.role || "miembro"} del equipo ${s.teamName}`).join("\n");

/** Instrucciones de rol del presidente (se añaden a su prompt de sistema). */
export const PRESIDENT_ROLE =
  "Presides las juntas de decisión de la empresa. Eres neutral, concreto y orientado a decidir: das la palabra, " +
  "detectas acuerdos y desacuerdos, y propones una decisión clara con próximos pasos. Escribes en el idioma del tema.";

/** Apertura: el presidente presenta el tema y plantea las preguntas a los asistentes. */
export function openingPrompt(title: string, brief: string, speakers: Speaker[]): string {
  return [
    `Abres una junta de decisión sobre: «${title}».`,
    `Contexto que plantea quien la convoca:\n${brief}`,
    `Asistentes:\n${participantsList(speakers)}`,
    "Preséntalo en pocas líneas: qué hay que decidir, qué esperas de cada área y 2-4 preguntas concretas que cada asistente debe responder desde su especialidad. No respondas tú las preguntas.",
  ].join("\n\n");
}

/** Turno de un asistente: opina desde su rol a la vista de lo dicho hasta ahora. */
export function opinionPrompt(title: string, brief: string, lines: MeetingLine[], speaker: Speaker): string {
  return [
    `Estás en una junta de decisión de tu empresa sobre: «${title}». Participas como ${speaker.role || "miembro"} del equipo ${speaker.teamName}.`,
    `Contexto:\n${brief}`,
    `Lo dicho hasta ahora:\n${transcript(lines)}`,
    "Te toca. Responde a las preguntas de la Presidencia desde tu especialidad: tu opinión y por qué, lo que sabes o investigarías del tema, riesgos, alternativas y qué haría tu equipo si se aprueba (con un esfuerzo aproximado). Si coincides con alguien, dilo en una línea y aporta algo nuevo. Sé breve: máximo 200 palabras, en viñetas si ayuda.",
  ].join("\n\n");
}

/** Síntesis: el presidente resume y propone decisión y tareas por equipo (con un bloque JSON al final). */
export function synthesisPrompt(title: string, brief: string, lines: MeetingLine[], teams: { id: string; name: string }[]): string {
  return [
    `Cierras la ronda de la junta sobre: «${title}».`,
    `Contexto:\n${brief}`,
    `Transcripción:\n${transcript(lines)}`,
    `Equipos presentes (id: nombre):\n${teams.map((t) => `- ${t.id}: ${t.name}`).join("\n")}`,
    [
      "Escribe para quien convoca la junta:",
      "1. **Resumen** de las posturas (quién opina qué, en pocas líneas).",
      "2. **A favor** y **En contra / riesgos**.",
      "3. **Recomendación** de la Presidencia: qué decidir y por qué.",
      "4. **Próximos pasos** por equipo.",
      "Termina SIEMPRE con un bloque ```json con este formato (tareas solo para equipos presentes, con un encargo autosuficiente):",
      '```json\n{"recommendation": "una o dos frases con la decisión recomendada", "tasks": [{"teamId": "id del equipo", "title": "título corto", "brief": "encargo detallado: objetivo, alcance, requisitos y criterios de aceptación"}]}\n```',
    ].join("\n"),
  ].join("\n\n");
}

/** Respuesta a una intervención del usuario tras la ronda (de la Presidencia o del agente al que se dirige). */
export function replyPrompt(title: string, lines: MeetingLine[], asPresident: boolean): string {
  return [
    `Junta de decisión sobre: «${title}».`,
    `Transcripción:\n${transcript(lines)}`,
    asPresident
      ? "Quien convoca la junta acaba de intervenir (último mensaje). Respóndele como Presidencia: aclara, matiza la recomendación si procede y, si cambia la decisión, dilo explícitamente. Breve."
      : "Quien convoca la junta te ha preguntado directamente (último mensaje). Respóndele desde tu especialidad, breve y concreto.",
  ].join("\n\n");
}

/** Lee la síntesis: el texto visible (sin el bloque JSON), la recomendación y las tareas válidas. */
export function parseSynthesis(text: string, teamIds: string[]): Synthesis {
  const blocks = [...text.matchAll(/```json\s*([\s\S]*?)```/gi)];
  const last = blocks.at(-1);
  const summary = (last ? text.slice(0, last.index) + text.slice(last.index! + last[0].length) : text).trim();
  let recommendation = "";
  let tasks: ProposedTask[] = [];
  if (last) {
    try {
      const json = JSON.parse(last[1]) as { recommendation?: unknown; tasks?: unknown };
      recommendation = typeof json.recommendation === "string" ? json.recommendation.trim() : "";
      tasks = (Array.isArray(json.tasks) ? json.tasks : [])
        .filter((t): t is ProposedTask => !!t && typeof t === "object" && typeof t.teamId === "string" && typeof t.title === "string" && typeof t.brief === "string")
        .filter((t) => teamIds.includes(t.teamId) && t.title.trim() && t.brief.trim())
        .map((t) => ({ teamId: t.teamId, title: t.title.trim().slice(0, 120), brief: t.brief.trim().slice(0, 20_000) }));
    } catch {
      // Bloque JSON inválido: queda el texto; las tareas se pueden escribir a mano.
    }
  }
  return { summary, recommendation, tasks };
}

/** ¿El usuario se dirige a un asistente concreto? ("@Nombre …" o empezar por su nombre). */
export function mentionedSpeaker(message: string, speakers: Speaker[]): Speaker | null {
  const text = message.trim().toLocaleLowerCase();
  const byLength = [...speakers].sort((a, b) => b.name.length - a.name.length);
  return (
    byLength.find((s) => text.includes(`@${s.name.toLocaleLowerCase()}`)) ??
    byLength.find((s) => text.startsWith(`${s.name.toLocaleLowerCase()},`) || text.startsWith(`${s.name.toLocaleLowerCase()}:`)) ??
    null
  );
}

/** Asistentes de la junta: los miembros de los equipos elegidos (líder primero), sin repetir y con tope. */
export function pickSpeakers(
  teams: { id: string; name: string; leadAgentId: string | null; members: { id: string; name: string; role: string }[] }[],
): Speaker[] {
  const out: Speaker[] = [];
  const seen = new Set<string>();
  for (const t of teams) {
    const ordered = [...t.members.filter((m) => m.id === t.leadAgentId), ...t.members.filter((m) => m.id !== t.leadAgentId)];
    for (const m of ordered) {
      if (seen.has(m.id) || out.length >= MAX_SPEAKERS) continue;
      seen.add(m.id);
      out.push({ id: m.id, name: m.name, role: m.role, teamId: t.id, teamName: t.name });
    }
  }
  return out;
}
