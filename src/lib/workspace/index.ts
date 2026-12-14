import "server-only";
import type { Experimental_SandboxSession } from "@ai-sdk/provider-utils";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/db";
import { task as taskTable, taskChange, team as teamTable } from "@/db/schema";
import { serverEnv } from "@/env";
import { branchNameFor } from "@/lib/github/core";
import { githubFetch, teamGitHubToken } from "@/lib/github";
import { applyChanges, diffFiles, type Change, type FileMap } from "./files";
import { loadBaseFiles, openPullRequest, resolveBaseSha } from "./repo";
import {
  createWorkspaceSandbox,
  readWorkspace,
  workspaceBashTool,
  workspaceInstructions,
  type SandboxKind,
  type WorkspaceSandbox,
} from "./sandbox";

export function sandboxKind(): SandboxKind {
  return serverEnv().MYOFICINA_SANDBOX ?? "just-bash";
}

type TaskRow = typeof taskTable.$inferSelect;
type TeamRow = typeof teamTable.$inferSelect;

export async function taskChanges(taskId: string): Promise<Change[]> {
  return db
    .select({ path: taskChange.path, content: taskChange.content, baseContent: taskChange.baseContent })
    .from(taskChange)
    .where(eq(taskChange.taskId, taskId))
    .orderBy(asc(taskChange.path));
}

export type PreparedWorkspace = {
  sandbox: WorkspaceSandbox;
  base: FileMap;
  bash: Awaited<ReturnType<typeof workspaceBashTool>>;
  instructions: string;
};

/**
 * Espacio de trabajo de un paso: archivos del repo en el commit base (fijado al primer paso) + los cambios
 * que ya hicieron los compañeros. Sin estado entre trabajos de la cola: se reconstruye en cada paso.
 */
export async function prepareWorkspace(t: TaskRow, team: TeamRow): Promise<PreparedWorkspace> {
  let base: FileMap = new Map();
  if (team.repoFullName) {
    // Para leer basta un token de solo lectura limitado a ese repo.
    const token = await teamGitHubToken(t.organizationId, team.githubInstallationId, { repo: team.repoFullName, readOnly: true });
    if (!token) throw new Error("El equipo tiene repositorio pero su instalación de GitHub no está vinculada");
    let sha = t.baseSha;
    if (!sha) {
      sha = await resolveBaseSha(githubFetch, token, team.repoFullName, team.baseBranch ?? "main");
      await db.update(taskTable).set({ baseSha: sha }).where(eq(taskTable.id, t.id));
      t.baseSha = sha;
    }
    base = await loadBaseFiles(githubFetch, token, team.repoFullName, sha);
  }
  const current = applyChanges(base, await taskChanges(t.id));
  const kind = sandboxKind();
  const sandbox = await createWorkspaceSandbox(kind, current);
  return {
    sandbox,
    base,
    bash: await workspaceBashTool(sandbox.session),
    instructions: workspaceInstructions(kind, team.repoFullName),
  };
}

/**
 * Guarda el estado del espacio de trabajo como diferencias respecto al commit base. Solo toca las filas que
 * cambiaron (su `updatedAt` dice qué archivo se tocó el último: el monitor en vivo lo usa).
 */
export async function captureWorkspace(taskId: string, base: FileMap, session: Experimental_SandboxSession) {
  const changes = diffFiles(base, await readWorkspace(session));
  await db.transaction(async (tx) => {
    const before = new Map(
      (await tx.select({ path: taskChange.path, content: taskChange.content }).from(taskChange).where(eq(taskChange.taskId, taskId))).map(
        (r) => [r.path, r.content],
      ),
    );
    const keep = new Set(changes.map((c) => c.path));
    const gone = [...before.keys()].filter((p) => !keep.has(p));
    if (gone.length) await tx.delete(taskChange).where(and(eq(taskChange.taskId, taskId), inArray(taskChange.path, gone)));
    const now = new Date();
    for (const c of changes) {
      if (before.has(c.path) && before.get(c.path) === c.content) continue;
      await tx
        .insert(taskChange)
        .values({ taskId, ...c, updatedAt: now })
        .onConflictDoUpdate({ target: [taskChange.taskId, taskChange.path], set: { content: c.content, baseContent: c.baseContent, updatedAt: now } });
    }
  });
  return changes.length;
}

export type PrResult = { ok: true; url: string } | { ok: false; error: "not_ready" | "no_changes" | "no_github" | "failed" };

/** Evita peticiones duplicadas simultáneas para la misma tarea dentro del mismo proceso. */
const openingPr = new Set<string>();

/** Abre el PR de una tarea terminada (una sola vez). */
export async function openTaskPullRequest(organizationId: string, taskId: string): Promise<PrResult> {
  if (openingPr.has(taskId)) return { ok: false, error: "not_ready" };
  openingPr.add(taskId);
  try {
    const [t] = await db
      .select()
      .from(taskTable)
      .where(and(eq(taskTable.id, taskId), eq(taskTable.organizationId, organizationId)))
      .limit(1);
    if (!t || t.status !== "completed" || t.prUrl || !t.baseSha) return { ok: false, error: "not_ready" };
    const [team] = await db.select().from(teamTable).where(eq(teamTable.id, t.teamId)).limit(1);
    if (!team?.repoFullName) return { ok: false, error: "not_ready" };
    const changes = await taskChanges(t.id);
    if (changes.length === 0) return { ok: false, error: "no_changes" };
    const token = await teamGitHubToken(organizationId, team.githubInstallationId, { repo: team.repoFullName });
    if (!token) return { ok: false, error: "no_github" };

    try {
      const url = await openPullRequest(githubFetch, token, {
        repo: team.repoFullName,
        baseBranch: team.baseBranch ?? "main",
        baseSha: t.baseSha,
        branch: branchNameFor(t.title, t.id),
        title: t.title,
        body: `${t.result ?? ""}\n\n---\nEncargo:\n${t.brief}\n\n_Propuesto por el equipo «${team.name}» de MyOficina._`,
        changes,
      });
      // Condicional: solo guarda la URL si ninguna otra petición la guardó antes.
      const updated = await db
        .update(taskTable)
        .set({ prUrl: url, updatedAt: new Date() })
        .where(and(eq(taskTable.id, t.id), isNull(taskTable.prUrl)))
        .returning();
      return { ok: true, url: updated[0]?.prUrl ?? url };
    } catch (err) {
      console.error("[pr] no se pudo abrir el pull request", { taskId, err });
      return { ok: false, error: "failed" };
    }
  } finally {
    openingPr.delete(taskId);
  }
}
