"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { isLocale } from "@/i18n/config";
import { auth } from "@/lib/auth";
import { createOrganizationWithOffice } from "@/lib/organizations";

export type OnboardingState = { error: "name" | "generic" | null };

const input = z.object({
  lang: z.string().refine(isLocale),
  name: z.string().trim().min(2).max(60),
});

export async function createOrganizationAction(
  _prev: OnboardingState,
  formData: FormData,
): Promise<OnboardingState> {
  const parsed = input.safeParse({ lang: formData.get("lang"), name: formData.get("name") });
  if (!parsed.success) return { error: "name" };
  const { lang, name } = parsed.data;

  const requestHeaders = await headers();
  const session = await auth.api.getSession({ headers: requestHeaders });
  if (!session) redirect(`/${lang}/login`);

  try {
    await createOrganizationWithOffice(name, requestHeaders);
  } catch (err) {
    console.error("[onboarding] no se pudo crear la organización", err);
    return { error: "generic" };
  }
  redirect(`/${lang}/office`);
}
