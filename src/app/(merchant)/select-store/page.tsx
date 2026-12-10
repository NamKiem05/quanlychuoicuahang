import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import type { CSSProperties } from "react";
import { createClient } from "@/lib/supabase/server";
import { requireMerchantAccount } from "@/lib/platform-account";
import { requireLegalAcceptance } from "@/lib/legal/gate";
import { activeStoreCookie } from "@/lib/active-store";
import { brandInkColor, normalizeBrandColor } from "@/lib/brand-color";
import { isStaffRole, staffRoleLabels } from "@/lib/store-permissions";
import { signOut } from "@/app/(merchant)/dashboard/actions";
import { selectStore } from "./actions";
import StoreChoiceButton from "./store-choice-button";
import "./select-store.css";
import Link from "next/link";
import Image from "next/image";
import { defaultPlatformSettings, getPlatformSettings } from "@/lib/platform-settings";

type Membership = {
  store_id: string;
  role: string;
  staff_role: string | null;
  stores: { id: string; name: string; slug: string; status: string; logo_url: string | null; brand_color: string | null } | null;
};

function roleLabel(membership: Membership) {
  if (membership.role === "owner") return "Chủ cửa hàng";
  return isStaffRole(membership.staff_role) ? `Nhân viên · ${staffRoleLabels[membership.staff_role]}` : "Nhân viên";
}

/** Store mark: its logo, else its initial on the store's brand colour (or the panel's soft blue). */
function StoreMark({ store }: { store: Membership["stores"] }) {
  if (store?.logo_url) return <span className="select-store-avatar has-logo"><Image src={store.logo_url} width={44} height={44} alt="" unoptimized /></span>;
  const color = normalizeBrandColor(store?.brand_color);
  const style = color ? ({ background: color, color: brandInkColor(color) } as CSSProperties) : undefined;
  return <span className="select-store-avatar" style={style} aria-hidden="true">{store?.name.trim().charAt(0).toLocaleUpperCase("vi-VN") || "?"}</span>;
}

export default async function SelectStore({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const userId = data?.claims?.sub;
  if (!userId) redirect("/login");
  await requireMerchantAccount(supabase);
  await requireLegalAcceptance();
  const query = await searchParams;
  const [{ settings }, cookieStore, result] = await Promise.all([
    getPlatformSettings(),
    cookies(),
    supabase.from("store_members").select("store_id, role, staff_role, stores(id, name, slug, status, logo_url, brand_color)").eq("user_id", userId).order("created_at").order("store_id").overrideTypes<Membership[], { merge: false }>(),
  ]);
  const branding = settings ?? defaultPlatformSettings;
  const currentStoreId = cookieStore.get(activeStoreCookie)?.value ?? null;
  const memberships = result.data ?? [];

  return (
    <main className="select-store-page">
      <section className="select-store-card" aria-labelledby="select-store-title">
        <header className="select-store-brand">
          {branding.logo_url
            ? <Image src={branding.logo_url} width={140} height={40} alt={branding.platform_name} unoptimized style={{ objectFit: "contain", objectPosition: "left center" }} />
            : <><Image src={branding.favicon_url || "/default-favicon.ico"} width={28} height={28} alt="" unoptimized /><span>{branding.platform_name}</span></>}
        </header>
        <h1 id="select-store-title">Chọn cửa hàng</h1>
        <p className="select-store-lead">Tài khoản của bạn làm việc ở {memberships.length > 1 ? `${memberships.length} cửa hàng` : "các cửa hàng dưới đây"}. Chọn cửa hàng muốn quản lý; bạn đổi lại bất cứ lúc nào ở menu tài khoản.</p>
        {query.error && <p role="alert" className="select-store-error">Không thể chọn cửa hàng. Hãy kiểm tra quyền truy cập và thử lại.</p>}
        {result.error
          ? <p role="alert" className="select-store-error">Không tải được danh sách cửa hàng. Hãy tải lại trang.</p>
          : memberships.length
            ? <ul className="select-store-list">
              {memberships.map((membership) => {
                const current = membership.store_id === currentStoreId;
                return (
                  <li key={membership.store_id}>
                    <form action={selectStore}>
                      <input type="hidden" name="store_id" value={membership.store_id} />
                      <StoreChoiceButton disabled={!membership.stores} current={current}>
                        <StoreMark store={membership.stores} />
                        <span className="select-store-text">
                          <b>{membership.stores?.name ?? "Không tải được cửa hàng"}{current && <em className="select-store-badge">Đang chọn</em>}</b>
                          <small>{roleLabel(membership)}{membership.stores?.slug ? <span className="select-store-slug"> · /{membership.stores.slug}</span> : null}</small>
                        </span>
                      </StoreChoiceButton>
                    </form>
                  </li>
                );
              })}
            </ul>
            : <p className="select-store-empty">Chưa có cửa hàng nào. Hãy đăng nhập lại hoặc liên hệ chủ cửa hàng để được cấp quyền.</p>}
        <footer className="select-store-footer">
          <Link href="/staff-invitations">
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2" /><path d="m3 7 9 6 9-6" /></svg>
            Lời mời cửa hàng
          </Link>
          <form action={signOut}><button className="select-store-signout" type="submit">Đăng xuất</button></form>
        </footer>
      </section>
    </main>
  );
}
