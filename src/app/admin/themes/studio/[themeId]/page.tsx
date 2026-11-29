import { notFound } from "next/navigation";
import { themeIdPattern } from "@/lib/theme-studio";
import ThemesCatalog from "../../theme-catalog";

export default async function ThemeEditorPage({ params, searchParams }: {
  params: Promise<{ themeId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ themeId }, query] = await Promise.all([params, searchParams]);
  if (!themeIdPattern.test(themeId)) notFound();
  return <ThemesCatalog mode="studio" editorOnly searchParams={Promise.resolve({
    edit: themeId,
    page: typeof query.page === "string" ? query.page : undefined,
    message: typeof query.message === "string" ? query.message : undefined,
  })} />;
}
