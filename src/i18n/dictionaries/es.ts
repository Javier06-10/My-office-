/**
 * Diccionario de referencia (español). Define la forma de todos los demás:
 * `en.ts` se tipa contra este, así que una clave que falte en inglés rompe el build.
 */
const es = {
  meta: {
    title: "MyOficina — tu oficina de agentes IA",
    description: "Monta tu oficina por departamentos con equipos de agentes IA. Open source.",
  },
  common: {
    appName: "MyOficina",
    language: "Idioma",
    signOut: "Cerrar sesión",
    loading: "Cargando…",
  },
  home: {
    headline: "Tu oficina, llena de equipos de IA",
    tagline:
      "Crea departamentos, añade equipos de agentes listos para trabajar y hazlos más profesionales con skills y herramientas.",
    ctaSignup: "Crear mi oficina",
    ctaLogin: "Ya tengo cuenta",
    openSource: "Open source · AGPL-3.0",
  },
  auth: {
    loginTitle: "Entrar a tu oficina",
    signupTitle: "Crea tu cuenta",
    name: "Nombre",
    email: "Correo electrónico",
    password: "Contraseña",
    passwordHint: "Mínimo 10 caracteres",
    submitLogin: "Entrar",
    submitSignup: "Crear cuenta",
    toSignup: "¿No tienes cuenta? Créala",
    toLogin: "¿Ya tienes cuenta? Entra",
    errorGeneric: "No se pudo completar. Revisa los datos e inténtalo de nuevo.",
    errorCredentials: "Correo o contraseña incorrectos.",
  },
  onboarding: {
    title: "Ponle nombre a tu organización",
    subtitle: "Dentro crearemos tu primera oficina. Podrás añadir departamentos después.",
    orgName: "Nombre de la organización",
    submit: "Crear oficina",
    errorName: "Escribe un nombre de entre 2 y 60 caracteres.",
    errorGeneric: "No se pudo crear la organización. Inténtalo de nuevo.",
  },
  office: {
    title: "Tu oficina",
    emptyTitle: "La oficina está vacía",
    emptyBody:
      "Aquí aparecerán tus departamentos y equipos de agentes. Lo siguiente: el primer agente (fase 1).",
    organization: "Organización",
  },
};

export type Dictionary = typeof es;
export default es;
