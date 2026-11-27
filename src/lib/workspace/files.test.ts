import { gzipSync } from "node:zlib";
import { pack } from "tar-stream";
import { describe, expect, it } from "vitest";
import { applyChanges, diffFiles, extractRepoTarball, isSafeRelativePath, WORKSPACE_LIMITS } from "./files";

async function tarball(entries: Record<string, string | Buffer>): Promise<Buffer> {
  const p = pack();
  for (const [name, body] of Object.entries(entries)) p.entry({ name }, body);
  p.finalize();
  const chunks: Buffer[] = [];
  for await (const c of p) chunks.push(c as Buffer);
  return gzipSync(Buffer.concat(chunks));
}

describe("extractRepoTarball", () => {
  it("quita la carpeta raíz de GitHub y salta binarios, carpetas pesadas y archivos grandes", async () => {
    const gz = await tarball({
      "owner-repo-abc/README.md": "# Hola",
      "owner-repo-abc/src/index.ts": "export {}",
      "owner-repo-abc/node_modules/x/index.js": "nope",
      "owner-repo-abc/logo.png": Buffer.from([0x89, 0x50, 0x00, 0x01]),
      "owner-repo-abc/big.txt": "x".repeat(WORKSPACE_LIMITS.maxFileBytes + 1),
    });
    const { files, skipped } = await extractRepoTarball(gz);
    expect([...files.keys()].sort()).toEqual(["README.md", "src/index.ts"]);
    expect(files.get("README.md")).toBe("# Hola");
    expect(skipped).toBe(3);
  });
});

describe("rutas", () => {
  it("solo rutas relativas sin escapes", () => {
    expect(isSafeRelativePath("src/a.ts")).toBe(true);
    expect(isSafeRelativePath("../etc/passwd")).toBe(false);
    expect(isSafeRelativePath("/abs")).toBe(false);
    expect(isSafeRelativePath("a//b")).toBe(false);
    expect(isSafeRelativePath("a\\b")).toBe(false);
  });
});

describe("diffFiles / applyChanges", () => {
  const base = new Map([
    ["a.txt", "1"],
    ["b.txt", "2"],
    ["c.txt", "3"],
  ]);
  it("detecta nuevos, modificados y borrados", () => {
    const current = new Map([
      ["a.txt", "1"],
      ["b.txt", "2bis"],
      ["d.txt", "4"],
    ]);
    expect(diffFiles(base, current)).toEqual([
      { path: "b.txt", content: "2bis", baseContent: "2" },
      { path: "c.txt", content: null, baseContent: "3" },
      { path: "d.txt", content: "4", baseContent: null },
    ]);
  });
  it("aplicar los cambios a la base reproduce el estado actual", () => {
    const current = new Map([
      ["a.txt", "1"],
      ["d.txt", "4"],
    ]);
    expect(applyChanges(base, diffFiles(base, current))).toEqual(current);
  });
});
