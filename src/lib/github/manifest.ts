/**
 * Manifiesto de la GitHub App para crearla con un clic (flujo "app manifest"). Pura: sin red ni entorno.
 * Permisos mínimos para que los equipos lean y escriban en su repo y abran PRs. Sin webhooks: GitHub rechaza el
 * manifiesto si la URL del webhook no es pública (localhost), así que no se manda `hook_attributes`. Tampoco
 * permisos de cuenta (como el email): `default_permissions` solo admite permisos de repositorio/organización.
 * `request_oauth_on_install` hace que GitHub vuelva a `/api/github/setup` con un `code` para comprobar quién
 * instaló; por eso esa URL va la PRIMERA en `callback_urls` (la de inicio de sesión, detrás).
 */
export function buildAppManifest(baseUrl: string, name: string) {
  const base = baseUrl.replace(/\/$/, "");
  return {
    name: name.slice(0, 34),
    url: base,
    redirect_url: `${base}/api/github/manifest`,
    callback_urls: [`${base}/api/github/setup`, `${base}/api/auth/callback/github`],
    setup_url: `${base}/api/github/setup`,
    request_oauth_on_install: true,
    setup_on_update: false,
    public: false,
    default_permissions: { contents: "write", pull_requests: "write", issues: "read", metadata: "read" },
  };
}

/** Nombre para la App: GitHub los exige únicos en todo GitHub, de ahí el sufijo aleatorio. */
export function appNameFor(orgName: string, suffix: string): string {
  const clean = orgName
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9 -]/g, "")
    .trim()
    .slice(0, 18);
  return `MyOficina ${clean || "App"} ${suffix}`.replace(/\s+/g, " ").trim();
}

/** Formulario de GitHub donde se crea la App: en la cuenta personal o en una organización de GitHub. */
export function manifestTarget(state: string, githubOrg?: string): string {
  const org = githubOrg?.trim();
  const base =
    org && /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(org)
      ? `https://github.com/organizations/${encodeURIComponent(org)}/settings/apps/new`
      : "https://github.com/settings/apps/new";
  return `${base}?state=${encodeURIComponent(state)}`;
}
