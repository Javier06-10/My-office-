import { GITHUB_API, ghJson, type FetchLike } from "@/lib/github/core";
import { extractRepoTarball, isSafeRelativePath, type Change, type FileMap } from "./files";

/** Operaciones con el repo de GitHub (token de instalación). `fetchFn` inyectable para tests. */

export async function resolveBaseSha(fetchFn: FetchLike, token: string, repo: string, branch: string): Promise<string> {
  const r = await ghJson<{ sha: string }>(fetchFn, `/repos/${repo}/commits/${encodeURIComponent(branch)}`, token);
  return r.sha;
}

const cache = new Map<string, FileMap>();
const CACHE_SIZE = 5;

/** Archivos del repo en un commit (tarball). Cacheado en memoria por repo@sha. */
export async function loadBaseFiles(fetchFn: FetchLike, token: string, repo: string, sha: string): Promise<FileMap> {
  const key = `${repo}@${sha}`;
  const hit = cache.get(key);
  if (hit) return new Map(hit);
  // El endpoint redirige a codeload.github.com (dominio de GitHub) con un enlace firmado: aquí sí se sigue.
  const res = await fetchFn(`${GITHUB_API}/repos/${repo}/tarball/${sha}`, {
    headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "myoficina" },
    redirect: "follow",
  });
  if (!res.ok) throw new Error(`No se pudo descargar ${repo}@${sha}: ${res.status}`);
  const { files } = await extractRepoTarball(Buffer.from(await res.arrayBuffer()));
  cache.set(key, files);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  return new Map(files);
}

export type PullRequestInput = {
  repo: string;
  baseBranch: string;
  baseSha: string;
  branch: string;
  title: string;
  body: string;
  changes: Pick<Change, "path" | "content">[];
};

/**
 * Crea la rama con UN commit con todos los cambios y abre el PR, sin clonar nada (Git Data API):
 * blobs → árbol sobre el árbol base → commit → ref → pull request.
 */
export async function openPullRequest(fetchFn: FetchLike, token: string, pr: PullRequestInput): Promise<string> {
  if (pr.changes.length === 0) throw new Error("No hay cambios que proponer");
  if (pr.changes.some((c) => !isSafeRelativePath(c.path))) throw new Error("Ruta de archivo no válida");
  const api = (path: string, body?: unknown) =>
    ghJson<Record<string, unknown>>(fetchFn, `/repos/${pr.repo}${path}`, token, body ? { method: "POST", body } : {});

  const baseCommit = (await api(`/git/commits/${pr.baseSha}`)) as { tree: { sha: string } };
  const tree = [];
  for (const c of pr.changes) {
    if (c.content === null) {
      tree.push({ path: c.path, mode: "100644", type: "blob", sha: null });
    } else {
      const blob = (await api("/git/blobs", { content: c.content, encoding: "utf-8" })) as { sha: string };
      tree.push({ path: c.path, mode: "100644", type: "blob", sha: blob.sha });
    }
  }
  const newTree = (await api("/git/trees", { base_tree: baseCommit.tree.sha, tree })) as { sha: string };
  const commit = (await api("/git/commits", {
    message: pr.title,
    tree: newTree.sha,
    parents: [pr.baseSha],
  })) as { sha: string };
  await api("/git/refs", { ref: `refs/heads/${pr.branch}`, sha: commit.sha });
  const pull = (await api("/pulls", { title: pr.title, head: pr.branch, base: pr.baseBranch, body: pr.body })) as {
    html_url: string;
  };
  return pull.html_url;
}
