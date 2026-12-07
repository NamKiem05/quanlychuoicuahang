import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { createClient } from "@/lib/supabase/server";
import TrackOrderForm from "./track-order-form";
import "./track-order.css";

type Props = { params: Promise<{ storeSlug: string }>; hosted?: boolean };

/** Only active stores have a tracking page; the same rule as the storefront itself. */
async function loadStore(storeSlug: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("stores")
    .select("name, slug, logo_url")
    .eq("slug", storeSlug)
    .eq("status", "active")
    .maybeSingle();
  return error ? null : data;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  await connection();
  const store = await loadStore((await params).storeSlug);
  return { title: store ? `Tra cứu đơn hàng | ${store.name}` : "Tra cứu đơn hàng" };
}

/**
 * "Tra cứu đơn hàng" inside one store's website (/<slug>/track-order, or /track-order on the store's own
 * domain): the store's logo and name in the header, a link back to its menu, and only its orders.
 */
export default async function StoreTrackOrderPage({ params, hosted }: Props) {
  await connection();
  const store = await loadStore((await params).storeSlug);
  if (!store) notFound();
  const home = hosted ? "/" : `/${store.slug}`;

  return (
    <main className="tracking-page">
      <header className="tracking-topbar">
        <div>
          <Link className="tracking-brand tracking-store-brand" href={home} aria-label={`${store.name} · Thực đơn`}>
            {store.logo_url
              ? <Image className="tracking-store-logo" src={store.logo_url} alt="" width={36} height={36} unoptimized />
              : <span aria-hidden="true">{store.name.trim().charAt(0).toUpperCase()}</span>}
            <strong>{store.name}</strong>
          </Link>
          <Link className="tracking-home-link" href={home}>← Về cửa hàng</Link>
        </div>
      </header>
      <TrackOrderForm storeName={store.name} />
    </main>
  );
}
