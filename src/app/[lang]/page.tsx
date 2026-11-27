import Link from "next/link";
import { SiteHeader } from "@/components/site-header";
import { getDictionary, getLocale } from "@/i18n/dictionaries";

export default async function HomePage() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <SiteHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col justify-center gap-6 px-6 py-16">
        <h1 className="text-4xl font-semibold tracking-tight sm:text-5xl">{dict.home.headline}</h1>
        <p className="max-w-2xl text-lg text-muted">{dict.home.tagline}</p>
        <div className="flex flex-wrap gap-3">
          <Link
            href={`/${lang}/signup`}
            className="rounded-md bg-accent px-5 py-2.5 font-medium text-accent-foreground"
          >
            {dict.home.ctaSignup}
          </Link>
          <Link href={`/${lang}/login`} className="rounded-md border border-border px-5 py-2.5 font-medium">
            {dict.home.ctaLogin}
          </Link>
        </div>
        <p className="text-sm text-muted">{dict.home.openSource}</p>
      </main>
    </>
  );
}
