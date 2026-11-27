import { describe, expect, it } from "vitest";
import { runAgentTurn } from "@/lib/chat/run-turn";
import { createDemoModel } from "@/lib/providers/demo-model";
import { diffFiles } from "./files";
import { createWorkspaceSandbox, readWorkspace, workspaceBashTool } from "./sandbox";

describe("espacio de trabajo con just-bash", () => {
  it("un agente edita archivos con bash y se detectan los cambios", async () => {
    const base = new Map([
      ["README.md", "# Proyecto\n"],
      ["src/app.ts", "export const x = 1;\n"],
      ["borrar.txt", "adiós\n"],
    ]);
    const ws = await createWorkspaceSandbox("just-bash", base);
    try {
      // Comprueba que la semilla está y que el sandbox no ve el disco del servidor.
      expect(await ws.session.readTextFile({ path: "/workspace/src/app.ts" })).toBe("export const x = 1;\n");
      const tools = { bash: await workspaceBashTool(ws.session) };
      const cmd = 'echo "export const y = 2;" > src/nuevo.ts && sed -i "s/x = 1/x = 42/" src/app.ts && rm borrar.txt';
      const msgs = await runAgentTurn({
        model: createDemoModel("Dev"),
        history: [{ id: "u", role: "user", parts: [{ type: "text", text: `/bash ${JSON.stringify({ command: cmd })}` }] }],
        tools,
        requiresApproval: () => false,
        approvalSecret: "s",
        maxSteps: 3,
      });
      expect(JSON.stringify(msgs.at(-1))).toContain("Resultado de «bash»");

      const after = await readWorkspace(ws.session);
      expect(diffFiles(base, after)).toEqual([
        { path: "borrar.txt", content: null, baseContent: "adiós\n" },
        { path: "src/app.ts", content: "export const x = 42;\n", baseContent: "export const x = 1;\n" },
        { path: "src/nuevo.ts", content: "export const y = 2;\n", baseContent: null },
      ]);

      // Sin red ni disco del host.
      const probe = await ws.session.run({ command: "cat /etc/passwd; curl https://example.com" } as never);
      expect(JSON.stringify(probe)).not.toContain("root:");
    } finally {
      await ws.close();
    }
  }, 60_000);
});

describe("errores de herramienta", () => {
  it("una llamada con JSON mal formado no tumba el turno: el agente recibe el error", async () => {
    const ws = await createWorkspaceSandbox("just-bash", new Map());
    try {
      const msgs = await runAgentTurn({
        model: createDemoModel("Dev"),
        history: [{ id: "u", role: "user", parts: [{ type: "text", text: '/bash {"command":"echo "roto""}' }] }],
        tools: { bash: await workspaceBashTool(ws.session) },
        requiresApproval: () => false,
        approvalSecret: "s",
        maxSteps: 3,
      });
      const last = JSON.stringify(msgs.at(-1));
      expect(last).toContain("output-error");
      expect(last).toContain("Resultado de «bash»");
    } finally {
      await ws.close();
    }
  }, 60_000);
});
