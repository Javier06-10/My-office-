import { createVerify, generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { branchNameFor, createAppJwt, ghJson, isRepoFullName, signState, verifyState } from "./core";

describe("JWT de la GitHub App", () => {
  it("firma RS256 verificable con la clave pública y con iss/exp correctos", () => {
    const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const pem = privateKey.export({ type: "pkcs1", format: "pem" }).toString();
    const jwt = createAppJwt("12345", pem, 1_000_000);
    const [h, p, s] = jwt.split(".");
    const v = createVerify("RSA-SHA256");
    v.update(`${h}.${p}`);
    expect(v.verify(publicKey, Buffer.from(s, "base64url"))).toBe(true);
    const payload = JSON.parse(Buffer.from(p, "base64url").toString());
    expect(payload).toEqual({ iat: 1_000_000 - 60, exp: 1_000_000 + 540, iss: "12345" });
  });
});

describe("state firmado", () => {
  const secret = "secreto";
  const state = { orgId: "o1", userId: "u1", lang: "es", exp: 2_000 };

  it("ida y vuelta", () => {
    expect(verifyState(signState(state, secret), secret, 1_000)).toEqual(state);
  });
  it("rechaza caducado, alterado o con otro secreto", () => {
    const t = signState(state, secret);
    expect(verifyState(t, secret, 3_000)).toBeNull();
    expect(verifyState(t, "otro", 1_000)).toBeNull();
    const [body, mac] = t.split(".");
    const forged = Buffer.from(JSON.stringify({ ...state, orgId: "o2" })).toString("base64url");
    expect(verifyState(`${forged}.${mac}`, secret, 1_000)).toBeNull();
    expect(verifyState(`${body}`, secret, 1_000)).toBeNull();
  });
});

describe("utilidades", () => {
  it("valida owner/repo", () => {
    expect(isRepoFullName("vercel/next.js")).toBe(true);
    expect(isRepoFullName("a/b.git")).toBe(false);
    expect(isRepoFullName("../etc")).toBe(false);
    expect(isRepoFullName("owner/repo/extra")).toBe(false);
  });
  it("rama prudente con prefijo y id", () => {
    expect(branchNameFor("Página de Contacto!", "abcdef12-3456")).toBe("myoficina/pagina-de-contacto-abcdef12");
  });
  it("ghJson usa api.github.com, cabeceras y no sigue redirecciones", async () => {
    const f = vi.fn(async () => new Response(JSON.stringify({ ok: 1 }), { status: 200 }));
    await expect(ghJson(f, "/repos/a/b", "tok")).resolves.toEqual({ ok: 1 });
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.github.com/repos/a/b");
    expect((init.headers as Record<string, string>).authorization).toBe("Bearer tok");
    expect(init.redirect).toBe("error");
    await expect(ghJson(f, "https://evil.example/x", "tok")).rejects.toThrow();
  });
});
