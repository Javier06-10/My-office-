/** "Mi Oficina Ñandú" → "mi-oficina-nandu". Vacío si no queda ningún carácter válido. */
export function slugify(input: string): string {
  return input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

/** Slug con sufijo aleatorio para que dos organizaciones con el mismo nombre no choquen. */
export function uniqueSlug(input: string, random: () => string = randomSuffix): string {
  const base = slugify(input) || "org";
  return `${base}-${random()}`;
}

function randomSuffix(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(3));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
