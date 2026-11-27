import { connection } from "next/server";
import { githubConfig } from "@/lib/github";
import { GitHubLoginButton } from "./github-login-button";

/**
 * Botón de GitHub solo si la App está configurada en ESTE servidor. Es dinámico (`connection()`), así depende
 * de las variables reales en ejecución y no de las del build. Debe ir dentro de un <Suspense>.
 */
export async function GitHubLoginSlot({ label, or, callbackURL }: { label: string; or: string; callbackURL: string }) {
  await connection();
  if (!githubConfig()) return null;
  return (
    <div className="flex w-full max-w-sm flex-col gap-3">
      <GitHubLoginButton label={label} callbackURL={callbackURL} />
      <p className="text-center text-xs text-muted">{or}</p>
    </div>
  );
}
