import "server-only";
import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z
    .string()
    .min(1)
    .refine((v) => /^(postgres(ql)?|pglite):\/\//.test(v), "Debe empezar por postgres:// o pglite://"),
  BETTER_AUTH_SECRET: z.string().min(32, "Usa al menos 32 caracteres aleatorios"),
  BETTER_AUTH_URL: z.url(),
});

export type ServerEnv = z.infer<typeof schema>;

let cached: ServerEnv | undefined;

/** Variables de entorno del servidor, validadas la primera vez que se piden. */
export function serverEnv(): ServerEnv {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const detalle = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Variables de entorno inválidas (ver .env.example):\n${detalle}`);
  }
  cached = parsed.data;
  return cached;
}
