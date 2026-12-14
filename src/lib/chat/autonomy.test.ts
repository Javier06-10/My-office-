import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { classifyTool, needsApproval } from "@/lib/mcp/policy";
import { mergeTuning, toolNeedsApproval, isToolBlocked, usedTokens } from "@/lib/providers/params";
import { applyApprovals, pendingToolNames } from "./approvals";
import { checkAttachments, dataUrlBytes } from "./attachments";

describe("autonomía: qué lee y qué escribe", () => {
  it("deduce del nombre cuando el servidor no lo dice", () => {
    expect(classifyTool("github__list_issues")).toBe("read");
    expect(classifyTool("exa__web_search_exa")).toBe("read");
    expect(classifyTool("tavily-search")).toBe("read");
    expect(classifyTool("notion__getPage")).toBe("read");
    expect(classifyTool("github__create_pull_request")).toBe("write");
    expect(classifyTool("linear__updateIssue")).toBe("write");
    expect(classifyTool("github__delete_file")).toBe("destructive");
    // Lo desconocido pide permiso.
    expect(classifyTool("frobnicate")).toBe("write");
    // "search_and_replace" modifica aunque contenga "search".
    expect(classifyTool("search_and_replace")).toBe("write");
  });

  it("las anotaciones del servidor mandan", () => {
    expect(classifyTool("create_report", { readOnlyHint: true })).toBe("read");
    expect(classifyTool("list_things", { readOnlyHint: false })).toBe("write");
    expect(classifyTool("archive_x", { destructiveHint: true })).toBe("destructive");
  });

  it("modo autónomo: lee sin preguntar, escribe con permiso; `always` pregunta todo", () => {
    expect(needsApproval("read_only_auto", undefined, "github__get_file_contents")).toBe(false);
    expect(needsApproval("read_only_auto", undefined, "github__push_files")).toBe(true);
    expect(needsApproval("always", { readOnlyHint: true }, "get_x")).toBe(true);
  });
});

describe("permisos por agente", () => {
  const params = { toolPolicy: { "gh__push_files": "allow", "gh__get_me": "ask", "gh__delete_repo": "block" } as const };
  it("lo fijado para el agente manda sobre el conector", () => {
    expect(toolNeedsApproval(params, "gh__push_files", true)).toBe(false);
    expect(toolNeedsApproval(params, "gh__get_me", false)).toBe(true);
    expect(toolNeedsApproval(params, "otra", true)).toBe(true);
    expect(isToolBlocked(params, "gh__delete_repo")).toBe(true);
    expect(isToolBlocked(params, "gh__push_files")).toBe(false);
  });

  it("un preajuste cambia el modelo sin borrar permisos, límites ni respaldo", () => {
    const merged = mergeTuning(
      { effort: "low", topK: 5, toolPolicy: { a: "allow" }, tokenBudget: 5000, fallbackProvider: "openai", fallbackModel: "gpt-5.4-mini" },
      { effort: "high", maxOutputTokens: 16_000 },
    );
    expect(merged).toEqual({ effort: "high", maxOutputTokens: 16_000, toolPolicy: { a: "allow" }, tokenBudget: 5000, fallbackProvider: "openai", fallbackModel: "gpt-5.4-mini" });
  });

  it("cuenta los tokens del turno", () => {
    expect(usedTokens([{ usage: { totalTokens: 100 } }, { usage: { totalTokens: undefined } }, { usage: { totalTokens: 50 } }])).toBe(150);
  });
});

describe("aprobaciones con motivo", () => {
  const msg = {
    id: "m1",
    role: "assistant",
    parts: [
      { type: "dynamic-tool", toolName: "gh__push_files", toolCallId: "c1", state: "approval-requested", input: {}, approval: { id: "a1" } },
      { type: "tool-propose_task", toolCallId: "c2", state: "approval-requested", input: {}, approval: { id: "a2" } },
    ],
  } as unknown as UIMessage;

  it("guarda el motivo de la denegación y sabe qué herramienta era cada aprobación", () => {
    expect([...pendingToolNames(msg)]).toEqual([
      ["a1", "gh__push_files"],
      ["a2", "propose_task"],
    ]);
    const r = applyApprovals(msg, [
      { id: "a1", approved: false, reason: "  usa otra rama  " },
      { id: "a2", approved: true },
    ]);
    expect(r.ok).toBe(true);
    const parts = r.ok ? (r.message.parts as unknown as { approval: { approved: boolean; reason?: string } }[]) : [];
    expect(parts[0].approval).toMatchObject({ approved: false, reason: "usa otra rama" });
    expect(parts[1].approval).toEqual({ id: "a2", approved: true });
  });
});

describe("adjuntos", () => {
  const png = (bytes: number) => `data:image/png;base64,${Buffer.alloc(bytes).toString("base64")}`;
  it("mide los bytes reales y valida tipo, tamaño y número", () => {
    expect(dataUrlBytes(png(10), "image/png")).toBe(10);
    expect(dataUrlBytes(png(10), "image/jpeg")).toBeNull();
    expect(checkAttachments([{ type: "file", mediaType: "image/png", url: png(100) }])).toEqual({ ok: true });
    expect(checkAttachments([{ type: "file", mediaType: "application/zip", url: "data:application/zip;base64,AA==" }])).toEqual({ ok: false, error: "type" });
    expect(checkAttachments([{ type: "file", mediaType: "image/png", url: png(5 * 1024 * 1024 + 1) }])).toEqual({ ok: false, error: "size" });
    expect(checkAttachments(Array.from({ length: 5 }, () => ({ type: "file" as const, mediaType: "image/png", url: png(1) })))).toEqual({ ok: false, error: "count" });
  });
});

describe("lo irreversible pide permiso siempre", () => {
  it("borrar o escribir en un conector de dinero no admite «Permitir siempre»; leer, sí", async () => {
    const { isAlwaysAskTool } = await import("@/lib/mcp/policy");
    const sensitive = ["stripe", "stripe_"];
    expect(isAlwaysAskTool("github__delete_file", [])).toBe(true);
    expect(isAlwaysAskTool("stripe__create_refund", sensitive)).toBe(true);
    expect(isAlwaysAskTool("stripe_2__create_payment_link", ["stripe"])).toBe(true);
    expect(isAlwaysAskTool("stripe_2__create_payment_link".replace("_2", "_"), sensitive)).toBe(true);
    expect(isAlwaysAskTool("stripe__list_customers", sensitive)).toBe(false);
    expect(isAlwaysAskTool("github__create_issue", sensitive)).toBe(false);
    // Un conector que solo empieza igual ("stripely" o "stripe_docs") no cuenta como Stripe.
    expect(isAlwaysAskTool("stripely__create_x", sensitive)).toBe(false);
    expect(isAlwaysAskTool("stripe_docs__create_x", ["stripe"])).toBe(false);
    // Anotación destructiveHint del servidor obliga a pedir permiso aunque el nombre no lo sugiera.
    expect(isAlwaysAskTool("custom__clean_bucket", [], { destructiveHint: true })).toBe(true);
    expect(isAlwaysAskTool("custom__clean_bucket", [], { readOnlyHint: true })).toBe(false);
  });

  it("detecta el aviso de Anthropic de bloque de razonamiento descartado", async () => {
    const { thinkingDropNotice } = await import("@/lib/providers/params");
    expect(thinkingDropNotice({ "Anthropic-Thinking-Prefix-Mismatch": "kind=blocks_modified" })).toBe("kind=blocks_modified");
    expect(thinkingDropNotice({ "content-type": "application/json" })).toBeNull();
    expect(thinkingDropNotice(undefined)).toBeNull();
  });
});
