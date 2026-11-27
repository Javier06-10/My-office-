import { AuthForm } from "@/components/auth-form";
import { SiteHeader } from "@/components/site-header";
import { getDictionary, getLocale } from "@/i18n/dictionaries";

export default async function SignupPage() {
  const [lang, dict] = await Promise.all([getLocale(), getDictionary()]);
  return (
    <>
      <SiteHeader />
      <main className="flex flex-1 items-center justify-center px-6 py-16">
        <AuthForm mode="signup" lang={lang} t={dict.auth} />
      </main>
    </>
  );
}
