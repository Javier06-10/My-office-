import { describe, expect, it } from "vitest";
import { appNameFor, buildAppManifest, manifestTarget } from "@/lib/github/manifest";
import { buildConnection, CATALOG, catalogEntry, CONNECTOR_GROUPS, monogram } from "./catalog";

describe("catálogo de conectores", () => {
  it("ids únicos, URLs https y grupos válidos", () => {
    expect(new Set(CATALOG.map((e) => e.id)).size).toBe(CATALOG.length);
    for (const e of CATALOG) {
      expect(new URL(e.url).protocol).toBe("https:");
      expect(CONNECTOR_GROUPS).toContain(e.group);
      // Lo disponible tiene alguna forma de conectar; lo no disponible explica por qué.
      if (e.availability === "unavailable") expect(e.note).toBeDefined();
      else expect(e.methods.length).toBeGreaterThan(0);
    }
    for (const g of CONNECTOR_GROUPS) expect(CATALOG.some((e) => e.group === g)).toBe(true);
  });

  it("monogramas", () => {
    expect(monogram("Jira y Confluence")).toBe("JC");
    expect(monogram("GitHub")).toBe("GH");
    expect(monogram("Notion")).toBe("NO");
    expect(monogram("Jina AI")).toBe("JA");
  });

  it("token en cabecera, sin duplicar el prefijo", () => {
    const linear = catalogEntry("linear")!;
    expect(buildConnection(linear, "token", { token: "lin_api_x" })).toEqual({
      ok: true,
      url: linear.url,
      headers: { Authorization: "Bearer lin_api_x" },
      authType: "headers",
    });
    expect(buildConnection(linear, "token", { token: "Bearer lin_api_x" })).toMatchObject({ headers: { Authorization: "Bearer lin_api_x" } });
    expect(buildConnection(linear, "token", { token: " " })).toEqual({ ok: false, error: "missing_credentials" });
    expect(buildConnection(linear, "oauth", {})).toMatchObject({ ok: true, authType: "oauth", headers: {} });
  });

  it("clave opcional, en URL, básica y app propia", () => {
    expect(buildConnection(catalogEntry("jina")!, "token", {})).toMatchObject({ ok: true, headers: {} });
    const tavily = buildConnection(catalogEntry("tavily")!, "url_param", { token: "tvly-1" });
    expect(tavily.ok && new URL(tavily.url).searchParams.get("tavilyApiKey")).toBe("tvly-1");
    const basic = buildConnection(catalogEntry("atlassian")!, "basic", { email: "a@b.c", token: "t" });
    expect(basic.ok && basic.headers.Authorization).toBe(`Basic ${Buffer.from("a@b.c:t").toString("base64")}`);
    expect(buildConnection(catalogEntry("atlassian")!, "basic", { token: "t" })).toEqual({ ok: false, error: "missing_credentials" });
    expect(buildConnection(catalogEntry("slack")!, "own_app", { clientId: "123", clientSecret: "" })).toMatchObject({
      ok: true,
      authType: "oauth",
      ownApp: { clientId: "123", clientSecret: undefined },
    });
  });

  it("no se conecta lo no disponible ni con un método que no tiene", () => {
    expect(buildConnection(catalogEntry("figma")!, "oauth", {})).toEqual({ ok: false, error: "unavailable" });
    expect(buildConnection(catalogEntry("sentry")!, "token", { token: "x" })).toEqual({ ok: false, error: "bad_method" });
  });
});

describe("manifiesto de la GitHub App", () => {
  it("URLs de vuelta y permisos mínimos", () => {
    const m = buildAppManifest("http://localhost:3000/", "MyOficina Acme ab12");
    expect(m.redirect_url).toBe("http://localhost:3000/api/github/manifest");
    // La de instalación va primera: GitHub vuelve a la primera callback tras instalar.
    expect(m.callback_urls[0]).toBe("http://localhost:3000/api/github/setup");
    expect(m.callback_urls).toContain("http://localhost:3000/api/auth/callback/github");
    // Sin webhook (GitHub rechaza URLs no públicas) ni permisos de cuenta (no admitidos en el manifiesto).
    expect(m).not.toHaveProperty("hook_attributes");
    expect(m.default_permissions).not.toHaveProperty("email_addresses");
    expect(m.public).toBe(false);
    expect(m.default_permissions).toMatchObject({ contents: "write", pull_requests: "write", metadata: "read" });
  });

  it("nombre limpio y destino (cuenta u organización)", () => {
    expect(appNameFor("Ñandú & Cía.", "ab12")).toBe("MyOficina Nandu Cia ab12");
    expect(manifestTarget("s.t")).toBe("https://github.com/settings/apps/new?state=s.t");
    expect(manifestTarget("s", "acme-inc")).toBe("https://github.com/organizations/acme-inc/settings/apps/new?state=s");
    // Un nombre de organización inválido no cambia el destino.
    expect(manifestTarget("s", "../evil")).toBe("https://github.com/settings/apps/new?state=s");
  });
});
