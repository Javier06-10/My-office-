import type { UIMessage } from "ai";
import { describe, expect, it } from "vitest";
import { applyApprovals, denyPending, pendingApprovalIds } from "./approvals";

const pending = (toolCallId: string, approvalId: string) =>
  ({
    type: "dynamic-tool",
    toolName: "gh__crear_issue",
    toolCallId,
    state: "approval-requested",
    input: { titulo: "x" },
    approval: { id: approvalId, signature: "firma" },
  }) as unknown as UIMessage["parts"][number];

const msg = (parts: UIMessage["parts"]): UIMessage => ({ id: "m1", role: "assistant", parts });

describe("aprobaciones", () => {
  it("lista las pendientes", () => {
    expect(pendingApprovalIds(msg([{ type: "text", text: "hola" }, pending("t1", "a1")]))).toEqual(["a1"]);
    expect(pendingApprovalIds(undefined)).toEqual([]);
  });

  it("aplica decisiones y conserva el resto del part (firma incluida)", () => {
    const r = applyApprovals(msg([pending("t1", "a1"), pending("t2", "a2")]), [
      { id: "a1", approved: true },
      { id: "a2", approved: false },
    ]);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const [p1, p2] = r.message.parts as unknown as { state: string; approval: { approved: boolean; signature: string } }[];
    expect(p1.state).toBe("approval-responded");
    expect(p1.approval).toMatchObject({ approved: true, signature: "firma" });
    expect(p2.approval.approved).toBe(false);
  });

  it("rechaza ids desconocidos, respuestas incompletas y mensajes sin pendientes", () => {
    const m = msg([pending("t1", "a1"), pending("t2", "a2")]);
    expect(applyApprovals(m, [{ id: "otro", approved: true }, { id: "a1", approved: true }, { id: "a2", approved: true }])).toEqual({
      ok: false,
      error: "unknown_approval",
    });
    expect(applyApprovals(m, [{ id: "a1", approved: true }])).toEqual({ ok: false, error: "incomplete" });
    expect(applyApprovals(msg([{ type: "text", text: "x" }]), [])).toEqual({ ok: false, error: "no_pending" });
  });

  it("denyPending deniega todo lo pendiente", () => {
    const out = denyPending(msg([pending("t1", "a1")]));
    expect(pendingApprovalIds(out)).toEqual([]);
    expect((out.parts[0] as unknown as { approval: { approved: boolean } }).approval.approved).toBe(false);
  });
});
