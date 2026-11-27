import { Suspense } from "react";
import { ConfirmSubmit } from "@/components/confirm-submit";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { listMcpServers } from "@/lib/mcp";
import { canManage } from "@/lib/org-context";
import { requireOrg } from "@/lib/session";
import { deleteMcpServerAction } from "./actions";
import { McpForm } from "./mcp-form";

export default async function McpPage() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-6 py-10">
        <div>
          <h1 className="text-3xl font-semibold tracking-tight">{dict.mcp.title}</h1>
          <p className="mt-1 text-sm text-muted">{dict.mcp.subtitle}</p>
        </div>
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Servers lang={lang} t={dict.mcp} />
        </Suspense>
      </main>
    </>
  );
}

async function Servers({ lang, t }: { lang: Locale; t: Dictionary["mcp"] }) {
  const ctx = await requireOrg(lang);
  const servers = await listMcpServers(ctx.organizationId);
  const manager = canManage(ctx);
  return (
    <div className="flex flex-col gap-6">
      {servers.length === 0 ? (
        <p className="text-sm text-muted">{t.empty}</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {servers.map((s) => (
            <li key={s.id} className="flex items-start justify-between gap-4 rounded-xl border border-border bg-surface p-4">
              <div className="min-w-0">
                <p className="font-medium">{s.name}</p>
                <p className="truncate font-mono text-xs text-muted">{s.url}</p>
                <p className="mt-1 text-xs text-muted">
                  {s.approvalMode === "read_only_auto" ? t.approvalReadOnly : t.approvalAlways}
                  {s.headerNames && ` · ${t.headers}: ${s.headerNames}`}
                </p>
              </div>
              {manager && (
                <form action={deleteMcpServerAction}>
                  <input type="hidden" name="lang" value={lang} />
                  <input type="hidden" name="serverId" value={s.id} />
                  <ConfirmSubmit message={t.deleteConfirm} className="text-sm text-danger hover:underline">
                    {t.delete}
                  </ConfirmSubmit>
                </form>
              )}
            </li>
          ))}
        </ul>
      )}
      {manager ? <McpForm lang={lang} t={t} /> : <p className="text-sm text-muted">{t.readOnly}</p>}
    </div>
  );
}
