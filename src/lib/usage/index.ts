import "server-only";
import type { LanguageModelUsage } from "ai";
import { and, count, desc, eq, gte, sql } from "drizzle-orm";
import type { AnyPgColumn } from "drizzle-orm/pg-core";
import { db } from "@/db";
import { agent, team, usageLedger } from "@/db/schema";
import { estimateCostMicros, normalizeUsage, USAGE_SOURCES, type UsageSource } from "./pricing";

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
  const where = and(eq(usageLedger.organizationId, organizationId), gte(usageLedger.createdAt, since));
  const total = (col: AnyPgColumn) => sql`coalesce(sum(${col}), 0)`.mapWith(Number);
  const sums = {
    calls: count(),
    inputTokens: total(usageLedger.inputTokens),
    outputTokens: total(usageLedger.outputTokens),
    totalTokens: total(usageLedger.totalTokens),
    estimatedCostMicros: total(usageLedger.estimatedCostMicros),
  };
  const byCost = [desc(sql`sum(${usageLedger.estimatedCostMicros})`), desc(sql`sum(${usageLedger.totalTokens})`)];

  const [[totals], sources, agentRows, teamRows, recentRows] = await Promise.all([
    db
      .select({ ...sums, cachedInputTokens: total(usageLedger.cachedInputTokens), reasoningTokens: total(usageLedger.reasoningTokens) })
      .from(usageLedger)
      .where(where),
    db.select({ source: usageLedger.source, ...sums }).from(usageLedger).where(where).groupBy(usageLedger.source),
    db
      .select({ id: usageLedger.agentId, name: agent.name, ...sums })
      .from(usageLedger)
      .innerJoin(agent, eq(agent.id, usageLedger.agentId))
      .where(where)
      .groupBy(usageLedger.agentId, agent.name)
      .orderBy(...byCost)
      .limit(20),
    db
      .select({ id: usageLedger.teamId, name: team.name, ...sums })
      .from(usageLedger)
      .innerJoin(team, eq(team.id, usageLedger.teamId))
      .where(where)
      .groupBy(usageLedger.teamId, team.name)
      .orderBy(...byCost)
      .limit(20),
    db
      .select({
        id: usageLedger.id,
        source: usageLedger.source,
        provider: usageLedger.provider,
        model: usageLedger.model,
        agentName: agent.name,
        teamName: team.name,
        totalTokens: usageLedger.totalTokens,
        estimatedCostMicros: usageLedger.estimatedCostMicros,
        createdAt: usageLedger.createdAt,
      })
      .from(usageLedger)
      .leftJoin(agent, eq(agent.id, usageLedger.agentId))
      .leftJoin(team, eq(team.id, usageLedger.teamId))
      .where(where)
      .orderBy(desc(usageLedger.createdAt))
      .limit(30),
  ]);

  const bySource = Object.fromEntries(
    USAGE_SOURCES.map((src) => {
      const s = sources.find((x) => x.source === src);
      return [src, { calls: s?.calls ?? 0, totalTokens: s?.totalTokens ?? 0, estimatedCostMicros: s?.estimatedCostMicros ?? 0 }];
    }),
  ) as UsageSummary["bySource"];

  return {
    days,
    totals,
    bySource,
    byAgent: agentRows.map((r) => ({ ...r, id: r.id ?? "" })),
    byTeam: teamRows.map((r) => ({ ...r, id: r.id ?? "" })),
    recent: recentRows.map((r) => ({ ...r, source: (r.source in bySource ? r.source : "chat") as UsageSource })),
  };
}
