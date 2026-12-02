import "server-only";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";
import { decryptSecret, encryptSecret, parseKey } from "@/lib/crypto";

/**
 * GitHub App creada con un clic desde la app (flujo manifest): sus credenciales se guardan CIFRADAS con
 * ENCRYPTION_KEY en un fichero local (`.data/github-app.enc`, fuera de git). Las variables GITHUB_APP_* del
 * entorno, si están, mandan sobre este fichero. Se lee de forma síncrona porque la configuración de inicio
 * de sesión (Better Auth) se construye al arrancar.
 */
export type StoredGitHubApp = {
  appId: string;
  slug: string;
  clientId: string;
  clientSecret: string;
  privateKey: string;
  htmlUrl?: string;
  owner?: string;
  createdAt: string;
};

const FILE = path.join(process.cwd(), ".data", "github-app.enc");
let cache: { mtimeMs: number; app: StoredGitHubApp | null } | undefined;

function key() {
  const raw = process.env.ENCRYPTION_KEY;
  return raw ? parseKey(raw) : null;
}

export function readStoredGitHubApp(): StoredGitHubApp | null {
  let mtimeMs: number;
  try {
    mtimeMs = statSync(FILE).mtimeMs;
  } catch {
    return null;
  }
  if (cache && cache.mtimeMs === mtimeMs) return cache.app;
  const k = key();
  let app: StoredGitHubApp | null = null;
  if (k) {
    try {
      app = JSON.parse(decryptSecret(readFileSync(FILE, "utf8"), k)) as StoredGitHubApp;
    } catch (err) {
      console.error("[github] no se pudo leer la App guardada (¿cambió ENCRYPTION_KEY?)", err);
    }
  }
  cache = { mtimeMs, app };
  return app;
}

export function writeStoredGitHubApp(app: StoredGitHubApp) {
  const k = key();
  if (!k) throw new Error("Falta ENCRYPTION_KEY");
  mkdirSync(path.dirname(FILE), { recursive: true });
  writeFileSync(FILE, encryptSecret(JSON.stringify(app), k), { encoding: "utf8", mode: 0o600 });
  cache = undefined;
}
