import "server-only";
import type { LanguageModelUsage } from "ai";
import { and, desc, eq, gte, inArray } from "drizzle-orm";
import { db } from "@/db";
import { agent, team, usageLedger } from "@/db/schema";
import { estimateCostMicros, normalizeUsage, type UsageSource } from "./pricing";

export type RecordUsageInput = {
  organizationId: string;
  source: UsageSource;
  provider: string;
  model: string;
  usage: Partial<LanguageModelUsage> | null | undefined;
  agentId?: string | null;
  teamId?: string | null;
  taskId?: string | null;
  meetingId?: string | null;
  userId?: string | null;
};

/**
 * Registra una entrada en el libro de consumo. Nunca lanza hacia el llamador: un error de telemetría
 * no debe interrumpir un chat ni una tarea en curso.
 */
export async function recordUsage(input: RecordUsageInput): Promise<void> {
  const norm = normalizeUsage(input.usage);
  if (norm.totalTokens === 0) return;
  const estimatedCostMicros = estimateCostMicros(input.provider, input.model, norm);
  try {
    await db.insert(usageLedger).values({
      id: crypto.randomUUID(),
      organizationId: input.organizationId,
      source: input.source,
      agentId: input.agentId ?? null,
      teamId: input.teamId ?? null,
      taskId: input.taskId ?? null,
      meetingId: input.meetingId ?? null,
      userId: input.userId ?? null,
      provider: input.provider,
      model: input.model,
      inputTokens: norm.inputTokens,
      outputTokens: norm.outputTokens,
      cachedInputTokens: norm.cachedInputTokens,
      reasoningTokens: norm.reasoningTokens,
      totalTokens: norm.totalTokens,
      estimatedCostMicros,
    });
  } catch (err) {
    console.error("[usage] no se pudo registrar el consumo", { organizationId: input.organizationId, source: input.source, err });
  }
}

export type UsageBucket = {
  id: string;
  name: string;
  calls: number;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostMicros: number;
};

export type UsageSummary = {
  days: number;
  totals: {
    calls: number;
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens: number;
    reasoningTokens: number;
    totalTokens: number;
    estimatedCostMicros: number;
  };
  bySource: Record<UsageSource, { calls: number; totalTokens: number; estimatedCostMicros: number }>;
  byAgent: UsageBucket[];
  byTeam: UsageBucket[];
  recent: {
    id: string;
    source: UsageSource;
    provider: string;
    model: string;
    agentName: string | null;
    teamName: string | null;
    totalTokens: number;
    estimatedCostMicros: number;
    createdAt: Date;
  }[];
};

/** Resumen de consumo de una organización en los últimos `days` días (filtrado por `organizationId`). */
export async function usageSummary(organizationId: string, days = 30): Promise<UsageSummary> {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await db
    .select()
    .from(usageLedger)
    .where(and(eq(usageLedger.organizationId, organizationId), gte(usageLedger.createdAt, since)))
    .orderBy(desc(usageLedger.createdAt))
    .limit(5000);

  const agentIds = [...new Set(rows.map((r) => r.agentId).filter(Boolean))] as string[];
  const teamIds = [...new Set(rows.map((r) => r.teamId).filter(Boolean))] as string[];
  const [agents, teams] = await Promise.all([
    agentIds.length
      ? db.select({ id: agent.id, name: agent.name }).from(agent).where(and(eq(agent.organizationId, organizationId), inArray(agent.id, agentIds)))
      : [],
    teamIds.length
      ? db.select({ id: team.id, name: team.name }).from(team).where(and(eq(team.organizationId, organizationId), inArray(team.id, teamIds)))
      : [],
  ]);
  const agentName = new Map(agents.map((a) => [a.id, a.name]));
  const teamName = new Map(teams.map((t) => [t.id, t.name]));

  const totals = {
    calls: 0,
    inputTokens: 0,
    outputTokens: 0,
    cachedInputTokens: 0,
    reasoningTokens: 0,
    totalTokens: 0,
    estimatedCostMicros: 0,
  };
  const bySource: UsageSummary["bySource"] = {
    chat: { calls: 0, totalTokens: 0, estimatedCostMicros: 0 },
    task_plan: { calls: 0, totalTokens: 0, estimatedCostMicros: 0 },
    task_step: { calls: 0, totalTokens: 0, estimatedCostMicros: 0 },
    task_summary: { calls: 0, totalTokens: 0, estimatedCostMicros: 0 },
    meeting: { calls: 0, totalTokens: 0, estimatedCostMicros: 0 },
  };
  const agentMap = new Map<string, UsageBucket>();
  const teamMap = new Map<string, UsageBucket>();

  const addBucket = (map: Map<string, UsageBucket>, id: string, name: string, r: (typeof rows)[number]) => {
    const cur = map.get(id) ?? { id, name, calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, estimatedCostMicros: 0 };
    cur.calls += 1;
    cur.inputTokens += r.inputTokens;
    cur.outputTokens += r.outputTokens;
    cur.totalTokens += r.totalTokens;
    cur.estimatedCostMicros += r.estimatedCostMicros;
    map.set(id, cur);
  };

  for (const r of rows) {
    totals.calls += 1;
    totals.inputTokens += r.inputTokens;
    totals.outputTokens += r.outputTokens;
    totals.cachedInputTokens += r.cachedInputTokens;
    totals.reasoningTokens += r.reasoningTokens;
    totals.totalTokens += r.totalTokens;
    totals.estimatedCostMicros += r.estimatedCostMicros;

    if (r.source in bySource) {
      const s = bySource[r.source as UsageSource];
      s.calls += 1;
      s.totalTokens += r.totalTokens;
      s.estimatedCostMicros += r.estimatedCostMicros;
    }
    if (r.agentId) addBucket(agentMap, r.agentId, agentName.get(r.agentId) ?? "—", r);
    if (r.teamId) addBucket(teamMap, r.teamId, teamName.get(r.teamId) ?? "—", r);
  }

  const sortBuckets = (m: Map<string, UsageBucket>) =>
    [...m.values()].sort((a, b) => b.estimatedCostMicros - a.estimatedCostMicros || b.totalTokens - a.totalTokens);

  return {
    days,
    totals,
    bySource,
    byAgent: sortBuckets(agentMap).slice(0, 20),
    byTeam: sortBuckets(teamMap).slice(0, 20),
    recent: rows.slice(0, 30).map((r) => ({
      id: r.id,
      source: (r.source in bySource ? r.source : "chat") as UsageSource,
      provider: r.provider,
      model: r.model,
      agentName: r.agentId ? (agentName.get(r.agentId) ?? null) : null,
      teamName: r.teamId ? (teamName.get(r.teamId) ?? null) : null,
      totalTokens: r.totalTokens,
      estimatedCostMicros: r.estimatedCostMicros,
      createdAt: r.createdAt,
    })),
  };
}
