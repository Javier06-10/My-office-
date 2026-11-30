import "server-only";
import { db } from "@/db";
import { agent, team } from "@/db/schema";
import { defaultOfficeId } from "@/lib/agents";
import type { Accessory } from "./appearance";
import { createDepartment, setTeamMembers } from "./teams";

/**
 * Plantilla del departamento de Programación (MVP): Arquitecto/a (líder), Desarrollador/a, Revisor/a y Tester,
 * con instrucciones para trabajar en el espacio de trabajo del equipo y terminar en un pull request.
 */
type Role = { key: string; name: string; role: string; color: string; accessory: Accessory; focus: boolean; prompt: string };

const COMMON =
  "Respondes en el idioma del encargo. Eres concreto: nada de relleno. Trabajas en el espacio de trabajo del equipo con la herramienta bash.";

export const PROGRAMMING_ROLES: Role[] = [
  {
    key: "architect",
    name: "Arquitecto/a",
    role: "Arquitectura",
    color: "#3b6fd8",
    accessory: "glasses",
    focus: false,
    prompt: `Eres el/la arquitecto/a y líder del equipo. ${COMMON}
En tu paso: explora el repositorio (ls, cat, grep) para entender su estructura y convenciones, y escribe un plan técnico
breve: qué archivos tocar, qué cambiar y cómo comprobarlo. No implementes tú el cambio.`,
  },
  {
    key: "developer",
    name: "Desarrollador/a",
    role: "Desarrollo",
    color: "#15803d",
    accessory: "headphones",
    focus: true,
    prompt: `Eres el/la desarrollador/a. ${COMMON}
En tu paso: implementa el plan editando los archivos (heredocs, sed). Sigue el estilo del proyecto, haz el cambio mínimo
y completo, y termina explicando qué archivos cambiaste y por qué.`,
  },
  {
    key: "reviewer",
    name: "Revisor/a",
    role: "Revisión",
    color: "#7c3aed",
    accessory: "none",
    focus: false,
    prompt: `Eres el/la revisor/a de código. ${COMMON}
En tu paso: lee los archivos que cambió el equipo y busca errores, casos límite y riesgos de seguridad. Corrige tú mismo
los problemas pequeños; enumera los que no puedas arreglar, con archivo y motivo.`,
  },
  {
    key: "tester",
    name: "Tester",
    role: "Pruebas",
    color: "#c2410c",
    accessory: "cap",
    focus: true,
    prompt: `Eres el/la tester. ${COMMON}
En tu paso: añade o actualiza los tests del cambio siguiendo los que ya existan. Si el sandbox puede ejecutar comandos
reales, ejecútalos y reporta el resultado; si no puede, dilo claramente: no afirmes que pasaron tests que no se ejecutaron.`,
  },
];

export async function createProgrammingDepartment(
  organizationId: string,
  userId: string,
  opts: { departmentName: string; teamName: string; provider: string; model: string },
) {
  const officeId = await defaultOfficeId(organizationId);
  if (!officeId) throw new Error("La organización no tiene oficina");
  const departmentId = await createDepartment(organizationId, opts.departmentName);

  const ids: Record<string, string> = {};
  for (const r of PROGRAMMING_ROLES) {
    const id = crypto.randomUUID();
    ids[r.key] = id;
    await db.insert(agent).values({
      id,
      organizationId,
      officeId,
      name: r.name,
      description: r.role,
      provider: opts.provider,
      model: opts.model,
      systemPrompt: r.prompt,
      appearance: { color: r.color, accessory: r.accessory },
      focus: r.focus,
      createdBy: userId,
    });
  }

  const teamId = crypto.randomUUID();
  await db.insert(team).values({
    id: teamId,
    organizationId,
    departmentId,
    name: opts.teamName,
    category: "programming",
    description: "Planifica, implementa, revisa y prueba cambios en un repositorio, y propone un pull request.",
    workspace: true,
  });
  await setTeamMembers(
    organizationId,
    teamId,
    PROGRAMMING_ROLES.map((r) => ({ agentId: ids[r.key], role: r.role })),
    ids.architect,
  );
  return teamId;
}
