/** Tablas propias de MyOficina (dominio). Las de autenticación viven en `auth-schema.ts`. */
import {
  type AnyPgColumn,
  bigint,
  bigserial,
  index,
  boolean,
  integer,
  primaryKey,
  jsonb,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { organization, user } from "./auth-schema";

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
};

/** Una oficina (espacio de trabajo) dentro de una organización. Fase 0: se crea una por defecto. */
export const office = pgTable(
  "office",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    slug: text("slug").notNull(),
    /** Agente presidente de la organización: modera las juntas de decisión. */
    presidentAgentId: text("president_agent_id").references((): AnyPgColumn => agent.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    index("office_organization_id_idx").on(t.organizationId),
    uniqueIndex("office_org_slug_uq").on(t.organizationId, t.slug),
  ],
);

/**
 * Clave de API de un proveedor de modelos, propia de la organización (modo "trae tu clave").
 * `encryptedKey` va cifrada con AES-256-GCM (ver `src/lib/crypto.ts`); nunca sale al navegador.
 */
export const providerCredential = pgTable(
  "provider_credential",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    encryptedKey: text("encrypted_key").notNull(),
    /** Últimos 4 caracteres, para reconocer la clave en pantalla sin descifrarla. */
    keyHint: text("key_hint").notNull(),
    /** URL base opcional (para proveedores compatibles con OpenAI: Ollama, LM Studio, vLLM, DeepSeek…). */
    baseUrl: text("base_url"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [uniqueIndex("provider_credential_org_provider_uq").on(t.organizationId, t.provider)],
);

/** Un agente: rol + proveedor + modelo + instrucciones. Fase 1: agentes sueltos dentro de una oficina. */
export const agent = pgTable(
  "agent",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    officeId: text("office_id")
      .notNull()
      .references(() => office.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    systemPrompt: text("system_prompt").notNull().default(""),
    temperature: real("temperature"),
    /** Parámetros avanzados del modelo (esfuerzo de razonamiento, longitud, pasos…): ver lib/providers/params.ts. */
    params: jsonb("params"),
    /** Aspecto en la oficina visual: `{ color, accessory }` (ver src/lib/office/appearance.ts). */
    appearance: jsonb("appearance"),
    /** Modo enfoque: en la oficina visual no se levanta ni le interrumpen. */
    focus: boolean("focus").notNull().default(false),
    /** Área del agente (la categoría de equipo para la que se creó: marketing, multimedia…), o null. */
    category: text("category"),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    index("agent_organization_id_idx").on(t.organizationId),
    index("agent_office_id_idx").on(t.officeId),
    index("agent_created_by_idx").on(t.createdBy),
  ],
);

/** Conversación de un usuario con un agente. Por ahora es privada de quien la crea. */
export const conversation = pgTable(
  "conversation",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    agentId: text("agent_id")
      .notNull()
      .references(() => agent.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull().default(""),
    ...timestamps,
  },
  (t) => [
    index("conversation_organization_id_idx").on(t.organizationId),
    index("conversation_agent_user_idx").on(t.agentId, t.userId, t.updatedAt),
    index("conversation_user_id_idx").on(t.userId),
  ],
);

/** Mensaje en formato UIMessage del AI SDK (`parts` tal cual), para restaurar la conversación fiel. */
export const message = pgTable(
  "message",
  {
    id: text("id").primaryKey(),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    role: text("role").notNull(),
    parts: jsonb("parts").notNull(),
    metadata: jsonb("metadata"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("message_conversation_position_uq").on(t.conversationId, t.position)],
);

/**
 * Skill en formato `SKILL.md` (frontmatter `name` + `description`, cuerpo en Markdown).
 * Al agente solo se le anuncian nombre y descripción; el cuerpo lo carga bajo demanda (`load_skill`).
 */
export const skill = pgTable(
  "skill",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull(),
    body: text("body").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [uniqueIndex("skill_org_name_uq").on(t.organizationId, t.name)],
);

/**
 * Servidor MCP remoto (Streamable HTTP). Solo HTTP: los servidores stdio ejecutarían comandos en el
 * servidor de la app, y eso está prohibido. Las cabeceras (p. ej. Authorization) van cifradas.
 */
export const mcpServer = pgTable(
  "mcp_server",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    url: text("url").notNull(),
    /** JSON `{ "Header": "valor" }` cifrado, o null. */
    encryptedHeaders: text("encrypted_headers"),
    /** Nombres de las cabeceras guardadas (sin valores), para mostrarlas. */
    headerNames: text("header_names").notNull().default(""),
    /** `read_only_auto` (autónomo): lee solo y pide permiso para escribir o borrar. `always`: todo pide permiso. */
    approvalMode: text("approval_mode").notNull().default("read_only_auto"),
    /** Nombres de sus herramientas (de la última prueba), para elegir permisos por herramienta en cada agente. */
    toolNames: jsonb("tool_names").$type<string[]>().notNull().default([]),
    /** Conector del catálogo del que sale (`notion`, `linear`…) o null si es personalizado. */
    catalogId: text("catalog_id"),
    /** `headers` (clave o token en cabecera, o ninguna) | `oauth` (inicio de sesión con el servicio). */
    authType: text("auth_type").notNull().default("headers"),
    /** Estado OAuth cifrado: tokens, cliente registrado, verificador PKCE y `state` (JSON). */
    encryptedOauth: text("encrypted_oauth"),
    /** `connected` | `needs_auth` (falta iniciar sesión) | `error` (última prueba fallida). */
    status: text("status").notNull().default("connected"),
    lastError: text("last_error"),
    lastCheckedAt: timestamp("last_checked_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [uniqueIndex("mcp_server_org_name_uq").on(t.organizationId, t.name)],
);

export const agentSkill = pgTable(
  "agent_skill",
  {
    agentId: text("agent_id")
      .notNull()
      .references(() => agent.id, { onDelete: "cascade" }),
    skillId: text("skill_id")
      .notNull()
      .references(() => skill.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.agentId, t.skillId] }), index("agent_skill_skill_id_idx").on(t.skillId)],
);

export const agentMcpServer = pgTable(
  "agent_mcp_server",
  {
    agentId: text("agent_id")
      .notNull()
      .references(() => agent.id, { onDelete: "cascade" }),
    mcpServerId: text("mcp_server_id")
      .notNull()
      .references(() => mcpServer.id, { onDelete: "cascade" }),
  },
  (t) => [
    primaryKey({ columns: [t.agentId, t.mcpServerId] }),
    index("agent_mcp_server_mcp_server_id_idx").on(t.mcpServerId),
  ],
);

/** Departamento (sala de la oficina): Programación, Vídeo… */
export const department = pgTable(
  "department",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    officeId: text("office_id")
      .notNull()
      .references(() => office.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Color de la sala en la oficina visual (hex), o null para el de la paleta. */
    color: text("color"),
    position: integer("position").notNull().default(0),
    ...timestamps,
  },
  (t) => [index("department_organization_id_idx").on(t.organizationId), index("department_office_id_idx").on(t.officeId)],
);

/** Equipo de agentes dentro de un departamento. El líder planifica y resume. */
export const team = pgTable(
  "team",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    departmentId: text("department_id")
      .notNull()
      .references(() => department.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description").notNull().default(""),
    /** A qué se dedica: programming, marketing, multimedia… (ver `lib/office/categories.ts`). */
    category: text("category").notNull().default("other"),
    leadAgentId: text("lead_agent_id").references(() => agent.id, { onDelete: "set null" }),
    /** Equipo con espacio de trabajo de código (sandbox + herramienta bash). */
    workspace: boolean("workspace").notNull().default(false),
    /** Repositorio de GitHub "owner/repo" (vía la GitHub App de la organización), o null. */
    repoFullName: text("repo_full_name"),
    /** Instalación de la GitHub App de la que sale el repo (debe estar vinculada a la organización). */
    githubInstallationId: text("github_installation_id"),
    baseBranch: text("base_branch"),
    /** Abrir el PR sin pedir permiso al terminar (por defecto: pide aprobación). */
    autoPr: boolean("auto_pr").notNull().default(false),
    /** Modo autónomo: el plan se aprueba solo y el PR se abre solo (sin pedir permiso al usuario). */
    autonomous: boolean("autonomous").notNull().default(false),
    /** Con el modo autónomo, aprobar también las herramientas que piden permiso (riesgo: lo elige el usuario). */
    autoApproveTools: boolean("auto_approve_tools").notNull().default(false),
    /** La Presidencia dirige sus tareas: aprueba el plan, rescata pasos fallidos y valida la entrega. */
    presidentManaged: boolean("president_managed").notNull().default(true),
    /** Tareas en marcha a la vez; el resto espera en cola por prioridad. */
    maxActiveTasks: integer("max_active_tasks").notNull().default(2),
    /** Tope de gasto estimado por tarea en microdólares (null = sin tope). Se copia a cada tarea al crearla. */
    taskBudgetMicros: integer("task_budget_micros").default(2_000_000),
    ...timestamps,
  },
  (t) => [
    index("team_organization_id_idx").on(t.organizationId),
    index("team_department_id_idx").on(t.departmentId),
    index("team_lead_agent_id_idx").on(t.leadAgentId),
  ],
);

export const teamMember = pgTable(
  "team_member",
  {
    teamId: text("team_id")
      .notNull()
      .references(() => team.id, { onDelete: "cascade" }),
    agentId: text("agent_id")
      .notNull()
      .references(() => agent.id, { onDelete: "cascade" }),
    /** Rol dentro del equipo ("Desarrollador", "Revisor"…): lo usa el líder para repartir pasos. */
    role: text("role").notNull().default(""),
    position: integer("position").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.agentId] }), index("team_member_agent_id_idx").on(t.agentId)],
);

/** Tarea encargada a un equipo. Estados: ver `TASK_STATUSES` en src/lib/office/events.ts. */
export const task = pgTable(
  "task",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    teamId: text("team_id")
      .notNull()
      .references(() => team.id, { onDelete: "cascade" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    brief: text("brief").notNull(),
    status: text("status").notNull().default("planning"),
    result: text("result"),
    error: text("error"),
    /** Commit base del repo cuando empezó a trabajar (todas las ramas parten de aquí). */
    baseSha: text("base_sha"),
    prUrl: text("pr_url"),
    /** La dirige la Presidencia (copiado del equipo al crearla). */
    managed: boolean("managed").notNull().default(false),
    /** 0 = urgente, 1 = normal, 2 = baja. */
    priority: integer("priority").notNull().default(1),
    /** Subtarea de otra tarea que la Presidencia repartió entre equipos (un solo nivel). */
    parentTaskId: text("parent_task_id").references((): AnyPgColumn => task.id, { onDelete: "cascade" }),
    /** Tareas hermanas que deben terminar antes de empezar esta. */
    dependsOnTaskIds: jsonb("depends_on_task_ids").$type<string[]>().notNull().default([]),
    /** Tope de gasto estimado en microdólares; las subtareas comparten el de su tarea principal. */
    budgetMicros: integer("budget_micros"),
    /** Correcciones de la Presidencia ya gastadas (rescates y entregas devueltas). */
    interventions: integer("interventions").notNull().default(0),
    /** Criterios de aceptación que fijó la Presidencia al revisar el plan. */
    acceptance: jsonb("acceptance").$type<string[]>().notNull().default([]),
    /** Por qué está parada en `needs_attention`: `budget` | `stuck` | `delivery`. */
    pauseReason: text("pause_reason"),
    ...timestamps,
  },
  (t) => [
    index("task_parent_task_id_idx").on(t.parentTaskId),
    index("task_team_status_idx").on(t.teamId, t.status),
    index("task_organization_id_idx").on(t.organizationId),
    index("task_team_id_idx").on(t.teamId, t.createdAt),
    index("task_created_by_idx").on(t.createdBy),
  ],
);

/** Paso del plan: lo ejecuta un agente. `messages` = UIMessages del paso (para reanudar aprobaciones). */
export const taskStep = pgTable(
  "task_step",
  {
    id: text("id").primaryKey(),
    taskId: text("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    agentId: text("agent_id").references(() => agent.id, { onDelete: "set null" }),
    title: text("title").notNull(),
    instructions: text("instructions").notNull(),
    status: text("status").notNull().default("pending"),
    /** Posiciones de pasos previos de los que depende (null = lineal respecto al paso anterior; [] = paralelo inicial). */
    dependsOn: jsonb("depends_on").$type<number[]>(),
    /** Posición del paso anterior al que devolver trabajo si este paso detecta errores (bucle de revisión). */
    reviewTarget: integer("review_target"),
    /** Rondas de corrección ya disparadas desde este paso (límite MAX_REVIEW_ROUNDS). */
    reviewRounds: integer("review_rounds").notNull().default(0),
    output: text("output"),
    messages: jsonb("messages"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("task_step_task_position_uq").on(t.taskId, t.position), index("task_step_agent_id_idx").on(t.agentId)],
);

/** Bus de eventos (contrato en docs/eventos.md). */
export const officeEvent = pgTable(
  "office_event",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    taskId: text("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    agentId: text("agent_id"),
    type: text("type").notNull(),
    payload: jsonb("payload").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("office_event_task_id_idx").on(t.taskId, t.id), index("office_event_organization_id_idx").on(t.organizationId, t.id)],
);

/**
 * Cola de trabajos en la propia BD (sirve igual con PostgreSQL y PGlite). El worker reclama con
 * `FOR UPDATE SKIP LOCKED`; un trabajo bloqueado más de `LOCK_TIMEOUT` se considera abandonado.
 */
export const job = pgTable(
  "job",
  {
    id: text("id").primaryKey(),
    type: text("type").notNull(),
    payload: jsonb("payload").notNull(),
    status: text("status").notNull().default("queued"),
    runAfter: timestamp("run_after", { withTimezone: true }).notNull().defaultNow(),
    lockedAt: timestamp("locked_at", { withTimezone: true }),
    attempts: integer("attempts").notNull().default(0),
    /** 0 = urgente, 1 = normal, 2 = baja (sube un nivel cada 10 min de espera). */
    priority: integer("priority").notNull().default(1),
    /** Para repartir los workers entre organizaciones. */
    organizationId: text("organization_id"),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("job_status_run_after_idx").on(t.status, t.runAfter)],
);

/** Instalación de la GitHub App vinculada a una organización (verificada contra el usuario que la instaló). */
export const githubInstallation = pgTable(
  "github_installation",
  {
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    installationId: text("installation_id").notNull(),
    accountLogin: text("account_login").notNull(),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  // Una organización puede vincular varias cuentas de GitHub (personal, empresa…).
  (t) => [primaryKey({ columns: [t.organizationId, t.installationId] })],
);

/**
 * Cambio de un archivo hecho por los agentes en una tarea, respecto al commit base.
 * `content` null = archivo borrado. `baseContent` null = archivo nuevo. Así se pinta el diff y se crea el PR.
 */
export const taskChange = pgTable(
  "task_change",
  {
    taskId: text("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    content: text("content"),
    baseContent: text("base_content"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.path] })],
);

/**
 * Junta de decisión: el presidente reúne a los equipos elegidos sobre un tema, cada miembro opina por turnos y
 * el presidente resume y propone una decisión con tareas. El usuario puede intervenir y decide al final.
 * Estados: running (en curso) → awaiting_decision → closed; o failed / cancelled.
 */
export const boardMeeting = pgTable(
  "board_meeting",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    brief: text("brief").notNull(),
    status: text("status").notNull().default("running"),
    presidentAgentId: text("president_agent_id").references(() => agent.id, { onDelete: "set null" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    /** Recomendación del presidente (texto) y tareas propuestas por equipo (JSON). */
    recommendation: text("recommendation"),
    proposals: jsonb("proposals"),
    /** Decisión aprobada por el usuario y tareas creadas (acta). */
    decision: text("decision"),
    createdTasks: jsonb("created_tasks"),
    error: text("error"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    ...timestamps,
  },
  (t) => [index("board_meeting_organization_id_idx").on(t.organizationId), index("board_meeting_president_agent_id_idx").on(t.presidentAgentId)],
);

export const boardMeetingTeam = pgTable(
  "board_meeting_team",
  {
    meetingId: text("meeting_id")
      .notNull()
      .references(() => boardMeeting.id, { onDelete: "cascade" }),
    teamId: text("team_id")
      .notNull()
      .references(() => team.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.meetingId, t.teamId] }), index("board_meeting_team_team_id_idx").on(t.teamId)],
);

/** Intervenciones de la junta: presidente, agentes y usuario (con el texto en vivo mientras se escribe). */
export const boardMeetingMessage = pgTable(
  "board_meeting_message",
  {
    id: bigserial("id", { mode: "number" }).primaryKey(),
    meetingId: text("meeting_id")
      .notNull()
      .references(() => boardMeeting.id, { onDelete: "cascade" }),
    /** president | agent | user */
    role: text("role").notNull(),
    agentId: text("agent_id").references(() => agent.id, { onDelete: "set null" }),
    teamId: text("team_id").references(() => team.id, { onDelete: "set null" }),
    /** opening | opinion | synthesis | reply | user */
    phase: text("phase").notNull(),
    content: text("content").notNull().default(""),
    /** streaming | done | failed */
    status: text("status").notNull().default("done"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("board_meeting_message_meeting_id_idx").on(t.meetingId, t.id), index("board_meeting_message_agent_id_idx").on(t.agentId)],
);

/** Conectores dados a un equipo: todos sus miembros reciben sus herramientas (además de los propios del agente). */
export const teamMcpServer = pgTable(
  "team_mcp_server",
  {
    teamId: text("team_id")
      .notNull()
      .references(() => team.id, { onDelete: "cascade" }),
    mcpServerId: text("mcp_server_id")
      .notNull()
      .references(() => mcpServer.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.mcpServerId] }), index("team_mcp_server_mcp_server_id_idx").on(t.mcpServerId)],
);

/** Memoria de un agente: notas que guarda él mismo (herramienta `remember`) o el usuario, y que ve en cada chat. */
export const agentMemory = pgTable(
  "agent_memory",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    agentId: text("agent_id")
      .notNull()
      .references(() => agent.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    /** `agent` (la guardó él) | `user` (la escribió una persona). */
    source: text("source").notNull().default("agent"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("agent_memory_agent_id_idx").on(t.agentId), index("agent_memory_organization_id_idx").on(t.organizationId)],
);

/** Conocimiento fijo de un agente: textos de referencia (guía de marca, normas…) que tiene siempre presentes. */
export const agentKnowledge = pgTable(
  "agent_knowledge",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    agentId: text("agent_id")
      .notNull()
      .references(() => agent.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("agent_knowledge_agent_id_idx").on(t.agentId), index("agent_knowledge_organization_id_idx").on(t.organizationId)],
);

/**
 * Libro inmutable de consumo de tokens y coste estimado por llamada al modelo.
 * Sirve para visibilidad de costes (auto-alojado) y como base de créditos/límites (fase 6).
 */
export const usageLedger = pgTable(
  "usage_ledger",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** `chat` | `draft` | `task_plan` | `task_step` | `task_summary` | `meeting` */
    source: text("source").notNull(),
    agentId: text("agent_id").references(() => agent.id, { onDelete: "set null" }),
    teamId: text("team_id").references(() => team.id, { onDelete: "set null" }),
    taskId: text("task_id").references(() => task.id, { onDelete: "set null" }),
    meetingId: text("meeting_id").references(() => boardMeeting.id, { onDelete: "set null" }),
    userId: text("user_id").references(() => user.id, { onDelete: "set null" }),
    provider: text("provider").notNull(),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cachedInputTokens: integer("cached_input_tokens").notNull().default(0),
    reasoningTokens: integer("reasoning_tokens").notNull().default(0),
    totalTokens: integer("total_tokens").notNull().default(0),
    /** Coste estimado en microdólares USD (1 USD = 1_000_000) para aritmética exacta. */
    estimatedCostMicros: integer("estimated_cost_micros").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("usage_ledger_org_created_idx").on(t.organizationId, t.createdAt),
    index("usage_ledger_agent_id_idx").on(t.agentId),
    index("usage_ledger_team_id_idx").on(t.teamId),
    index("usage_ledger_task_id_idx").on(t.taskId),
  ],
);

/**
 * Tope mensual de gasto de la organización (ver src/lib/usage/budget.ts). Sin fila o con ambos límites a null,
 * no hay tope. Un límite de 0 pausa a todos los agentes.
 */
export const organizationBudget = pgTable("organization_budget", {
  organizationId: text("organization_id")
    .primaryKey()
    .references(() => organization.id, { onDelete: "cascade" }),
  /** Microdólares USD al mes (1 USD = 1_000_000). */
  monthlyLimitMicros: bigint("monthly_limit_micros", { mode: "number" }),
  /** Tokens al mes: el único tope que sirve con modelos sin tarifa conocida (servidores propios…). */
  monthlyTokenLimit: bigint("monthly_token_limit", { mode: "number" }),
  /** Porcentaje del límite a partir del cual se avisa. */
  alertPercent: integer("alert_percent").notNull().default(80),
  /** Último aviso enviado (`2026-12:warning` | `2026-12:reached`), para no repetirlo. */
  lastAlert: text("last_alert"),
  updatedBy: text("updated_by").references(() => user.id, { onDelete: "set null" }),
  ...timestamps,
});

/**
 * Webhook de notificación de la organización (Slack, Discord o HTTP genérico).
 * Avisa cuando un agente pide permiso o una tarea termina/falla. Siempre pasa por `guarded-fetch` (anti-SSRF).
 */
export const notificationWebhook = pgTable(
  "notification_webhook",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    url: text("url").notNull(),
    /** `generic` | `slack` | `discord` */
    kind: text("kind").notNull().default("generic"),
    /** Lista de eventos suscritos: `approval_needed`, `task_completed`, `task_failed`, `budget_alert`. */
    events: jsonb("events").$type<string[]>().notNull().default(["approval_needed", "task_completed", "task_failed", "budget_alert"]),
    /** Secreto HMAC opcional (cifrado) para firmar `X-MyOficina-Signature` en webhooks genéricos. */
    encryptedSecret: text("encrypted_secret"),
    enabled: boolean("enabled").notNull().default(true),
    lastError: text("last_error"),
    lastSentAt: timestamp("last_sent_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [index("notification_webhook_org_idx").on(t.organizationId)],
);

/**
 * Tarea programada (Cron UTC) para un equipo: el worker la dispara periódicamente y crea una tarea nueva.
 */
export const taskSchedule = pgTable(
  "task_schedule",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    teamId: text("team_id")
      .notNull()
      .references(() => team.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    brief: text("brief").notNull(),
    /** Expresión cron estándar de 5 campos en UTC (`min hora dia mes diasemana`). */
    cron: text("cron").notNull(),
    enabled: boolean("enabled").notNull().default(true),
    lastRunAt: timestamp("last_run_at", { withTimezone: true }),
    nextRunAt: timestamp("next_run_at", { withTimezone: true }).notNull(),
    lastTaskId: text("last_task_id").references(() => task.id, { onDelete: "set null" }),
    createdBy: text("created_by").references(() => user.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (t) => [
    index("task_schedule_org_idx").on(t.organizationId),
    index("task_schedule_due_idx").on(t.enabled, t.nextRunAt),
  ],
);

/** Skills de un equipo: las tienen todos sus miembros, como los conectores (`team_mcp_server`). */
export const teamSkill = pgTable(
  "team_skill",
  {
    teamId: text("team_id")
      .notNull()
      .references(() => team.id, { onDelete: "cascade" }),
    skillId: text("skill_id")
      .notNull()
      .references(() => skill.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.teamId, t.skillId] }), index("team_skill_skill_id_idx").on(t.skillId)],
);

/** Skills que la Presidencia presta a una tarea: solo valen en sus pasos, mientras dura. */
export const taskSkill = pgTable(
  "task_skill",
  {
    taskId: text("task_id")
      .notNull()
      .references(() => task.id, { onDelete: "cascade" }),
    skillId: text("skill_id")
      .notNull()
      .references(() => skill.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.skillId] }), index("task_skill_skill_id_idx").on(t.skillId)],
);
