import "server-only";
import { and, asc, desc, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/db";
import { task, taskChange, taskStep } from "@/db/schema";
import { extractCodeFiles, type TaskFile } from "@/lib/workspace/preview";

/** Límites de lo que viaja al monitor en cada consulta (se consulta cada segundo y medio). */
const MAX_FILES = 40;
const MAX_BYTES = 600_000;

export type AgentWork = {
  step: { id: string; title: string; status: string; text: string; startedAt: string | null; finishedAt: string | null };
  task: { id: string; title: string; teamId: string };
  files: TaskFile[];
  /** Archivo en el que está trabajando (el último que cambió o que escribió). */
  current: string | null;
  source: "workspace" | "answers";
};

/**
 * Lo que está haciendo un agente: su paso en curso o, si no, el último de la última media hora, con el texto
 * que lleva escrito y los archivos de la tarea (los del espacio de trabajo o los que escribe en su respuesta).
 */
export async function agentWork(organizationId: string, agentId: string): Promise<AgentWork | null> {
  const select = {
    stepId: taskStep.id,
    stepTitle: taskStep.title,
    status: taskStep.status,
    output: taskStep.output,
    startedAt: taskStep.startedAt,
    finishedAt: taskStep.finishedAt,
    taskId: task.id,
    taskTitle: task.title,
    teamId: task.teamId,
  };
  const base = and(eq(taskStep.agentId, agentId), eq(task.organizationId, organizationId));
  const [active] = await db
    .select(select)
    .from(taskStep)
    .innerJoin(task, eq(task.id, taskStep.taskId))
    .where(and(base, inArray(taskStep.status, ["running", "awaiting_approval"])))
    .orderBy(desc(taskStep.startedAt))
    .limit(1);
  const [row] = active
    ? [active]
    : await db
        .select(select)
        .from(taskStep)
        .innerJoin(task, eq(task.id, taskStep.taskId))
        .where(and(base, eq(taskStep.status, "completed")))
        .orderBy(desc(taskStep.finishedAt))
        .limit(1);
  if (!row || (!active && !(row.finishedAt && Date.now() - row.finishedAt.getTime() < 30 * 60_000))) return null;

  const text = row.output ?? "";
  // Archivos: los del espacio de trabajo (el más reciente es el que está tocando) o los de su respuesta.
  const changes = await db
    .select({ path: taskChange.path, content: taskChange.content, updatedAt: taskChange.updatedAt })
    .from(taskChange)
    .where(and(eq(taskChange.taskId, row.taskId), isNotNull(taskChange.content)))
    .orderBy(desc(taskChange.updatedAt), asc(taskChange.path));
  let files: TaskFile[];
  let current: string | null;
  let source: AgentWork["source"];
  if (changes.length) {
    files = changes.map((c) => ({ path: c.path, content: c.content! }));
    current = files[0]?.path ?? null;
    source = "workspace";
  } else {
    files = extractCodeFiles([text]);
    // El que aparece más tarde en el texto es el que está escribiendo.
    current = files.reduce<{ path: string | null; at: number }>(
      (best, f) => {
        const at = text.lastIndexOf(f.content.slice(0, 80));
        return at > best.at ? { path: f.path, at } : best;
      },
      { path: null, at: -1 },
    ).path;
    source = "answers";
  }
  let bytes = 0;
  files = files
    .slice(0, MAX_FILES)
    .filter((f) => (bytes += f.content.length) <= MAX_BYTES)
    .sort((a, b) => a.path.localeCompare(b.path));

  return {
    step: {
      id: row.stepId,
      title: row.stepTitle,
      status: row.status,
      text,
      startedAt: row.startedAt?.toISOString() ?? null,
      finishedAt: row.finishedAt?.toISOString() ?? null,
    },
    task: { id: row.taskId, title: row.taskTitle, teamId: row.teamId },
    files,
    current,
    source,
  };
}

/** Contexto para el chat: en qué tarea y paso está y un extracto de lo último que escribió. */
export function workContextInstructions(w: AgentWork | null): string {
  if (!w) return "";
  const done = w.step.status === "completed";
  const excerpt = w.step.text.slice(-1500).trim();
  return [
    `Contexto de tu trabajo en la oficina: ${done ? "acabas de terminar" : "estás trabajando en"} el paso «${w.step.title}» de la tarea «${w.task.title}».`,
    w.files.length ? `Archivos de la tarea: ${w.files.map((f) => f.path).join(", ")}.` : "",
    excerpt ? `Lo último que escribiste en ese paso:\n"""\n${excerpt}\n"""` : "",
    "Si te preguntan qué haces, explícalo con este contexto. No inventes progreso que no aparece aquí.",
  ]
    .filter(Boolean)
    .join("\n");
}
