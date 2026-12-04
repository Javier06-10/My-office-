/**
 * Catálogo de conectores (servidores MCP remotos oficiales). Solo datos y reglas puras: sin red ni BD.
 * URLs y formas de acceso verificadas en la documentación de cada servicio (2026-12).
 *
 * Disponibilidad:
 *  - `ready`: se conecta desde aquí (inicio de sesión OAuth con registro dinámico, o una clave).
 *  - `own_app`: el servicio no admite registro dinámico; hay que crear una app propia en él y pegar su
 *    client id / secret (beta).
 *  - `unavailable`: el servicio solo acepta clientes de su lista (p. ej. Claude o Cursor); se explica.
 */

export const CONNECTOR_GROUPS = ["dev", "productivity", "business", "research"] as const;
export type ConnectorGroup = (typeof CONNECTOR_GROUPS)[number];

type Text = { es: string; en: string };

export type AuthMethod =
  /** Inicio de sesión con el servicio (OAuth 2.1 + registro dinámico del cliente + PKCE). */
  | { kind: "oauth" }
  /** Clave o token en una cabecera (`Authorization: Bearer …`, `x-api-key: …`). */
  | { kind: "token"; header: string; prefix: string; helpUrl: string; placeholder?: string; optional?: boolean }
  /** Clave en un parámetro de la URL (`?tavilyApiKey=…`). */
  | { kind: "url_param"; param: string; helpUrl: string; placeholder?: string }
  /** `Authorization: Basic base64(email:token)` (Atlassian). */
  | { kind: "basic"; helpUrl: string }
  /** Sin credenciales (servicio gratuito o abierto). */
  | { kind: "none" }
  /** App propia del usuario en el servicio (OAuth sin registro dinámico). */
  | { kind: "own_app"; helpUrl: string };

export type AuthKind = AuthMethod["kind"];

export type CatalogEntry = {
  id: string;
  name: string;
  group: ConnectorGroup;
  /** Color de marca para el logotipo (monograma). */
  color: string;
  description: Text;
  url: string;
  methods: AuthMethod[];
  availability: "ready" | "own_app" | "unavailable";
  /** Mueve dinero o datos de clientes: sus acciones de escritura piden permiso siempre (sin «Permitir siempre»). */
  sensitive?: boolean;
  /** Motivo, cuando no está disponible. */
  note?: Text;
  docsUrl: string;
};

export const CATALOG: CatalogEntry[] = [
  // --- Desarrollo -------------------------------------------------------------------------------------------
  {
    id: "github",
    name: "GitHub",
    group: "dev",
    color: "#24292f",
    description: {
      es: "Repositorios, issues, pull requests y Actions. Además, la GitHub App para trabajar en el repo de cada equipo.",
      en: "Repositories, issues, pull requests and Actions. Plus the GitHub App to work on each team's repo.",
    },
    url: "https://api.githubcopilot.com/mcp/",
    methods: [{ kind: "token", header: "Authorization", prefix: "Bearer ", helpUrl: "https://github.com/settings/personal-access-tokens", placeholder: "github_pat_…" }],
    availability: "ready",
    docsUrl: "https://github.com/github/github-mcp-server",
  },
  {
    id: "linear",
    name: "Linear",
    group: "dev",
    color: "#5e6ad2",
    description: { es: "Crear y actualizar issues, proyectos y ciclos.", en: "Create and update issues, projects and cycles." },
    url: "https://mcp.linear.app/mcp",
    methods: [{ kind: "oauth" }, { kind: "token", header: "Authorization", prefix: "Bearer ", helpUrl: "https://linear.app/settings/account/security", placeholder: "lin_api_…" }],
    availability: "ready",
    docsUrl: "https://linear.app/docs/mcp",
  },
  {
    id: "sentry",
    name: "Sentry",
    group: "dev",
    color: "#362d59",
    description: { es: "Consultar errores, trazas y el estado de los despliegues.", en: "Look up errors, traces and release health." },
    url: "https://mcp.sentry.dev/mcp",
    methods: [{ kind: "oauth" }],
    availability: "ready",
    docsUrl: "https://docs.sentry.io/product/sentry-mcp/",
  },
  {
    id: "supabase",
    name: "Supabase",
    group: "dev",
    color: "#3ecf8e",
    description: { es: "Tablas, consultas SQL, migraciones y logs de tus proyectos.", en: "Tables, SQL queries, migrations and logs of your projects." },
    url: "https://mcp.supabase.com/mcp",
    methods: [{ kind: "oauth" }, { kind: "token", header: "Authorization", prefix: "Bearer ", helpUrl: "https://supabase.com/dashboard/account/tokens", placeholder: "sbp_…" }],
    availability: "ready",
    docsUrl: "https://supabase.com/docs/guides/getting-started/mcp",
  },
  {
    id: "vercel",
    name: "Vercel",
    group: "dev",
    color: "#000000",
    description: { es: "Despliegues, dominios y logs.", en: "Deployments, domains and logs." },
    url: "https://mcp.vercel.com",
    methods: [],
    availability: "unavailable",
    note: { es: "Vercel solo acepta clientes aprobados por ellos (Claude, Cursor…).", en: "Vercel only accepts clients it has approved (Claude, Cursor…)." },
    docsUrl: "https://vercel.com/docs/mcp/vercel-mcp",
  },
  // --- Productividad ----------------------------------------------------------------------------------------
  {
    id: "notion",
    name: "Notion",
    group: "productivity",
    color: "#191919",
    description: { es: "Buscar, leer y escribir páginas y bases de datos.", en: "Search, read and write pages and databases." },
    url: "https://mcp.notion.com/mcp",
    methods: [{ kind: "oauth" }],
    availability: "ready",
    docsUrl: "https://developers.notion.com/docs/mcp",
  },
  {
    id: "atlassian",
    name: "Jira y Confluence",
    group: "productivity",
    color: "#0052cc",
    description: { es: "Issues de Jira y páginas de Confluence.", en: "Jira issues and Confluence pages." },
    url: "https://mcp.atlassian.com/v2/mcp",
    methods: [{ kind: "oauth" }, { kind: "basic", helpUrl: "https://id.atlassian.com/manage-profile/security/api-tokens" }],
    availability: "ready",
    docsUrl: "https://support.atlassian.com/atlassian-rovo-mcp-server/",
  },
  {
    id: "google-drive",
    name: "Google Drive",
    group: "productivity",
    color: "#1a73e8",
    description: { es: "Buscar y leer documentos, hojas y presentaciones.", en: "Search and read docs, sheets and slides." },
    url: "https://drivemcp.googleapis.com/mcp/v1",
    methods: [{ kind: "own_app", helpUrl: "https://console.cloud.google.com/apis/credentials" }],
    availability: "own_app",
    note: { es: "Google exige un cliente OAuth propio de Google Cloud.", en: "Google requires your own Google Cloud OAuth client." },
    docsUrl: "https://developers.google.com/workspace/guides/configure-mcp-servers",
  },
  {
    id: "slack",
    name: "Slack",
    group: "productivity",
    color: "#4a154b",
    description: { es: "Leer canales, buscar mensajes y publicar.", en: "Read channels, search messages and post." },
    url: "https://mcp.slack.com/mcp",
    methods: [{ kind: "own_app", helpUrl: "https://api.slack.com/apps" }],
    availability: "own_app",
    note: { es: "Slack exige una app propia aprobada por el administrador del workspace.", en: "Slack requires your own app approved by the workspace admin." },
    docsUrl: "https://docs.slack.dev/ai/mcp-server",
  },
  {
    id: "asana",
    name: "Asana",
    group: "productivity",
    color: "#f06a6a",
    description: { es: "Tareas, proyectos y portafolios.", en: "Tasks, projects and portfolios." },
    url: "https://mcp.asana.com/v2/mcp",
    methods: [{ kind: "own_app", helpUrl: "https://app.asana.com/0/my-apps" }],
    availability: "own_app",
    note: { es: "Asana exige una app registrada en su consola de desarrolladores.", en: "Asana requires an app registered in its developer console." },
    docsUrl: "https://developers.asana.com/docs/using-asanas-mcp-server",
  },
  // --- Negocio y marketing ----------------------------------------------------------------------------------
  {
    id: "stripe",
    name: "Stripe",
    group: "business",
    color: "#635bff",
    description: { es: "Clientes, pagos, productos y suscripciones.", en: "Customers, payments, products and subscriptions." },
    url: "https://mcp.stripe.com",
    sensitive: true,
    methods: [{ kind: "oauth" }, { kind: "token", header: "Authorization", prefix: "Bearer ", helpUrl: "https://dashboard.stripe.com/apikeys", placeholder: "rk_…" }],
    availability: "ready",
    docsUrl: "https://docs.stripe.com/mcp",
  },
  {
    id: "hubspot",
    name: "HubSpot",
    group: "business",
    color: "#ff7a59",
    description: { es: "Contactos, empresas y oportunidades del CRM.", en: "CRM contacts, companies and deals." },
    url: "https://mcp.hubspot.com",
    sensitive: true,
    methods: [{ kind: "own_app", helpUrl: "https://developers.hubspot.com/docs/apps/developer-platform/build-apps/integrate-with-the-remote-hubspot-mcp-server" }],
    availability: "own_app",
    note: { es: "HubSpot exige crear un «MCP auth app» en tu cuenta.", en: "HubSpot requires creating an “MCP auth app” in your account." },
    docsUrl: "https://developers.hubspot.com/mcp",
  },
  {
    id: "canva",
    name: "Canva",
    group: "business",
    color: "#00c4cc",
    description: { es: "Crear y editar diseños.", en: "Create and edit designs." },
    url: "https://mcp.canva.com/mcp",
    methods: [{ kind: "own_app", helpUrl: "https://www.canva.com/developers/" }],
    availability: "own_app",
    note: { es: "Canva solo acepta integraciones registradas.", en: "Canva only accepts registered integrations." },
    docsUrl: "https://www.canva.dev/docs/connect/mcp-server/",
  },
  {
    id: "figma",
    name: "Figma",
    group: "business",
    color: "#a259ff",
    description: { es: "Leer diseños, componentes y variables.", en: "Read designs, components and variables." },
    url: "https://mcp.figma.com/mcp",
    methods: [],
    availability: "unavailable",
    note: { es: "Figma solo acepta los clientes de su catálogo.", en: "Figma only accepts clients in its catalog." },
    docsUrl: "https://help.figma.com/hc/en-us/articles/32132100833559",
  },
  // --- Investigación web ------------------------------------------------------------------------------------
  {
    id: "exa",
    name: "Exa",
    group: "research",
    color: "#1f40ed",
    description: { es: "Búsqueda web pensada para IA y lectura de páginas.", en: "AI-native web search and page reading." },
    url: "https://mcp.exa.ai/mcp",
    methods: [{ kind: "none" }, { kind: "token", header: "x-api-key", prefix: "", helpUrl: "https://dashboard.exa.ai/api-keys" }],
    availability: "ready",
    docsUrl: "https://docs.exa.ai/reference/exa-mcp",
  },
  {
    id: "tavily",
    name: "Tavily",
    group: "research",
    color: "#0f766e",
    description: { es: "Búsqueda, extracción y rastreo de webs.", en: "Web search, extraction and crawling." },
    url: "https://mcp.tavily.com/mcp/",
    methods: [{ kind: "url_param", param: "tavilyApiKey", helpUrl: "https://app.tavily.com/home", placeholder: "tvly-…" }],
    availability: "ready",
    docsUrl: "https://docs.tavily.com/documentation/mcp",
  },
  {
    id: "firecrawl",
    name: "Firecrawl",
    group: "research",
    color: "#fa5d19",
    description: { es: "Convertir webs en texto limpio y rastrear sitios.", en: "Turn websites into clean text and crawl sites." },
    url: "https://mcp.firecrawl.dev/v2/mcp",
    methods: [{ kind: "token", header: "Authorization", prefix: "Bearer ", helpUrl: "https://www.firecrawl.dev/app/api-keys", placeholder: "fc-…" }],
    availability: "ready",
    docsUrl: "https://docs.firecrawl.dev/mcp-server",
  },
  {
    id: "jina",
    name: "Jina AI",
    group: "research",
    color: "#009191",
    description: { es: "Leer cualquier URL, buscar en la web y en arXiv.", en: "Read any URL, search the web and arXiv." },
    url: "https://mcp.jina.ai/v1",
    methods: [{ kind: "token", header: "Authorization", prefix: "Bearer ", helpUrl: "https://jina.ai/api-dashboard", placeholder: "jina_…", optional: true }],
    availability: "ready",
    docsUrl: "https://github.com/jina-ai/MCP",
  },
  {
    id: "parallel",
    name: "Parallel",
    group: "research",
    color: "#111827",
    description: { es: "Búsqueda web y extracción para agentes.", en: "Web search and extraction for agents." },
    url: "https://mcp.parallel.ai/mcp",
    methods: [{ kind: "none" }, { kind: "token", header: "Authorization", prefix: "Bearer ", helpUrl: "https://platform.parallel.ai/" }],
    availability: "ready",
    docsUrl: "https://docs.parallel.ai/integrations/mcp/search-mcp",
  },
];

export function catalogEntry(id: string): CatalogEntry | undefined {
  return CATALOG.find((e) => e.id === id);
}

/** Iniciales para el logotipo: "Jira y Confluence" → "JC", "GitHub" → "GH". */
export function monogram(name: string): string {
  const words = name.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w) && w.length > 1);
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  const caps = name.replace(/[^A-Z]/g, "");
  return (caps.length >= 2 ? caps.slice(0, 2) : name.slice(0, 2)).toUpperCase();
}

export type ConnectionValues = { token?: string; email?: string; clientId?: string; clientSecret?: string };

export type BuiltConnection =
  | { ok: true; url: string; headers: Record<string, string>; authType: "headers" | "oauth"; ownApp?: { clientId: string; clientSecret?: string } }
  | { ok: false; error: "missing_credentials" | "unavailable" | "bad_method" };

/**
 * Traduce lo que rellena el usuario a cómo se conecta: URL final, cabeceras (se guardan cifradas) y tipo.
 * El valor de la clave nunca se mete en el nombre ni en la URL, salvo el servicio que lo exige (Tavily).
 */
export function buildConnection(entry: CatalogEntry, kind: AuthKind, values: ConnectionValues): BuiltConnection {
  if (entry.availability === "unavailable") return { ok: false, error: "unavailable" };
  const method = entry.methods.find((m) => m.kind === kind);
  if (!method) return { ok: false, error: "bad_method" };
  const token = values.token?.trim() ?? "";
  switch (method.kind) {
    case "oauth":
      return { ok: true, url: entry.url, headers: {}, authType: "oauth" };
    case "none":
      return { ok: true, url: entry.url, headers: {}, authType: "headers" };
    case "token":
      if (!token) return method.optional ? { ok: true, url: entry.url, headers: {}, authType: "headers" } : { ok: false, error: "missing_credentials" };
      return { ok: true, url: entry.url, headers: { [method.header]: `${method.prefix}${stripPrefix(token, method.prefix)}` }, authType: "headers" };
    case "url_param": {
      if (!token) return { ok: false, error: "missing_credentials" };
      const u = new URL(entry.url);
      u.searchParams.set(method.param, token);
      return { ok: true, url: u.toString(), headers: {}, authType: "headers" };
    }
    case "basic": {
      const email = values.email?.trim() ?? "";
      if (!email || !token) return { ok: false, error: "missing_credentials" };
      return { ok: true, url: entry.url, headers: { Authorization: `Basic ${Buffer.from(`${email}:${token}`).toString("base64")}` }, authType: "headers" };
    }
    case "own_app": {
      const clientId = values.clientId?.trim() ?? "";
      if (!clientId) return { ok: false, error: "missing_credentials" };
      return { ok: true, url: entry.url, headers: {}, authType: "oauth", ownApp: { clientId, clientSecret: values.clientSecret?.trim() || undefined } };
    }
  }
}

/** Si el usuario pega "Bearer xxx" no se duplica el prefijo. */
function stripPrefix(token: string, prefix: string): string {
  return prefix && token.toLowerCase().startsWith(prefix.toLowerCase()) ? token.slice(prefix.length) : token;
}
