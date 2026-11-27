import { createJustBashSandboxSessionFromNativeSandbox } from "@ai-sdk/sandbox-just-bash";
import { experimental_createBashTool as createBashTool } from "@ai-sdk/tool-bash";
import type { Experimental_SandboxSession } from "@ai-sdk/provider-utils";
import { Sandbox } from "just-bash";
import { isSafeRelativePath, WORKSPACE_LIMITS, type FileMap } from "./files";

/**
 * Sandbox donde trabajan los agentes de código. NUNCA el servidor de la app:
 * - "just-bash" (por defecto): bash simulado en memoria, sin red ni binarios reales. Sirve para leer, buscar y
 *   editar archivos; no ejecuta npm/tests. Corre en el proceso de la app sin VM: su seguridad depende del
 *   intérprete de just-bash (sin acceso al disco ni a la red del servidor).
 * - "vercel": Vercel Sandbox (microVM real, ejecuta tests). Requiere credenciales de Vercel en el entorno.
 */
export const WORKDIR = "/workspace";
export type SandboxKind = "just-bash" | "vercel";

export type WorkspaceSandbox = {
  kind: SandboxKind;
  session: Experimental_SandboxSession;
  close: () => Promise<void>;
};

export async function createWorkspaceSandbox(kind: SandboxKind, files: FileMap): Promise<WorkspaceSandbox> {
  let session: Experimental_SandboxSession;
  let close: () => Promise<void>;
  if (kind === "vercel") {
    const { createVercelNetworkSandboxSession } = await import("@ai-sdk/sandbox-vercel");
    const managed = await createVercelNetworkSandboxSession();
    session = managed.restricted();
    close = async () => {
      await managed.destroy();
    };
  } else {
    const native = await Sandbox.create({ cwd: WORKDIR, timeoutMs: 30_000 });
    session = createJustBashSandboxSessionFromNativeSandbox(native);
    close = async () => {};
  }
  for (const [path, content] of files) {
    await session.writeTextFile({ path: `${WORKDIR}/${path}`, content });
  }
  return { kind, session, close };
}

/** Lee todos los archivos de texto del espacio de trabajo (recursivo, con los mismos límites que al sembrar). */
export async function readWorkspace(session: Experimental_SandboxSession): Promise<FileMap> {
  const out: FileMap = new Map();
  let total = 0;
  const walk = async (rel: string) => {
    const entries = (await session.listDirectory({ path: rel ? `${WORKDIR}/${rel}` : WORKDIR })) ?? [];
    for (const e of entries) {
      const p = rel ? `${rel}/${e.name}` : e.name;
      if (!isSafeRelativePath(p) || out.size >= WORKSPACE_LIMITS.maxFiles) continue;
      if (e.type === "directory") {
        if (!/^(\.git|node_modules)$/.test(e.name)) await walk(p);
      } else if (e.type === "file") {
        const content = await session.readTextFile({ path: `${WORKDIR}/${p}` });
        if (content === null || content.length > WORKSPACE_LIMITS.maxFileBytes) continue;
        if (total + content.length > WORKSPACE_LIMITS.maxTotalBytes) continue;
        total += content.length;
        out.set(p, content);
      }
    }
  };
  await walk("");
  return out;
}

/** Herramienta `bash` sobre el sandbox. Sin aprobación: no puede tocar nada fuera del sandbox. */
export async function workspaceBashTool(session: Experimental_SandboxSession) {
  return createBashTool({ sandbox: session, workingDirectory: WORKDIR, timeout: 60_000, maxOutputLength: 20_000 });
}

export function workspaceInstructions(kind: SandboxKind, repo: string | null): string {
  return [
    `Tienes un espacio de trabajo en ${WORKDIR}${repo ? ` con el repositorio ${repo}` : " (vacío al empezar)"}.`,
    "Usa la herramienta `bash` para listar, leer, buscar y editar archivos (cat, ls, grep, sed, heredocs…).",
    "Los cambios que dejes en los archivos se guardan para el siguiente compañero y para el pull request.",
    kind === "vercel"
      ? "El sandbox es una máquina real: puedes instalar dependencias y ejecutar los tests."
      : "Este sandbox es un bash simulado: NO puede ejecutar npm, node ni tests. Si te toca probar, revisa el código y di claramente que no se ejecutaron tests.",
  ].join("\n");
}
