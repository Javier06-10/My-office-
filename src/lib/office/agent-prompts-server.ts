import "server-only";
import { and, asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { agent, organization, team, teamMember } from "@/db/schema";
import es from "@/i18n/dictionaries/es";
import { getPresident } from "@/lib/board";
import { PRESETS, mergeTuning, parseParams } from "@/lib/providers/params";
import { buildAgentPrompt, type AgentProfile } from "./agent-prompts";

/** Perfil de cada agente de la organización: su primer equipo (rol, área, liderazgo, código) y la empresa. */
async function profiles(organizationId: string, agentIds?: string[]) {
  const agents = await db
    .select({ id: agent.id, name: agent.name, description: agent.description, systemPrompt: agent.systemPrompt })
    .from(agent)
    .where(agentIds ? and(eq(agent.organizationId, organizationId), inArray(agent.id, agentIds)) : eq(agent.organizationId, organizationId))
    .orderBy(asc(agent.createdAt));
  const memberships = await db
    .select({
      agentId: teamMember.agentId,
      role: teamMember.role,
      teamName: team.name,
      category: team.category,
      leadAgentId: team.leadAgentId,
      workspace: team.workspace,
    })
    .from(teamMember)
    .innerJoin(team, eq(team.id, teamMember.teamId))
    .where(eq(team.organizationId, organizationId))
    .orderBy(asc(teamMember.position));
  const [org] = await db.select({ name: organization.name }).from(organization).where(eq(organization.id, organizationId)).limit(1);
  // Especialidad del catálogo de agentes por área (si el nombre coincide con uno sugerido).
  const catalog = Object.values(es.categoryAgents).flat();
  return agents.map((a) => {
    const m = memberships.find((x) => x.agentId === a.id);
    const fromCatalog = catalog.find((c) => c.name.toLocaleLowerCase() === a.name.toLocaleLowerCase())?.expertise;
    const profile: AgentProfile = {
      name: a.name,
      role: m?.role || a.description,
      expertise: fromCatalog ?? (a.description && a.description !== m?.role ? a.description : undefined),
      teamName: m?.teamName,
      category: m?.category,
      isLead: m ? m.leadAgentId === a.id : false,
      workspace: m?.workspace ?? false,
      companyName: org?.name,
    };
    return { agent: a, profile };
  });
}

/** Instrucciones sugeridas para un agente (no las guarda). */
export async function suggestedPrompt(organizationId: string, agentId: string): Promise<string | null> {
  const [p] = await profiles(organizationId, [agentId]);
  return p ? buildAgentPrompt(p.profile) : null;
}

/**
 * Escribe las instrucciones generadas a los agentes de la organización (salvo la Presidencia, que tiene las
 * suyas). Con `onlyEmpty`, solo a los que no tienen. Devuelve cuántos agentes se actualizaron.
 */
export async function applySuggestedPrompts(organizationId: string, opts: { onlyEmpty: boolean }) {
  const president = await getPresident(organizationId);
  const list = (await profiles(organizationId)).filter((p) => p.agent.id !== president?.id && (!opts.onlyEmpty || !p.agent.systemPrompt.trim()));
  for (const p of list) {
    await db
      .update(agent)
      .set({ systemPrompt: buildAgentPrompt(p.profile), updatedAt: new Date() })
      .where(and(eq(agent.organizationId, organizationId), eq(agent.id, p.agent.id)));
  }
  return list.length;
}

/**
 * Aplica un preajuste de parámetros (Preciso, Equilibrado, Máximo rendimiento) a todos los agentes de la
 * organización, Presidencia incluida. A los de Anthropic no se les pone temperatura: Sonnet/Opus 5.5 la ignoran.
 */
export async function applyPresetToAll(organizationId: string, key: keyof typeof PRESETS) {
  const preset = PRESETS[key];
  const agents = await db
    .select({ id: agent.id, provider: agent.provider, params: agent.params })
    .from(agent)
    .where(eq(agent.organizationId, organizationId));
  for (const a of agents) {
    await db
      .update(agent)
      .set({ params: mergeTuning(parseParams(a.params), preset.params), temperature: a.provider === "anthropic" ? null : preset.temperature, updatedAt: new Date() })
      .where(and(eq(agent.organizationId, organizationId), eq(agent.id, a.id)));
  }
  return agents.length;
}
