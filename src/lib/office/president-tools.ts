import "server-only";
import { dynamicTool, type ToolSet } from "ai";
import { and, desc, eq } from "drizzle-orm";
import { z } from "zod";
import { isBudgetExceeded } from "@/lib/usage/budget-rules";
import { db } from "@/db";
import { mcpServer, skill, task, team, teamMcpServer, teamSkill } from "@/db/schema";
import { listConnectors } from "@/lib/connectors";
import { githubConfig, listInstallationRepos, listInstallations } from "@/lib/github";
import { isRepoFullName } from "@/lib/github/core";
import { createTask } from "@/lib/office/orchestrator";
import { listSkills, skillUsage } from "@/lib/skills";
import { teamLoads } from "@/lib/office/dispatch";
import { digest } from "@/lib/office/direction-rules";
import { listDepartments, listTeams, setTeamCodeSettings, teamMembers } from "@/lib/office/teams";

/**
 * Herramientas de gestión de la Presidencia: ve toda la organización (equipos, conectores, repositorios) y
 * puede dar a un equipo un conector o un repositorio y encargarle una tarea. Todo filtra por organización.
 * Las de consulta no piden permiso; las que cambian algo, sí (regla general: el usuario aprueba lo que
 * modifica; puede marcar "Permitir siempre").
 */
export const PRESIDENT_TOOLS = {
  overview: "office_overview",
  repos: "list_github_repositories",
  assignConnector: "assign_connector_to_team",
  setRepo: "set_team_repository",
  createTask: "create_team_task",
  tasks: "list_team_tasks",
  assignSkill: "assign_skill_to_team",
} as const;
const READ_ONLY = new Set<string>([PRESIDENT_TOOLS.overview, PRESIDENT_TOOLS.repos, PRESIDENT_TOOLS.tasks]);

export function presidentToolNeedsApproval(name: string): boolean {
  return !READ_ONLY.has(name);
}

async function teamOf(organizationId: string, teamId: string) {
  const [t] = await db
    .select()
    .from(team)
    .where(and(eq(team.organizationId, organizationId), eq(team.id, teamId)))
    .limit(1);
  return t ?? null;
}

export function presidentTools(organizationId: string, userId: string): ToolSet {
  return {
    [PRESIDENT_TOOLS.overview]: dynamicTool({
      description:
        "Muestra toda la organización: departamentos, equipos (miembros, categoría, conectores y repositorio de cada uno), skills y carga de trabajo, todos los conectores, la biblioteca de skills y las cuentas de GitHub vinculadas. Úsalo antes de gestionar.",
      inputSchema: z.object({}),
      execute: async () => {
        const [departments, teams, connectors, installs, loads, skills, usage] = await Promise.all([
          listDepartments(organizationId),
          listTeams(organizationId),
          listConnectors(organizationId),
          listInstallations(organizationId),
          teamLoads(organizationId),
          listSkills(organizationId),
          skillUsage(organizationId),
        ]);
        const depName = new Map(departments.map((d) => [d.id, d.name]));
        return {
          teams: await Promise.all(
            teams.map(async (t) => ({
              id: t.id,
              name: t.name,
              category: t.category,
              department: depName.get(t.departmentId) ?? null,
              members: (await teamMembers(organizationId, t.id)).map((m) => `${m.name}${m.role ? ` (${m.role})` : ""}`),
              connectors: connectors.filter((c) => c.teamIds.includes(t.id)).map((c) => c.name),
              repository: t.repoFullName,
              codeWorkspace: t.workspace,
              skills: skills.filter((s) => usage.teams.some((u) => u.skillId === s.id && u.id === t.id)).map((s) => s.name),
              load: { running: loads.find((l) => l.id === t.id)?.running ?? 0, queued: loads.find((l) => l.id === t.id)?.queued ?? 0, max: t.maxActiveTasks },
            })),
          ),
          connectors: connectors.map((c) => ({ id: c.id, name: c.name, status: c.status, teams: teams.filter((t) => c.teamIds.includes(t.id)).map((t) => t.name) })),
          skills: skills.map((s) => ({ name: s.name, description: s.description })),
          githubAccounts: installs.map((i) => ({ installationId: i.installationId, account: i.accountLogin })),
        };
      },
    }),
    [PRESIDENT_TOOLS.repos]: dynamicTool({
      description: "Lista los repositorios de GitHub a los que tiene acceso la organización (por la GitHub App instalada), para poder asignarlos a equipos.",
      inputSchema: z.object({ installationId: z.string().optional().describe("Cuenta de GitHub concreta (de office_overview); vacío = todas") }),
      execute: async (input) => {
        const cfg = githubConfig();
        if (!cfg) return { error: "La GitHub App no está configurada en esta instalación (Conectores → GitHub)." };
        const wanted = (input as { installationId?: string }).installationId;
        const installs = (await listInstallations(organizationId)).filter((i) => !wanted || i.installationId === wanted);
        if (installs.length === 0) return { error: "No hay ninguna cuenta de GitHub vinculada (Conectores → GitHub → Instalar)." };
        const result = [];
        for (const i of installs) {
          try {
            const repos = await listInstallationRepos(cfg, i.installationId);
            result.push({ installationId: i.installationId, account: i.accountLogin, repositories: repos.map((r) => ({ fullName: r.fullName, private: r.private, defaultBranch: r.defaultBranch, description: r.description })) });
          } catch (err) {
            result.push({ installationId: i.installationId, account: i.accountLogin, error: err instanceof Error ? err.message.slice(0, 200) : "error" });
          }
        }
        return { accounts: result };
      },
    }),
    [PRESIDENT_TOOLS.assignConnector]: dynamicTool({
      description: "Da (o quita) un conector a un equipo: todos sus agentes reciben (o pierden) sus herramientas. Ids de office_overview.",
      inputSchema: z.object({
        connectorId: z.string().min(1).max(100),
        teamId: z.string().min(1).max(100),
        remove: z.boolean().optional().describe("true para quitarlo en vez de darlo"),
      }),
      execute: async (input) => {
        const { connectorId, teamId, remove } = input as { connectorId: string; teamId: string; remove?: boolean };
        const t = await teamOf(organizationId, teamId);
        const [c] = await db
          .select({ id: mcpServer.id, name: mcpServer.name })
          .from(mcpServer)
          .where(and(eq(mcpServer.organizationId, organizationId), eq(mcpServer.id, connectorId)))
          .limit(1);
        if (!t || !c) return { error: "Equipo o conector no encontrado en esta organización." };
        if (remove) await db.delete(teamMcpServer).where(and(eq(teamMcpServer.teamId, t.id), eq(teamMcpServer.mcpServerId, c.id)));
        else await db.insert(teamMcpServer).values({ teamId: t.id, mcpServerId: c.id }).onConflictDoNothing();
        return { ok: true, team: t.name, connector: c.name, action: remove ? "removed" : "assigned" };
      },
    }),
    [PRESIDENT_TOOLS.setRepo]: dynamicTool({
      description:
        "Asigna a un equipo un repositorio de GitHub (de list_github_repositories) para que trabaje en él: activa su espacio de trabajo y sus tareas abren pull requests. repoFullName vacío lo desvincula.",
      inputSchema: z.object({
        teamId: z.string().min(1).max(100),
        repoFullName: z.string().max(200).describe("owner/repo; cadena vacía para quitarlo"),
        baseBranch: z.string().max(200).optional(),
      }),
      execute: async (input) => {
        const { teamId, repoFullName, baseBranch } = input as { teamId: string; repoFullName: string; baseBranch?: string };
        const t = await teamOf(organizationId, teamId);
        if (!t) return { error: "Equipo no encontrado en esta organización." };
        if (!repoFullName) {
          await setTeamCodeSettings(organizationId, t.id, { repoFullName: null, githubInstallationId: null, baseBranch: null });
          return { ok: true, team: t.name, repository: null };
        }
        if (!isRepoFullName(repoFullName)) return { error: "Formato no válido: usa owner/repo." };
        const cfg = githubConfig();
        if (!cfg) return { error: "La GitHub App no está configurada (Conectores → GitHub)." };
        // Solo repos a los que llega una instalación vinculada a ESTA organización.
        for (const i of await listInstallations(organizationId)) {
          const repos = await listInstallationRepos(cfg, i.installationId).catch(() => []);
          const found = repos.find((r) => r.fullName.toLowerCase() === repoFullName.toLowerCase());
          if (found) {
            await setTeamCodeSettings(organizationId, t.id, {
              workspace: true,
              repoFullName: found.fullName,
              githubInstallationId: i.installationId,
              baseBranch: baseBranch || found.defaultBranch,
            });
            return { ok: true, team: t.name, repository: found.fullName, baseBranch: baseBranch || found.defaultBranch };
          }
        }
        return { error: "La GitHub App no tiene acceso a ese repositorio. Concédeselo en GitHub o usa list_github_repositories." };
      },
    }),
    [PRESIDENT_TOOLS.tasks]: dynamicTool({
      description: "Lista las tareas recientes de la organización (o de un equipo) con su estado, por qué están paradas y su resultado resumido.",
      inputSchema: z.object({ teamId: z.string().max(100).optional().describe("Vacío = todos los equipos") }),
      execute: async (input) => {
        const { teamId } = input as { teamId?: string };
        const rows = await db
          .select({ id: task.id, title: task.title, team: team.name, status: task.status, priority: task.priority, parentTaskId: task.parentTaskId, error: task.error, result: task.result, createdAt: task.createdAt })
          .from(task)
          .innerJoin(team, eq(team.id, task.teamId))
          .where(and(eq(task.organizationId, organizationId), teamId ? eq(task.teamId, teamId) : undefined))
          .orderBy(desc(task.createdAt))
          .limit(30);
        return { tasks: rows.map((r) => ({ ...r, result: r.result ? digest(r.result, 600) : null })) };
      },
    }),
    [PRESIDENT_TOOLS.assignSkill]: dynamicTool({
      description: "Da (o quita) una skill de la biblioteca a un equipo de forma permanente: la tendrán todos sus miembros. Nombre exacto de office_overview.",
      inputSchema: z.object({
        skillName: z.string().min(1).max(64),
        teamId: z.string().min(1).max(100),
        remove: z.boolean().optional().describe("true para quitarla en vez de darla"),
      }),
      execute: async (input) => {
        const { skillName, teamId, remove } = input as { skillName: string; teamId: string; remove?: boolean };
        const t = await teamOf(organizationId, teamId);
        const [s] = await db
          .select({ id: skill.id, name: skill.name })
          .from(skill)
          .where(and(eq(skill.organizationId, organizationId), eq(skill.name, skillName)))
          .limit(1);
        if (!t || !s) return { error: "Equipo o skill no encontrados en esta organización." };
        if (remove) await db.delete(teamSkill).where(and(eq(teamSkill.teamId, t.id), eq(teamSkill.skillId, s.id)));
        else await db.insert(teamSkill).values({ teamId: t.id, skillId: s.id }).onConflictDoNothing();
        return { ok: true, team: t.name, skill: s.name, action: remove ? "removed" : "assigned" };
      },
    }),
    [PRESIDENT_TOOLS.createTask]: dynamicTool({
      description:
        "Encarga una tarea a un equipo (el equipo la planifica y la ejecuta). El brief debe ser autosuficiente: objetivo, alcance, requisitos y criterios de aceptación. Asigna antes el conector o el repositorio que necesite.",
      inputSchema: z.object({
        teamId: z.string().min(1).max(100),
        title: z.string().min(1).max(120),
        brief: z.string().min(1).max(20_000),
        priority: z.enum(["urgent", "normal", "low"]).optional().describe("Turno en la cola del equipo; por defecto normal"),
      }),
      execute: async (input) => {
        const { teamId, title, brief, priority } = input as { teamId: string; title: string; brief: string; priority?: "urgent" | "normal" | "low" };
        const t = await teamOf(organizationId, teamId);
        if (!t) return { error: "Equipo no encontrado en esta organización." };
        try {
          const taskId = await createTask(organizationId, t.id, userId, title, brief, { priority: priority === "urgent" ? 0 : priority === "low" ? 2 : 1 });
          return { ok: true, taskId, team: t.name, title };
        } catch (err) {
          if (isBudgetExceeded(err)) return { error: "Se alcanzó el límite mensual de gasto de la organización: no se pueden crear tareas hasta que un admin lo suba en Consumo." };
          throw err;
        }
      },
    }),
  };
}

export const PRESIDENT_POWERS_INSTRUCTIONS = `# Tus poderes como Presidencia
Tienes acceso a TODOS los conectores de la organización y herramientas de gestión:
- \`office_overview\`: el estado completo (equipos, miembros, conectores, repositorios, cuentas de GitHub).
- \`list_github_repositories\`: los repositorios disponibles.
- \`assign_connector_to_team\` y \`set_team_repository\`: dar a un equipo el conector o el repositorio que necesita para una tarea.
- \`assign_skill_to_team\`: dar a un equipo una skill de la biblioteca.
- \`create_team_task\`: encargarle la tarea al equipo adecuado, mirando su especialidad y su carga.
- \`list_team_tasks\`: cómo van las tareas. Las de los equipos que diriges las revisas tú sola: plan, fallos y entrega.
Para gestionar algo, consulta primero \`office_overview\`, asigna lo necesario y después crea la tarea con un brief completo. Explica al usuario qué has hecho.`;
