import type { NextRequest } from "next/server";
import { legalTypeIsPublic, listPublicLegalDocuments } from "@/lib/legal/documents";
import { platformSitemapEntries, sitemapXml, storeSitemapEntries, type SitemapEntry } from "@/lib/seo/site-files";
import { anonymousServerClient, resolveSiteHost } from "@/lib/seo/site-host";
import { findThemeHome } from "@/lib/theme-pages";
import { readPublicThemeManifest } from "@/lib/theme-studio";

const notFound = () => new Response("Not found\n", {
  status: 404, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
});

/** Shared caches key on the host (Vary), so a store's sitemap is never served for another host. */
function xml(entries: SitemapEntry[], complete: boolean) {
  return new Response(sitemapXml(entries), {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      // An hour fresh, then refreshed in the background; a partial answer (a lookup failed) is kept only briefly.
      "Cache-Control": complete
        ? "public, max-age=3600, s-maxage=3600, stale-while-revalidate=86400"
        : "public, max-age=60, s-maxage=60",
      Vary: "Host",
    },
  });
}

async function platformSitemap(origin: string) {
  const { data, error } = await listPublicLegalDocuments();
  const legal = (data ?? []).filter((doc) => legalTypeIsPublic(doc.document_type));
  return xml(platformSitemapEntries(origin, legal), !error);
}

/** Only this store's published theme (the public RPC checks the store is active and the theme licensed). */
async function storeSitemap(origin: string, slug: string) {
  const supabase = anonymousServerClient();
  const { data: store, error } = await supabase.from("stores").select("id").eq("slug", slug).eq("status", "active").maybeSingle();
  if (error) return xml([{ url: `${origin}/` }], false);
  if (!store) return notFound();
  const theme = await supabase.rpc("get_public_store_theme", { target_store: store.id });
  if (theme.error) return xml([{ url: `${origin}/` }], false);
  const pages = readPublicThemeManifest(theme.data)?.pages ?? [];
  return xml(storeSitemapEntries(origin, pages, findThemeHome(pages)?.id ?? null), true);
}

/**
 * sitemap.xml for the platform or for the store the host belongs to. One <urlset> is enough at today's
 * size (a store lists at most its 16 theme pages); past 50,000 URLs this would become a sitemap index.
 */
export async function GET(request: NextRequest) {
  const site = await resolveSiteHost(request);
  if (site.kind === "platform") return platformSitemap(site.origin);
  if (site.kind === "store") return storeSitemap(site.origin, site.slug);
  return notFound();
}
