import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { OfficeHeader } from "@/components/office-header";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { meetingView } from "@/lib/board";
import { requireOrg } from "@/lib/session";
import { MeetingRoom } from "./meeting-room";

export default async function MeetingPage({ params }: PageProps<"/[lang]/office/meetings/[meetingId]">) {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 px-6 py-6">
        <Link href={`/${lang}/office/meetings`} className="inline-flex items-center gap-1 text-sm text-muted hover:text-foreground">
          <ArrowLeft aria-hidden className="h-4 w-4" /> {dict.meetings.back}
        </Link>
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Content lang={lang} dict={dict} params={params} />
        </Suspense>
      </main>
    </>
  );
}

async function Content({ lang, dict, params }: { lang: Locale; dict: Dictionary; params: Promise<{ meetingId: string }> }) {
  const { meetingId } = await params;
  const ctx = await requireOrg(lang);
  const view = await meetingView(ctx.organizationId, meetingId);
  if (!view) notFound();
  return <MeetingRoom lang={lang} initial={view} t={dict.meetings} md={dict.chat} />;
}
