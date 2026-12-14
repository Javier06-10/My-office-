"use server";

import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
import { isLocale } from "@/i18n/config";
import { canManage, getOrgContext } from "@/lib/org-context";
import { deleteCredential, saveCredential, validateProviderBaseUrl } from "@/lib/providers";
import { isKeyedProvider, providerUsesBaseUrl } from "@/lib/providers/catalog";

export type ProviderFormState = { status: "idle" | "saved" | "removed" | "invalid" | "invalid_url" | "forbidden" | "error" };

const input = z.object({
  lang: z.string().refine(isLocale),
  provider: z.string().refine(isKeyedProvider),
  intent: z.enum(["save", "remove"]),
  apiKey: z.string().optional(),
  baseUrl: z.string().optional(),
});

export async function providerKeyAction(_prev: ProviderFormState, formData: FormData): Promise<ProviderFormState> {
  const parsed = input.safeParse({
    lang: formData.get("lang"),
    provider: formData.get("provider"),
    intent: formData.get("intent"),
    apiKey: formData.get("apiKey") ?? undefined,
    baseUrl: formData.get("baseUrl") ?? undefined,
  });
  if (!parsed.success) return { status: "invalid" };
  const { lang, provider, intent } = parsed.data;
  if (!isKeyedProvider(provider)) return { status: "invalid" };

  const ctx = await getOrgContext(await headers());
  if (!ctx || !canManage(ctx)) return { status: "forbidden" };

  try {
    if (intent === "remove") {
      await deleteCredential(ctx.organizationId, provider);
    } else if (providerUsesBaseUrl(provider)) {
      const cleanUrl = validateProviderBaseUrl(parsed.data.baseUrl ?? "");
      if (!cleanUrl) return { status: "invalid_url" };
      const apiKey = (parsed.data.apiKey ?? "").trim();
      if (apiKey && (apiKey.length < 4 || apiKey.length > 500 || /\s/.test(apiKey))) return { status: "invalid" };
      await saveCredential(ctx.organizationId, provider, apiKey, ctx.userId, cleanUrl);
    } else {
      const apiKey = (parsed.data.apiKey ?? "").trim();
      if (apiKey.length < 10 || apiKey.length > 500 || /\s/.test(apiKey)) return { status: "invalid" };
      await saveCredential(ctx.organizationId, provider, apiKey, ctx.userId);
    }
  } catch (err) {
    console.error("[providers] no se pudo guardar la clave", { provider, err });
    return { status: "error" };
  }
  revalidatePath(`/${lang}/office`, "layout");
  return { status: intent === "remove" ? "removed" : "saved" };
}
