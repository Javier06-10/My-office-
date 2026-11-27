import type { Dictionary } from "./es";

const en: Dictionary = {
  meta: {
    title: "MyOficina — your office of AI agents",
    description: "Build your office by departments with teams of AI agents. Open source.",
  },
  common: {
    appName: "MyOficina",
    language: "Language",
    signOut: "Sign out",
    loading: "Loading…",
  },
  home: {
    headline: "Your office, full of AI teams",
    tagline:
      "Create departments, add ready-to-work agent teams and make them more professional with skills and tools.",
    ctaSignup: "Create my office",
    ctaLogin: "I already have an account",
    openSource: "Open source · AGPL-3.0",
  },
  auth: {
    loginTitle: "Sign in to your office",
    signupTitle: "Create your account",
    name: "Name",
    email: "Email",
    password: "Password",
    passwordHint: "At least 10 characters",
    submitLogin: "Sign in",
    submitSignup: "Create account",
    toSignup: "No account yet? Create one",
    toLogin: "Already have an account? Sign in",
    errorGeneric: "Something went wrong. Check your details and try again.",
    errorCredentials: "Wrong email or password.",
  },
  onboarding: {
    title: "Name your organization",
    subtitle: "We'll create your first office inside it. You can add departments later.",
    orgName: "Organization name",
    submit: "Create office",
    errorName: "Enter a name between 2 and 60 characters.",
    errorGeneric: "Could not create the organization. Please try again.",
  },
  office: {
    title: "Your office",
    emptyTitle: "The office is empty",
    emptyBody: "Your departments and agent teams will show up here. Next up: the first agent (phase 1).",
    organization: "Organization",
  },
};

export default en;
