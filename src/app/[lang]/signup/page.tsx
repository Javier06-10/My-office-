import { Suspense } from "react";
import { AuthForm } from "@/components/auth-form";
import { GitHubLoginSlot } from "@/components/github/github-login-slot";
import { SiteHeader } from "@/components/site-header";
import { getDictionary, getLocale } from "@/i18n/dictionaries";

export default async function SignupPage() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <SiteHeader />
      <main className="flex flex-1 flex-col items-center justify-center gap-4 px-6 py-16">
        <Suspense fallback={null}>
          <GitHubLoginSlot label={dict.auth.continueWithGitHub} or={dict.auth.or} callbackURL={`/${lang}/office`} />
        </Suspense>
        <AuthForm mode="signup" lang={lang} t={dict.auth} />
      </main>
    </>
  );
}
