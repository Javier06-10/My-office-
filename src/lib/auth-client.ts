import { createAuthClient } from "better-auth/react";
import { organizationClient } from "better-auth/client/plugins";

/** Cliente de autenticación para Client Components (misma URL que la app). */
export const authClient = createAuthClient({ plugins: [organizationClient()] });
