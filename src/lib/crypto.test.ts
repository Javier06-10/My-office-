import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, keyHint, parseKey } from "./crypto";

const key = randomBytes(32);

describe("cifrado de secretos", () => {
  it("cifra y descifra (ida y vuelta)", () => {
    const enc = encryptSecret("sk-ant-secreto-123", key);
    expect(enc.startsWith("v1.")).toBe(true);
    expect(enc).not.toContain("secreto");
    expect(decryptSecret(enc, key)).toBe("sk-ant-secreto-123");
  });

  it("usa un IV distinto en cada cifrado", () => {
    expect(encryptSecret("x", key)).not.toBe(encryptSecret("x", key));
  });

  it("falla con otra clave o si se altera el texto", () => {
    const enc = encryptSecret("sk-1", key);
    expect(() => decryptSecret(enc, randomBytes(32))).toThrow();
    const parts = enc.split(".");
    parts[3] = Buffer.from("otra-cosa").toString("base64url");
    expect(() => decryptSecret(parts.join("."), key)).toThrow();
  });

  it("valida el tamaño de la clave maestra", () => {
    expect(() => parseKey(randomBytes(16).toString("base64url"))).toThrow();
    expect(parseKey(key.toString("base64url")).length).toBe(32);
  });

  it("la pista solo deja ver los 4 últimos caracteres", () => {
    expect(keyHint("  sk-abcdefgh  ")).toBe("efgh");
  });
});
