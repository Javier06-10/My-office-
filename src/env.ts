import "server-only";
import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z
    .string()
    .min(1)
    .refine((v) => /^(postgres(ql)?|pglite):\/\//.test(v), "Debe empezar por postgres:// o pglite://"),
  BETTER_AUTH_SECRET: z.string().min(32, "Usa al menos 32 caracteres aleatorios"),
  BETTER_AUTH_URL: z.url(),
  /** 32 bytes en base64url: cifra las claves de API guardadas en la BD. Si se pierde, hay que volver a meterlas. */
  ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, "base64url").length === 32, "Deben ser 32 bytes en base64url"),
  /** Claves de la plataforma (versión alojada). Opcionales: se usan si la organización no tiene la suya. */
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  OPENAI_API_KEY: z.string().min(1).optional(),
  /** "true" activa el proveedor de eco "demo"; "false" lo apaga. Por defecto: activo salvo en producción. */
  MYOFICINA_DEMO_PROVIDER: z.enum(["true", "false"]).optional(),
  /**
   * Orígenes MCP de confianza, separados por comas (p. ej. `http://localhost:4000`). Saltan la protección
   * SSRF y admiten http. Solo para servidores internos que controla el operador; nunca datos de usuario.
   */
  MYOFICINA_MCP_TRUSTED_ORIGINS: z.string().optional(),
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
