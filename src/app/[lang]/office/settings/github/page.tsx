import { redirect } from "next/navigation";
import { getLocale } from "@/i18n/dictionaries";

/** Antigua página: ahora todo vive en «Conectores». */
export default async function Page() {
  redirect(`/${await getLocale()}/office/connectors`);
}
