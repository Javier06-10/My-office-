import { CircleAlert } from "lucide-react";
import { headers } from "next/headers";
import Link from "next/link";
import type { Locale } from "@/i18n/config";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { getOrgContext } from "@/lib/org-context";
import { budgetAlert } from "@/lib/usage/budget";

/** Aviso bajo la cabecera de toda la oficina cuando el gasto del mes se acerca al tope o lo alcanza. */
export async function BudgetBanner({ lang, t }: { lang: Locale; t: Dictionary["usage"]["budget"] }) {
  const ctx = await getOrgContext(await headers());
  if (!ctx) return null;
  const { state, percent } = await budgetAlert(ctx.organizationId);
  if (state !== "warning" && state !== "reached") return null;
  const reached = state === "reached";
  return (
    <div
      role={reached ? "alert" : "status"}
      className={`flex flex-wrap items-center justify-center gap-2 border-b px-6 py-2 text-sm ${reached ? "border-danger/40 bg-danger/10 text-danger" : "border-[#f59e0b]/50 bg-[#f59e0b]/15"}`}
    >
      <CircleAlert aria-hidden className="h-4 w-4 shrink-0" />
      <span>{reached ? t.bannerReached : t.bannerWarning.replace("{percent}", String(percent))}</span>
      <Link href={`/${lang}/office/usage`} className="font-medium underline">
        {t.bannerLink}
      </Link>
    </div>
  );
}
