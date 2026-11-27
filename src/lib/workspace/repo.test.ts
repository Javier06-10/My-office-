import { describe, expect, it } from "vitest";
import { openPullRequest } from "./repo";

/** API de GitHub simulada que registra las llamadas. */
function fakeGitHub() {
  const calls: { method: string; path: string; body: unknown }[] = [];
  let n = 0;
  const fetchFn = async (url: string, init?: RequestInit) => {
    const path = url.replace("https://api.github.com", "");
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method: init?.method ?? "GET", path, body });
    const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status });
    if (path.endsWith("/git/commits/base123")) return json({ tree: { sha: "tree-base" } });
    if (path.endsWith("/git/blobs")) return json({ sha: `blob-${++n}` }, 201);
    if (path.endsWith("/git/trees")) return json({ sha: "tree-new" }, 201);
    if (path.endsWith("/git/commits")) return json({ sha: "commit-new" }, 201);
    if (path.endsWith("/git/refs")) return json({ ref: "x" }, 201);
    if (path.endsWith("/pulls")) return json({ html_url: "https://github.com/o/r/pull/7" }, 201);
    return json({ message: "Not Found" }, 404);
  };
  return { calls, fetchFn };
}

describe("openPullRequest", () => {
  it("crea blobs, árbol sobre la base, commit, rama y PR", async () => {
    const gh = fakeGitHub();
    const url = await openPullRequest(gh.fetchFn, "tok", {
      repo: "o/r",
      baseBranch: "main",
      baseSha: "base123",
      branch: "myoficina/login-abcd1234",
      title: "Login",
      body: "Resumen",
      changes: [
        { path: "src/a.ts", content: "a" },
        { path: "viejo.txt", content: null },
      ],
    });
    expect(url).toBe("https://github.com/o/r/pull/7");
    const posts = gh.calls.filter((c) => c.method === "POST").map((c) => c.path);
    expect(posts).toEqual([
      "/repos/o/r/git/blobs",
      "/repos/o/r/git/trees",
      "/repos/o/r/git/commits",
      "/repos/o/r/git/refs",
      "/repos/o/r/pulls",
    ]);
    const tree = gh.calls.find((c) => c.path.endsWith("/git/trees"))!.body as { base_tree: string; tree: unknown[] };
    expect(tree.base_tree).toBe("tree-base");
    expect(tree.tree).toEqual([
      { path: "src/a.ts", mode: "100644", type: "blob", sha: "blob-1" },
      { path: "viejo.txt", mode: "100644", type: "blob", sha: null },
    ]);
    expect(gh.calls.find((c) => c.path.endsWith("/git/commits") && c.method === "POST")!.body).toMatchObject({
      parents: ["base123"],
    });
    expect(gh.calls.find((c) => c.path.endsWith("/pulls"))!.body).toMatchObject({
      head: "myoficina/login-abcd1234",
      base: "main",
    });
  });

  it("rechaza rutas peligrosas o sin cambios antes de llamar a GitHub", async () => {
    const gh = fakeGitHub();
    const base = { repo: "o/r", baseBranch: "main", baseSha: "base123", branch: "b", title: "t", body: "" };
    await expect(openPullRequest(gh.fetchFn, "tok", { ...base, changes: [] })).rejects.toThrow();
    await expect(openPullRequest(gh.fetchFn, "tok", { ...base, changes: [{ path: "../x", content: "y" }] })).rejects.toThrow();
    expect(gh.calls).toHaveLength(0);
  });
});
