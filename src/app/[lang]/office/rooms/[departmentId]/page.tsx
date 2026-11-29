import { notFound } from "next/navigation";
import { Suspense } from "react";
import { OfficeHeader } from "@/components/office-header";
import { RoomView } from "@/components/office-map/room-view";
import type { Locale } from "@/i18n/config";
import { getDictionary, getLocale } from "@/i18n/dictionaries";
import type { Dictionary } from "@/i18n/dictionaries/es";
import { roomData } from "@/lib/office/room";
import { officeSnapshot } from "@/lib/office/snapshot";
import { requireOrg } from "@/lib/session";

export default async function RoomPage({ params }: PageProps<"/[lang]/office/rooms/[departmentId]">) {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <OfficeHeader />
      <main className="mx-auto w-full max-w-7xl flex-1 px-6 py-8">
        <Suspense fallback={<p className="text-muted">{dict.common.loading}</p>}>
          <Content lang={lang} dict={dict} params={params} />
        </Suspense>
      </main>
    </>
  );
}

async function Content({ lang, dict, params }: { lang: Locale; dict: Dictionary; params: Promise<{ departmentId: string }> }) {
  const { departmentId } = await params;
  const ctx = await requireOrg(lang);
  const [snapshot, room] = await Promise.all([officeSnapshot(ctx.organizationId), roomData(ctx.organizationId, departmentId)]);
  if (!room) notFound();
  return <RoomView lang={lang} snapshot={snapshot} room={room} dict={dict} />;
}
