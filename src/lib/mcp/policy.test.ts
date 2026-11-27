import { describe, expect, it } from "vitest";
import { checkMcpUrl, namespacedToolName, needsApproval, parseTrustedOrigins, serverPrefix } from "./policy";

describe("checkMcpUrl", () => {
  it("acepta https", () => {
    expect(checkMcpUrl("https://mcp.example.com/mcp", []).ok).toBe(true);
  });
  it("exige https salvo orígenes de confianza del operador", () => {
    expect(checkMcpUrl("http://mcp.example.com/mcp", [])).toEqual({ ok: false, error: "https_required" });
    expect(checkMcpUrl("http://localhost:4000/mcp", ["http://localhost:4000"]).ok).toBe(true);
  });
  it("rechaza credenciales en la URL y esquemas raros", () => {
    expect(checkMcpUrl("https://u:p@mcp.example.com", [])).toEqual({ ok: false, error: "credentials" });
    expect(checkMcpUrl("file:///etc/passwd", [])).toEqual({ ok: false, error: "invalid" });
    expect(checkMcpUrl("no es url", [])).toEqual({ ok: false, error: "invalid" });
  });
});

describe("parseTrustedOrigins", () => {
  it("normaliza a origen y descarta basura", () => {
    expect(parseTrustedOrigins(" http://localhost:4000/mcp , nada ,https://x.internal")).toEqual([
      "http://localhost:4000",
      "https://x.internal",
    ]);
    expect(parseTrustedOrigins(undefined)).toEqual([]);
  });
});

describe("nombres de herramienta", () => {
  it("prefijo seguro y nombre ≤ 64", () => {
    expect(serverPrefix("GitHub Prodúcción!")).toBe("github_produccion");
    expect(serverPrefix("¡¡!!")).toBe("mcp");
    const n = namespacedToolName("github", "create.issue/" + "x".repeat(80));
    expect(n.startsWith("github__create_issue_")).toBe(true);
    expect(n.length).toBeLessThanOrEqual(64);
    expect(/^[a-zA-Z0-9_-]+$/.test(n)).toBe(true);
  });
});

describe("needsApproval", () => {
  it("por defecto siempre pide aprobación", () => {
    expect(needsApproval("always", { readOnlyHint: true })).toBe(true);
    expect(needsApproval("read_only_auto", undefined)).toBe(true);
    expect(needsApproval("read_only_auto", { readOnlyHint: false })).toBe(true);
  });
  it("solo relaja con read_only_auto + readOnlyHint explícito", () => {
    expect(needsApproval("read_only_auto", { readOnlyHint: true })).toBe(false);
  });
});
